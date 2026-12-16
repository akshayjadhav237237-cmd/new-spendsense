export { ChatScreen } from './ChatScreen';
export { MessageBubble, type MessageBubbleProps } from './MessageBubble';
export { MessageList, type MessageListProps, type ChatMessageItem } from './MessageList';
export { ChatInput, type ChatInputProps } from './ChatInput';
export { TypingIndicator, type TypingIndicatorProps } from './TypingIndicator';
export { SuggestionChips, type SuggestionChipsProps } from './SuggestionChips';
export {
  processUserQuery,
  detectIntent,
  QUICK_SUGGESTIONS,
  type ChatIntent,
} from './chatEngine';
