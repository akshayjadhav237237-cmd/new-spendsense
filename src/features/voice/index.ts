/**
 * SpendSense v2 - Voice Feature Public API
 */

// Voice Parser
export {
  parseVoiceExpense,
  type ParsedVoiceExpense,
} from './voiceParser';

// Voice Recognition Helpers
export {
  androidErrorCodeToName,
  getLanguageDisplayName,
  getNativeVoiceInputPlugin,
  hasWebSpeechRecognitionSupport,
  mapVoiceRecognitionError,
  normalizeRmsToAudioLevel,
} from './voiceRecognitionHelpers';

// Voice UI Components
export { VoiceEntryModal, type VoiceEntryModalProps } from './VoiceEntryModal';
export { VoiceMicButton, type VoiceMicButtonProps } from './VoiceMicButton';
export { WaveformIndicator, type WaveformIndicatorProps } from './WaveformIndicator';
export {
  VoiceConfirmationCard,
  type VoiceConfirmationCardProps,
} from './VoiceConfirmationCard';
export {
  OfflineSpeechPackBanner,
  type OfflineSpeechPackBannerProps,
} from './OfflineSpeechPackBanner';

// Voice Recognition Hook
export { useVoiceRecognition } from './useVoiceRecognition';

// Common Types
export type {
  MappedVoiceError,
  SpeechLanguage,
  UseVoiceRecognitionOptions,
  UseVoiceRecognitionResult,
  VoiceConfirmationData,
  VoiceInputPluginErrorEvent,
  VoiceInputPluginInterface,
  VoicePermissionStatus,
} from './types';
