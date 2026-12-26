import type { ContentEntry } from '@vietlearning/contracts/api';
import type { ContentKind, ExerciseRef } from '@vietlearning/contracts/course';
import type { T } from '../i18n';

export const kindLabels = {
  course: 'kindCourse', unit: 'kindUnit', word: 'kindWord', sentence: 'kindSentence',
  letter: 'kindLetter', rime: 'kindRime', syllable: 'kindSyllable', media: 'kindMedia',
  situation: 'kindSituation', story: 'kindStory', dialogue: 'kindDialogue',
} as const satisfies Record<ContentKind, Parameters<T>[0]>;

export const statusLabels = {
  draft: 'statusDraft', in_review: 'statusReview', approved: 'statusApproved',
  rejected: 'statusRejected', superseded: 'statusSuperseded',
} as const satisfies Record<ContentEntry['status'], Parameters<T>[0]>;

export const originLabel = (t: T, origin: ContentEntry['origin']) => {
  if (origin === 'manual') return t('originManual');
  if (origin === 'seed') return t('originSeed');
  if (origin === 'import:ai') return t('originAi');
  return origin.split(':')[1].toUpperCase();
};

export const exerciseLabels = {
  meaning: 'exMeaning', listen: 'exListen', fill: 'exFill', build: 'exBuild', tone: 'exTone',
  pronoun: 'exPronoun', dialect: 'exDialect', speak: 'exSpeak', situation: 'exSituation',
  story: 'exStory', teach: 'exTeach', pickImage: 'exPickImage', listenPick: 'exListenPick', assemble: 'exAssemble', trace: 'exTrace',
} as const satisfies Record<ExerciseRef['type'], Parameters<T>[0]>;

export const toneLabels = {
  ngang: 'toneNgang', huyen: 'toneHuyen', sac: 'toneSac', hoi: 'toneHoi', nga: 'toneNga', nang: 'toneNang',
} as const;
