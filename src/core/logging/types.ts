/**
 * SpendSense v2 - Crash & Error Logging Types
 */

export type LogLevel = 'ERROR' | 'WARN' | 'INFO';

export type LogSource =
  | 'JS_UNHANDLED'
  | 'JS_UNHANDLED_REJECTION'
  | 'ERROR_BOUNDARY'
  | 'NATIVE_UNCAUGHT'
  | 'PLUGIN_OCR'
  | 'PLUGIN_SMS'
  | 'PLUGIN_VOICE'
  | 'PLUGIN_QUICKADD'
  | 'APP';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  source: LogSource;
  message: string;
  stack?: string;
  context?: Record<string, unknown>;
}

export interface LogFileInfo {
  name: string;
  path: string;
  size: number;
  mtime?: number;
  content?: string;
}

export interface ExportLogsResult {
  success: boolean;
  method: 'share' | 'file';
  targetPath?: string;
  totalBytes: number;
  totalEntries: number;
}
