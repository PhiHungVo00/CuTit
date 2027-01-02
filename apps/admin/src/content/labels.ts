import type { ContentEntry } from '@vietlearning/contracts/api';
import type { AuthoringContentKind, ExerciseRef } from '@vietlearning/contracts/course';
import type { T } from '../i18n';

export const kindLabels = {
  course: 'kindCourse', unit: 'kindUnit', word: 'kindWord', sentence: 'kindSentence',
  letter: 'kindLetter', rime: 'kindRime', syllable: 'kindSyllable', media: 'kindMedia',
  situation: 'kindSituation', story: 'kindStory', dialogue: 'kindDialogue',
  roleplay_scenario: 'kindRoleplayScenario', culture_card: 'kindCultureCard',
  honorific_pair: 'kindHonorificPair', dialect_entry: 'kindDialectEntry', app_page: 'kindAppPage',
  placement_question: 'kindPlacementQuestion', tone_set: 'kindToneSet', pitch_reference: 'kindPitchReference',
} as const satisfies Record<AuthoringContentKind, Parameters<T>[0]>;

export const targetDialectLabels = {
  all: 'fieldDialectAll', north: 'audioNorth', central: 'unitsCentral', south: 'unitsSouth',
} as const;

export const honorificRelationLabels = {
  kin: 'fieldRelKin',
  social: 'fieldRelSocial',
  teacher_student: 'fieldRelTeacherStudent',
  stranger: 'fieldRelStranger',
  work: 'fieldRelWork',
  civic: 'fieldRelCivic',
  traditional: 'fieldRelTraditional',
} as const;

export const speakerGenderLabels = {
  '': 'fieldGenderUnspecified',
  male: 'fieldGenderMale',
  female: 'fieldGenderFemale',
} as const;

export const listenerGenderLabels = {
  '': 'fieldGenderUnspecified',
  male: 'fieldGenderMale',
  female: 'fieldGenderFemale',
  neutral: 'fieldGenderNeutral',
} as const;

export const formalityLabels = {
  '': 'fieldGenderUnspecified',
  formal: 'fieldFormalityFormal',
  polite: 'fieldFormalityPolite',
  intimate: 'fieldFormalityIntimate',
} as const;

export const appPageLabels = {
  'page-terms': 'appPageTerms',
  'page-privacy': 'appPagePrivacy',
  'page-guide': 'appPageGuide',
  'page-help': 'appPageHelp',
  'page-account-locked': 'appPageAccountLocked',
  'page-delete-account': 'appPageDeleteAccount',
} as const satisfies Record<keyof typeof import('@vietlearning/content/pages').APP_PAGE_MESSAGES, Parameters<T>[0]>;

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
  story: 'exStory', teach: 'exTeach', pickImage: 'exPickImage', listenPick: 'exListenPick', assemble: 'exAssemble', trace: 'exTrace', traceLetter: 'exTrace',
} as const satisfies Record<ExerciseRef['type'], Parameters<T>[0]>;

export const toneLabels = {
  ngang: 'toneNgang', huyen: 'toneHuyen', sac: 'toneSac', hoi: 'toneHoi', nga: 'toneNga', nang: 'toneNang',
} as const;
