/**
 * SpendSense v2 - Voice Feature Types
 */

export interface ParsedVoiceExpense {
  amount: number | null;
  description: string;
  date: number;
  raw: string;
  category?: string;
  categoryId?: string;
  paymentMode?: string;
  borrower?: string;
  payer?: string;
  type?: 'expense' | 'lend' | 'borrow';
}

export type SpeechLanguage = 'en-IN' | 'hi-IN' | 'en-US';

export type VoicePermissionStatus =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'prompt-with-rationale'
  | 'unknown';

export interface VoiceInputPluginErrorEvent {
  errorCode?: number;
  errorName?: string;
  message?: string;
  isSpeechPackMissing?: boolean;
  isPermissionDenied?: boolean;
  isRecognizerUnavailable?: boolean;
  language?: string;
  preferOffline?: boolean;
}

export interface VoiceInputPluginListenerHandle {
  remove: () => Promise<void> | void;
}

export interface VoiceInputPluginInterface {
  checkPermission: () => Promise<{
    granted: boolean;
    status?: VoicePermissionStatus;
    permanentlyDenied?: boolean;
  }>;
  requestPermission?: () => Promise<{
    granted: boolean;
    status?: VoicePermissionStatus;
    permanentlyDenied?: boolean;
  }>;
  isAvailable: () => Promise<{
    available: boolean;
    recognitionServiceCount?: number;
    sdkInt?: number;
    needsManifestQueries?: boolean;
  }>;
  startListening: (options: {
    language: SpeechLanguage;
    preferOffline?: boolean;
    maxResults?: number;
  }) => Promise<{ listening: boolean }>;
  stopListening: () => Promise<{ stopped: boolean }>;
  cancelListening?: () => Promise<{ cancelled: boolean }>;
  openSpeechSettings?: () => Promise<{ opened: boolean; action?: string }>;
  openAppSettings?: () => Promise<{ opened: boolean; action?: string }>;
  addListener: (
    eventName:
      | 'onVoiceReady'
      | 'onVoiceStart'
      | 'onRmsChanged'
      | 'onVoiceEnd'
      | 'onVoiceError'
      | 'onVoiceResult'
      | 'onVoicePartial',
    listenerFunc: (event: any) => void
  ) => Promise<VoiceInputPluginListenerHandle> | VoiceInputPluginListenerHandle;
}

export interface MappedVoiceError {
  code: string;
  message: string;
  isSpeechPackMissing: boolean;
  isPermissionDenied: boolean;
  isRecognizerUnavailable: boolean;
  isRecoverable: boolean;
}

export interface UseVoiceRecognitionOptions {
  language?: SpeechLanguage;
  continuous?: boolean;
  interimResults?: boolean;
  onResult?: (result: ParsedVoiceExpense) => void;
  onError?: (error: string) => void;
}

export interface UseVoiceRecognitionResult {
  isListening: boolean;
  transcript: string;
  interimTranscript: string;
  audioLevel: number; // 0.0 to 1.0 (RMS dB normalized)
  parsedExpense: ParsedVoiceExpense | null;
  error: string | null;
  isSpeechPackMissing: boolean;
  isPermissionDenied: boolean;
  isRecognizerUnavailable: boolean;
  permissionStatus: VoicePermissionStatus;
  canOpenNativeSettings: boolean;
  isSupported: boolean;
  language: SpeechLanguage;
  setLanguage: (lang: SpeechLanguage) => void;
  startListening: (lang?: SpeechLanguage) => void;
  stopListening: () => void;
  resetTranscript: () => void;
  parseTranscript: (text: string) => ParsedVoiceExpense;
  requestPermission: () => Promise<boolean>;
  openSpeechSettings: () => Promise<boolean>;
  openAppSettings: () => Promise<boolean>;
}

export interface VoiceConfirmationData {
  amount: number;
  description: string;
  categoryId: string;
  date: number;
  paymentMode: string;
}
