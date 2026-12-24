/**
 * SpendSense v2 - On-Device Rolling Crash & Error Log Service
 * 
 * Manages persistent rolling log files in app private storage (Directory.Data -> logs/):
 * - 3 rolling files: app_log_1.log, app_log_2.log, app_log_3.log
 * - Max 160 KB per file, ~500 KB total
 * - When active file reaches 160 KB, rotates to next file (overwriting oldest)
 * - Strict PII redaction on every log entry
 * - Thread-safe promise queue for file operations
 * - Web fallback for dev/testing environments
 */

import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { redactPii, sanitizeContext } from './piiRedactor';
import { APP_VERSION, APP_VERSION_CODE } from '../version';
import type { LogEntry, LogFileInfo, LogSource, ExportLogsResult } from './types';

export const MAX_FILE_SIZE = 160 * 1024; // 160 KB (~163,840 bytes)
export const MAX_TOTAL_SIZE = 500 * 1024; // 500 KB
export const LOGS_DIRECTORY = 'logs';
export const LOG_FILES = ['app_log_1.log', 'app_log_2.log', 'app_log_3.log'] as const;
export const ACTIVE_POINTER_FILE = 'logs/active_log.idx';

// In-memory web fallback store
interface WebLogStore {
  [fileName: string]: string;
}
const webLogMemory: WebLogStore = {};
let webActiveIndex = 0; // 0 -> app_log_1.log, 1 -> app_log_2.log, 2 -> app_log_3.log

// Sequential promise execution queue to prevent concurrent file write corruptions
let writeQueue: Promise<void> = Promise.resolve();

function enqueueOperation<T>(op: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    writeQueue = writeQueue.then(async () => {
      try {
        const result = await op();
        resolve(result);
      } catch (err) {
        reject(err);
      }
    });
  });
}

/**
 * Ensures logs directory exists.
 */
async function ensureLogsDirectory(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await Filesystem.mkdir({
      path: LOGS_DIRECTORY,
      directory: Directory.Data,
      recursive: true,
    });
  } catch {
    // Directory might already exist
  }
}

/**
 * Retrieves the current active log index (0, 1, or 2).
 */
async function getActiveLogIndex(): Promise<number> {
  if (!Capacitor.isNativePlatform()) {
    try {
      const saved = localStorage.getItem('ss_active_log_idx');
      if (saved !== null) {
        return parseInt(saved, 10) % 3;
      }
    } catch {
      // fallback
    }
    return webActiveIndex;
  }

  try {
    const res = await Filesystem.readFile({
      path: ACTIVE_POINTER_FILE,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    const parsed = parseInt(String(res.data).trim(), 10);
    if (!isNaN(parsed) && parsed >= 0 && parsed < 3) {
      return parsed;
    }
  } catch {
    // If pointer file doesn't exist, inspect existing files by mtime
  }

  // Find file with latest mtime or default to 0
  let latestIdx = 0;
  let latestMtime = -1;

  for (let i = 0; i < LOG_FILES.length; i++) {
    try {
      const stat = await Filesystem.stat({
        path: `${LOGS_DIRECTORY}/${LOG_FILES[i]}`,
        directory: Directory.Data,
      });
      const mtime = stat.mtime || 0;
      if (mtime > latestMtime) {
        latestMtime = mtime;
        latestIdx = i;
      }
    } catch {
      // File doesn't exist yet
    }
  }

  return latestIdx;
}

/**
 * Saves the active log index.
 */
async function setActiveLogIndex(index: number): Promise<void> {
  const safeIdx = index % 3;
  if (!Capacitor.isNativePlatform()) {
    webActiveIndex = safeIdx;
    try {
      localStorage.setItem('ss_active_log_idx', String(safeIdx));
    } catch {
      // ignore
    }
    return;
  }

  try {
    await ensureLogsDirectory();
    await Filesystem.writeFile({
      path: ACTIVE_POINTER_FILE,
      data: String(safeIdx),
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  } catch (err) {
    console.warn('[CrashLogging] Failed to update active log index:', err);
  }
}

/**
 * Gets file size in bytes for a specific log file.
 */
async function getLogFileSize(fileName: string): Promise<number> {
  if (!Capacitor.isNativePlatform()) {
    const content = webLogMemory[fileName] || '';
    return new Blob([content]).size;
  }

  try {
    const stat = await Filesystem.stat({
      path: `${LOGS_DIRECTORY}/${fileName}`,
      directory: Directory.Data,
    });
    return stat.size || 0;
  } catch {
    return 0;
  }
}

/**
 * Formats a log entry into a standardized raw log string with redaction.
 */
export function formatLogEntry(entry: LogEntry): string {
  // Native errors can echo arbitrary messages, recognised text or SQL values.
  // Keep the source and time for diagnosis without persisting plugin payloads.
  if (entry.source.startsWith('PLUGIN_')) {
    return `[${entry.timestamp}] [${entry.level}] [${entry.source}] [DETAILS OMITTED]\n----------------------------------------\n`;
  }
  const cleanMessage = redactPii(entry.message);
  const cleanStack = entry.stack ? redactPii(entry.stack) : '';
  const cleanContext = entry.context ? JSON.stringify(sanitizeContext(entry.context)) : '';

  let line = `[${entry.timestamp}] [${entry.level}] [${entry.source}] ${cleanMessage}\n`;
  if (cleanContext) {
    line += `Context: ${cleanContext}\n`;
  }
  if (cleanStack) {
    line += `Stack: ${cleanStack}\n`;
  }
  line += `----------------------------------------\n`;
  return line;
}

/**
 * Appends or writes a formatted log entry to the active rolling log file.
 */
async function internalWriteLog(entry: LogEntry): Promise<void> {
  const formatted = formatLogEntry(entry);
  const entryBytes = new Blob([formatted]).size;

  await ensureLogsDirectory();
  let currentIndex = await getActiveLogIndex();
  let currentFileName = LOG_FILES[currentIndex];
  let currentSize = await getLogFileSize(currentFileName);

  // If active file would exceed MAX_FILE_SIZE (160 KB), rotate to next file and overwrite
  if (currentSize + entryBytes > MAX_FILE_SIZE) {
    currentIndex = (currentIndex + 1) % LOG_FILES.length;
    currentFileName = LOG_FILES[currentIndex];
    await setActiveLogIndex(currentIndex);

    if (!Capacitor.isNativePlatform()) {
      webLogMemory[currentFileName] = formatted;
      return;
    }

    // Overwrite the oldest file
    await Filesystem.writeFile({
      path: `${LOGS_DIRECTORY}/${currentFileName}`,
      data: formatted,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    return;
  }

  // Otherwise, append to current active file
  if (!Capacitor.isNativePlatform()) {
    webLogMemory[currentFileName] = (webLogMemory[currentFileName] || '') + formatted;
    return;
  }

  try {
    // If file does not exist yet, writeFile creates it
    if (currentSize === 0) {
      await Filesystem.writeFile({
        path: `${LOGS_DIRECTORY}/${currentFileName}`,
        data: formatted,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    } else {
      await Filesystem.appendFile({
        path: `${LOGS_DIRECTORY}/${currentFileName}`,
        data: formatted,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
      });
    }
  } catch (err) {
    // Fallback to read + append + write if appendFile fails
    try {
      let existing = '';
      try {
        const read = await Filesystem.readFile({
          path: `${LOGS_DIRECTORY}/${currentFileName}`,
          directory: Directory.Data,
          encoding: Encoding.UTF8,
        });
        existing = String(read.data);
      } catch {
        existing = '';
      }
      await Filesystem.writeFile({
        path: `${LOGS_DIRECTORY}/${currentFileName}`,
        data: existing + formatted,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
    } catch (writeErr) {
      console.warn('[CrashLogging] Failed to write log entry:', writeErr);
    }
  }
}

/**
 * Public function to log an error with PII redaction and rolling rotation.
 */
export function logError(
  source: LogSource,
  error: unknown,
  context?: Record<string, unknown>
): Promise<void> {
  const timestamp = new Date().toISOString();
  let message = 'Unknown error';
  let stack: string | undefined;

  if (error instanceof Error) {
    message = error.message || error.name;
    stack = error.stack;
  } else if (typeof error === 'string') {
    message = error;
  } else if (error && typeof error === 'object') {
    try {
      message = JSON.stringify(error);
    } catch {
      message = String(error);
    }
  }

  const entry: LogEntry = {
    timestamp,
    level: 'ERROR',
    source,
    message,
    stack,
    context,
  };

  return enqueueOperation(() => internalWriteLog(entry));
}

/**
 * Public function to log a warning with PII redaction.
 */
export function logWarn(
  source: LogSource,
  message: string,
  context?: Record<string, unknown>
): Promise<void> {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: 'WARN',
    source,
    message,
    context,
  };
  return enqueueOperation(() => internalWriteLog(entry));
}

/**
 * Public function to log an info event with PII redaction.
 */
export function logInfo(
  source: LogSource,
  message: string,
  context?: Record<string, unknown>
): Promise<void> {
  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level: 'INFO',
    source,
    message,
    context,
  };
  return enqueueOperation(() => internalWriteLog(entry));
}

/**
 * Public helper for plugins (OCR, SMS, Voice, QuickAdd) to log caught errors.
 */
export function logPluginError(
  pluginName: 'OCR' | 'SMS' | 'VOICE' | 'QUICKADD',
  error: unknown,
  context?: Record<string, unknown>
): Promise<void> {
  const sourceMap: Record<string, LogSource> = {
    OCR: 'PLUGIN_OCR',
    SMS: 'PLUGIN_SMS',
    VOICE: 'PLUGIN_VOICE',
    QUICKADD: 'PLUGIN_QUICKADD',
  };
  const source = sourceMap[pluginName] || 'APP';
  return logError(source, error, context);
}

/**
 * Retrieves summary metrics for all existing log files.
 */
export async function getLogsSummary(): Promise<{
  totalBytes: number;
  fileCount: number;
  files: LogFileInfo[];
}> {
  return enqueueOperation(async () => {
    const files: LogFileInfo[] = [];
    let totalBytes = 0;

    for (let i = 0; i < LOG_FILES.length; i++) {
      const fileName = LOG_FILES[i];
      let size = 0;
      let mtime: number | undefined;

      if (!Capacitor.isNativePlatform()) {
        const content = webLogMemory[fileName] || '';
        size = new Blob([content]).size;
      } else {
        try {
          const stat = await Filesystem.stat({
            path: `${LOGS_DIRECTORY}/${fileName}`,
            directory: Directory.Data,
          });
          size = stat.size || 0;
          mtime = stat.mtime;
        } catch {
          // File does not exist
          continue;
        }
      }

      if (size > 0) {
        totalBytes += size;
        files.push({
          name: fileName,
          path: `${LOGS_DIRECTORY}/${fileName}`,
          size,
          mtime,
        });
      }
    }

    return {
      totalBytes,
      fileCount: files.length,
      files,
    };
  });
}

/**
 * Reads all log files and compiles them into a single coherent diagnostic text.
 */
export async function compileExportLogs(): Promise<string> {
  return enqueueOperation(async () => {
    const isNative = Capacitor.isNativePlatform();
    const platform = Capacitor.getPlatform();
    const timestamp = new Date().toISOString();

    let compiled = `================================================================\n`;
    compiled += `SpendSense Diagnostic & Crash Logs\n`;
    compiled += `Exported At: ${timestamp}\n`;
    compiled += `Platform: ${platform} (${isNative ? 'Native' : 'Web'})\n`;
    compiled += `App Version: ${APP_VERSION} (Build ${APP_VERSION_CODE})\n`;
    compiled += `PII Redaction: Active\n`;
    compiled += `================================================================\n\n`;

    let totalEntries = 0;

    for (let i = 0; i < LOG_FILES.length; i++) {
      const fileName = LOG_FILES[i];
      let content = '';

      if (!isNative) {
        content = webLogMemory[fileName] || '';
      } else {
        try {
          const res = await Filesystem.readFile({
            path: `${LOGS_DIRECTORY}/${fileName}`,
            directory: Directory.Data,
            encoding: Encoding.UTF8,
          });
          content = String(res.data);
        } catch {
          content = '';
        }
      }

      if (content.trim()) {
        compiled += `\n>>> LOG FILE: ${fileName} <<<\n`;
        // Existing installations may have old, unredacted messages. Share only
        // event metadata and recognised redaction markers, never free-form text.
        for (const line of content.split('\n')) {
          const event = line.match(/^\[\d{4}-\d{2}-\d{2}T[0-9:.]+Z\] \[(?:ERROR|WARN|INFO)\] \[(?:APP|ERROR_BOUNDARY|JS_UNHANDLED(?:_REJECTION)?|NATIVE_UNCAUGHT|PLUGIN_(?:OCR|SMS|VOICE|QUICKADD))\]/);
          if (event) compiled += event[0] + '\n';
          const markers = line.match(/\[(?:AMOUNT|ACCT|NAME|PHONE|SMS TEXT|EMAIL) REDACTED\]/g);
          if (markers) compiled += markers.join(' ') + '\n';
        }
        totalEntries++;
      }
    }

    if (totalEntries === 0) {
      compiled += `[No crash or error logs recorded yet. System healthy.]\n`;
    }

    return compiled;
  });
}

/**
 * Deletes all log files and resets active log index.
 */
export async function clearAllLogs(): Promise<{ success: boolean; deletedCount: number }> {
  return enqueueOperation(async () => {
    let deletedCount = 0;

    if (!Capacitor.isNativePlatform()) {
      for (const f of LOG_FILES) {
        if (webLogMemory[f]) {
          delete webLogMemory[f];
          deletedCount++;
        }
      }
      webActiveIndex = 0;
      try {
        localStorage.removeItem('ss_active_log_idx');
      } catch {
        // ignore
      }
      return { success: true, deletedCount };
    }

    for (const fileName of LOG_FILES) {
      try {
        await Filesystem.deleteFile({
          path: `${LOGS_DIRECTORY}/${fileName}`,
          directory: Directory.Data,
        });
        deletedCount++;
      } catch {
        // File didn't exist
      }
    }

    try {
      await Filesystem.deleteFile({
        path: ACTIVE_POINTER_FILE,
        directory: Directory.Data,
      });
    } catch {
      // ignore
    }

    return { success: true, deletedCount };
  });
}

/**
 * Triggers native share sheet or device file export for compiled crash logs.
 */
export async function exportLogs(): Promise<ExportLogsResult> {
  const compiled = await compileExportLogs();
  const totalBytes = new Blob([compiled]).size;
  const fileName = `spendsense_logs_${Date.now()}.txt`;

  // 1. Try native Share Sheet if available
  if (Capacitor.isNativePlatform()) {
    try {
      // Write temporary export file to private Cache share_cache/ subdir (scoped in file_paths.xml)
      const cacheExportPath = `share_cache/${fileName}`;
      await Filesystem.writeFile({
        path: cacheExportPath,
        data: compiled,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      const uriResult = await Filesystem.getUri({
        path: cacheExportPath,
        directory: Directory.Cache,
      });

      const canShareRes = await Share.canShare();
      if (canShareRes.value) {
        await Share.share({
          title: 'SpendSense error log',
          text: compiled.slice(0, 4000), // snippet in body
          url: uriResult.uri,
          dialogTitle: 'Share SpendSense Logs',
        });
        return {
          success: true,
          method: 'share',
          targetPath: uriResult.uri,
          totalBytes,
          totalEntries: 1,
        };
      }
    } catch (shareErr) {
      console.warn('[CrashLogging] Native Share sheet failed, attempting Documents file export:', shareErr);
    }

    // Fallback: Write directly to user's Documents folder
    try {
      const docResult = await Filesystem.writeFile({
        path: fileName,
        data: compiled,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      return {
        success: true,
        method: 'file',
        targetPath: docResult.uri,
        totalBytes,
        totalEntries: 1,
      };
    } catch (docErr) {
      console.warn('[CrashLogging] Documents export failed, trying web download fallback:', docErr);
    }
  }

  // 2. Web / Browser fallback: Native Web Share API or Anchor download
  if (typeof navigator !== 'undefined' && navigator.share) {
    try {
      await navigator.share({
        title: 'SpendSense error log',
        text: compiled,
      });
      return {
        success: true,
        method: 'share',
        totalBytes,
        totalEntries: 1,
      };
    } catch {
      // User cancelled or unsupported
    }
  }

  // Trigger browser download
  if (typeof document !== 'undefined') {
    const blob = new Blob([compiled], { type: 'text/plain' });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = fileName;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 2000);

    return {
      success: true,
      method: 'file',
      targetPath: fileName,
      totalBytes,
      totalEntries: 1,
    };
  }

  return {
    success: true,
    method: 'file',
    totalBytes,
    totalEntries: 1,
  };
}

/**
 * Initializes global JS unhandled error and rejection listeners.
 */
let isInitialized = false;

export function initCrashLogging(): void {
  if (isInitialized) return;
  isInitialized = true;

  if (typeof window === 'undefined') return;

  // 1. Unhandled JS Errors
  window.addEventListener('error', (event: ErrorEvent) => {
    try {
      const message = event.message || (event.error ? event.error.message : 'Script error');
      const stack = event.error ? event.error.stack : `${event.filename}:${event.lineno}:${event.colno}`;
      logError('JS_UNHANDLED', message, {
        filename: event.filename,
        lineno: event.lineno,
        colno: event.colno,
        stack,
      });
    } catch (e) {
      console.error('[CrashLogging] Error handling window error event:', e);
    }
  });

  // 2. Unhandled Promise Rejections
  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    try {
      const reason = event.reason;
      logError('JS_UNHANDLED_REJECTION', reason, {
        type: 'unhandledrejection',
      });
    } catch (e) {
      console.error('[CrashLogging] Error handling unhandledrejection event:', e);
    }
  });

  console.log('[SpendSense CrashLogging] Global JS error listeners attached.');
}
