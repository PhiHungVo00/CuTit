/** Shared active release data for standalone practice. Bundled fallback and
 * learner-facing deprecations are determined by the same content getters as Web. */
import { getDialectEntries } from '../../../../packages/content/src/dialects/dialectMap';
import { getHonorificPairs } from '../../../../packages/content/src/honorifics/HonorificInterpreter';
import { getSentenceItems } from '../../../../packages/content/src/source';

export type { Dialect as DialectRegion, DialectEntry } from '../../../../packages/content/src/dialects/dialectMap';
export type { HonorificPairItem as HonorificPair } from '../../../../packages/content/src/honorifics/HonorificInterpreter';
export type { SentenceBank as SentenceBankItem } from '../../../../packages/content/src/sentences/sentences';

// Bundled fixture reference for the existing deterministic offline tests only.
export { DIALECT_DICTIONARY } from '../../../../packages/content/src/dialects/dialectMap';

export function getPracticeContent() {
  return { dictionary: getDialectEntries(), pairs: getHonorificPairs(), sentences: getSentenceItems() };
}
export type PracticeContent = ReturnType<typeof getPracticeContent>;
