import { sanitizeAgentBlocks } from '@vietlearning/ui/agent-blocks';

/** Only a response containing blocks needs this validator and the interaction renderer. */
export function prepareBlocks(raw: unknown, interactive?: boolean) {
  const blocks = sanitizeAgentBlocks(raw);
  if (interactive && blocks.some((b) => b.type === 'quiz_choice' || b.type === 'quick_replies')) {
    void import('./InteractiveBlockView').catch(() => undefined);
  }
  return blocks;
}
