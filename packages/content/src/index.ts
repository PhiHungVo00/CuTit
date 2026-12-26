export {
  HonorificInterpreter,
  HONORIFIC_PAIRS_20,
  getHonorificPairs
} from './honorifics/HonorificInterpreter.js';
export type {
  ContextExpression,
  HonorificInterpretationResult,
  HonorificPairItem,
  RelationCategory,
  FormalityLevel
} from './honorifics/HonorificInterpreter.js';

export * from './dialects/dialectMap.js';
// Chữ các trang app nặng ~6 kB gzip: nhập từ '@vietlearning/content/pages' để không vào gói dữ liệu khóa.
export type * from './pages/appPages.js';
export * from './pitch/PitchReferenceFlyweight.js';
export * from './culture/culture.js';
export * from './sentences/sentences.js';
export * from './placement/placement.js';
export * from './scenarios/scenarios.js';
export * from './course/course.js';
export { diligenceDigest, isDiligenceQuestion } from './course/diligence.js';
export { verifiedXpDigest } from './course/verifiedXp.js';
export * from './course/intro.js';
export * from './course/introPieces.js';
export * from './course/speakable.js';
export * from './course/situations.js';
export * from './course/dialogues.js';
export * from './course/situationsA6.js';
export * from './course/stories.js';
export * from './pitch/toneSets.js';
export * from './source.js';

export { dailyPractice, finishedRegularPath } from './course/dailyPractice.js';
export * from './withPublished.js';
