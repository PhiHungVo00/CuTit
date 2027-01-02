import { useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { APP_PAGE_MESSAGES } from '@vietlearning/content/pages';
import {
  APP_GUIDE_TOPIC_PREFIX,
  AUTHORING_CONTENT_KINDS,
  PITCH_CONTOUR_MAX_POINTS,
  PITCH_CONTOUR_MAX_SEMITONE,
  PITCH_CONTOUR_MIN_POINTS,
  PITCH_CONTOUR_MIN_SEMITONE,
  draftSchemaFor,
  schemaFor,
  type AuthoringContentKind,
  type ContentKind,
} from '@vietlearning/contracts/course';
import { useI18n, type T } from '../i18n';
import { ReferenceInput } from './ReferenceInput';
import { DialogueFields, PitchReferenceFields, PlacementFields, SituationFields, StoryFields, ToneSetFields } from './StructuredFields';
import { honorificRelationLabels, listenerGenderLabels, speakerGenderLabels, targetDialectLabels, toneLabels } from './labels';
import type { ContentApi } from './api';
import { TraceGuideEditor } from './TraceGuideEditor';
import type { TraceGuide } from '@vietlearning/contracts/course';

export type Doc = Record<string, unknown>;
type Key = Parameters<T>[0];
export type FieldOption = readonly [string, Key?];
type Option = FieldOption;
type Field = {
  name: string;
  label: Key;
  optional?: boolean;
  keepEmpty?: boolean;
  options?: readonly Option[];
  reference?: ContentKind | readonly ContentKind[];
  number?: boolean;
  min?: number;
  max?: number;
  step?: number;
  nullable?: boolean;
  multiline?: boolean;
  maxLength?: number;
  hint?: Key;
};

const noteFields: readonly Field[] = [
  { name: 'note', label: 'fieldNoteVi', optional: true },
  { name: 'noteEn', label: 'fieldNoteEn', optional: true },
];
const image: Field = { name: 'image', label: 'fieldImage', reference: 'media', optional: true };

const templates = {
  unit: [
    { name: 'title', label: 'fieldTitle' },
    { name: 'titleEn', label: 'fieldTitleEn' },
    { name: 'icon', label: 'fieldIcon' },
    { name: 'group', label: 'fieldGroup', optional: true, options: [['', 'fieldRegular'], ['intro', 'fieldIntro']] },
  ],
  word: [{ name: 'vi', label: 'fieldVi' }, { name: 'en', label: 'fieldEn' }, ...noteFields, image],
  sentence: [
    { name: 'topic', label: 'fieldTopic' }, { name: 'level', label: 'fieldLevel', number: true },
    { name: 'translation', label: 'fieldTranslation' },
  ],
  letter: [
    { name: 'glyph', label: 'fieldGlyph' },
    { name: 'kind', label: 'fieldLetterKind', options: [['vowel', 'fieldVowel'], ['consonant', 'fieldConsonant'], ['digraph', 'fieldDigraph']] },
    { name: 'sound', label: 'fieldSound' },
    { name: 'nameAlt', label: 'fieldAltName', optional: true },
    { name: 'spellingNote', label: 'fieldNoteVi', optional: true },
    { name: 'spellingNoteEn', label: 'fieldNoteEn', optional: true },
  ],
  rime: [
    { name: 'text', label: 'fieldRime' },
    { name: 'regionNote', label: 'fieldNoteVi', optional: true },
    { name: 'regionNoteEn', label: 'fieldNoteEn', optional: true },
  ],
  syllable: [
    { name: 'text', label: 'fieldVi' },
    { name: 'onset', label: 'fieldOnset', reference: 'letter', optional: true, nullable: true },
    { name: 'rime', label: 'fieldRime', reference: ['letter', 'rime'] },
    { name: 'tone', label: 'fieldTone', options: Object.entries(toneLabels) },
    { name: 'en', label: 'fieldEn', optional: true }, image,
  ],
  media: [
    { name: 'altVi', label: 'fieldAltVi' }, { name: 'altEn', label: 'fieldAltEn' },
    { name: 'fluentName', label: 'fieldFluentName', optional: true },
  ],
  situation: [
    { name: 'scene', label: 'fieldSceneVi', multiline: true },
    { name: 'sceneEn', label: 'fieldSceneEn', multiline: true },
  ],
  story: [
    { name: 'title', label: 'fieldTitle' },
    { name: 'titleEn', label: 'fieldTitleEn' },
    { name: 'unit', label: 'fieldUnit', reference: 'unit' },
  ],
  dialogue: [
    { name: 'title', label: 'fieldTitle' },
    { name: 'titleEn', label: 'fieldTitleEn' },
    { name: 'unit', label: 'fieldUnit', reference: 'unit' },
    { name: 'aiScenarioId', label: 'fieldAiScenarioId', hint: 'fieldAiScenarioIdHint' },
  ],
  roleplay_scenario: [
    { name: 'title', label: 'fieldTitle', maxLength: 160 },
    { name: 'titleEn', label: 'fieldTitleEn', maxLength: 160 },
    { name: 'location', label: 'fieldLocation', maxLength: 160 },
    { name: 'locationEn', label: 'fieldLocationEn', maxLength: 160 },
    { name: 'targetDialect', label: 'fieldTargetDialect', options: Object.entries(targetDialectLabels) },
    { name: 'unit', label: 'fieldUnitOptional', reference: 'unit', optional: true, hint: 'fieldUnitHint' },
  ],
  culture_card: [
    { name: 'title', label: 'fieldTitle', maxLength: 160 },
    { name: 'titleEn', label: 'fieldTitleEn', maxLength: 160 },
    { name: 'category', label: 'fieldCategory', maxLength: 160 },
    { name: 'categoryEn', label: 'fieldCategoryEn', maxLength: 160 },
    { name: 'content', label: 'fieldContentVi', multiline: true, maxLength: 3000 },
    { name: 'contentEn', label: 'fieldContentEn', multiline: true, maxLength: 3000 },
  ],
  honorific_pair: [
    { name: 'relation', label: 'fieldRelation', options: Object.entries(honorificRelationLabels) },
    { name: 'category', label: 'fieldHonorificCategory', maxLength: 160, hint: 'fieldHonorificCategoryHint' },
    { name: 'relationName', label: 'fieldRelationName', maxLength: 160 },
    { name: 'relationNameEn', label: 'fieldRelationNameEn', optional: true, maxLength: 160 },
    { name: 'speaker', label: 'fieldSpeaker', maxLength: 160 },
    { name: 'listener', label: 'fieldListener', maxLength: 160 },
    { name: 'speakerAge', label: 'fieldSpeakerAge', number: true, min: 0, max: 150, step: 1 },
    { name: 'listenerAge', label: 'fieldListenerAge', number: true, min: 0, max: 150, step: 1 },
    { name: 'speakerGender', label: 'fieldSpeakerGender', optional: true, options: Object.entries(speakerGenderLabels) },
    { name: 'listenerGender', label: 'fieldListenerGender', optional: true, options: Object.entries(listenerGenderLabels) },
    { name: 'politeParticle', label: 'fieldPoliteParticle', optional: true, keepEmpty: true, maxLength: 160, hint: 'fieldPoliteParticleHint' },
    { name: 'ageRelationText', label: 'fieldAgeRelationText', maxLength: 160 },
    { name: 'contextLevelText', label: 'fieldContextLevelText', maxLength: 160 },
    { name: 'example', label: 'fieldExample', multiline: true, maxLength: 3000 },
    { name: 'explanation', label: 'fieldExplanationVi', multiline: true, maxLength: 3000 },
    { name: 'explanationEn', label: 'fieldExplanationEn', optional: true, multiline: true, maxLength: 3000 },
    { name: 'wisdom', label: 'fieldWisdomVi', multiline: true, maxLength: 3000 },
    { name: 'wisdomEn', label: 'fieldWisdomEn', optional: true, multiline: true, maxLength: 3000 },
  ],
  dialect_entry: [
    { name: 'north', label: 'audioNorth', maxLength: 160 },
    { name: 'central', label: 'unitsCentral', maxLength: 160 },
    { name: 'south', label: 'unitsSouth', maxLength: 160 },
    { name: 'meaning', label: 'fieldMeaning', maxLength: 160 },
  ],
  placement_question: [
    { name: 'level', label: 'fieldPlacementLevel', number: true, options: [['1'], ['2'], ['3'], ['4'], ['5'], ['6']] },
    { name: 'prompt', label: 'fieldPlacementPromptVi', multiline: true },
    { name: 'promptEn', label: 'fieldPlacementPromptEn', multiline: true },
  ],
  tone_set: [{ name: 'base', label: 'fieldToneBase' }],
  pitch_reference: [
    { name: 'name', label: 'fieldPitchNameVi', maxLength: 160 },
    { name: 'nameEn', label: 'fieldPitchNameEn', maxLength: 160 },
    { name: 'mark', label: 'fieldPitchMarkVi', maxLength: 160 },
    { name: 'markEn', label: 'fieldPitchMarkEn', maxLength: 160 },
    { name: 'syllable', label: 'fieldPitchSyllable', maxLength: 160 },
    { name: 'meaning', label: 'fieldPitchMeaningVi', maxLength: 160 },
    { name: 'meaningEn', label: 'fieldPitchMeaningEn', maxLength: 160 },
    { name: 'description', label: 'fieldPitchDescriptionVi', multiline: true, maxLength: 300 },
    { name: 'descriptionEn', label: 'fieldPitchDescriptionEn', multiline: true, maxLength: 300 },
  ],
  app_page: [],
} as const satisfies Partial<Record<AuthoringContentKind, readonly Field[]>>;

export type EditableKind = keyof typeof templates;
export const editableKinds = AUTHORING_CONTENT_KINDS.filter(isEditableKind);
export const creatableKinds = editableKinds.filter((kind) => kind !== 'app_page' && kind !== 'pitch_reference');

export function isEditableKind(kind: AuthoringContentKind): kind is EditableKind {
  return Object.hasOwnProperty.call(templates, kind);
}

export function initialDoc(kind: AuthoringContentKind): Doc {
  switch (kind) {
    case 'unit': return { level: 'A1', icon: '📗', lessons: [], testOut: [] };
    case 'letter': return { kind: 'vowel' };
    case 'syllable': return { onset: null, tone: 'ngang' };
    case 'media': return { kind: 'image', source: 'other' };
    case 'sentence': return { level: 1, tokens: [{ text: '', tag: '' }], accepted: [[0]] };
    case 'situation': return {
      scene: '', sceneEn: '',
      context: { speakerAge: 20, listenerAge: 50, relation: 'social' },
      a6: { speaker: '', listener: '', pairId: '', explanation: '', explanationEn: '' },
    };
    case 'story': return {
      unit: '', title: '', titleEn: '',
      lines: [{ speaker: '', text: '', en: '' }],
      questions: [],
    };
    case 'dialogue': return {
      unit: '', aiScenarioId: '', title: '', titleEn: '', start: 'n1',
      nodes: [{ id: 'n1', cutit: '', cutitEn: '', options: [] }],
    };
    case 'roleplay_scenario': return { title: '', titleEn: '', location: '', locationEn: '', targetDialect: 'all', tasks: [''], tasksEn: [''] };
    case 'culture_card': return { title: '', titleEn: '', category: '', categoryEn: '', content: '', contentEn: '' };
    case 'honorific_pair': return {
      relation: 'kin', category: 'kin', relationName: '',
      speakerAge: 20, listenerAge: 50, speaker: '', listener: '',
      politeParticle: '', ageRelationText: '', contextLevelText: '',
      example: '', explanation: '', wisdom: '',
    };
    case 'dialect_entry': return { north: '', central: '', south: '', meaning: '' };
    case 'placement_question': return { level: 1, prompt: '', promptEn: '', options: ['', '', '', ''], answer: 0 };
    case 'tone_set': return { base: '', forms: {} };
    case 'pitch_reference': return {
      id: 'ngang', name: '', nameEn: '', mark: '', markEn: '', syllable: '',
      meaning: '', meaningEn: '', description: '', descriptionEn: '',
      contour: Array(10).fill(0),
    };
    case 'app_page': return { id: 'page-terms', vi: {}, en: {} };
    default: return {};
  }
}

export type ValidationErrorKey =
  | 'contentRequired'
  | 'contentBadField'
  | 'fieldLabelTooLong'
  | 'fieldTaskTooLong'
  | 'fieldContentTooLong'
  | 'fieldTasksCount'
  | 'fieldTasksMismatch'
  | 'fieldAgeRange'
  | 'fieldLinesRequired'
  | 'fieldNodesRequired'
  | 'fieldNextMissing'
  | 'fieldNodeIdDuplicate'
  | 'fieldStartMissing'
  | 'fieldAppPageEmpty'
  | 'fieldAppPageTooMany'
  | 'fieldPageTextTooLong'
  | 'fieldPitchContourCount'
  | 'fieldPitchContourRange'
  | 'fieldPitchContourNumber';

const nonEmpty = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
function validateContext(raw: unknown, prefix: string, errors: Record<string, ValidationErrorKey>) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors[prefix] = 'contentRequired';
    return;
  }
  const ctx = raw as Record<string, unknown>;
  for (const name of ['speakerAge', 'listenerAge'] as const) {
    const value = ctx[name];
    if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) {
      errors[`${prefix}.${name}`] = 'contentRequired';
    } else if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 150) {
      errors[`${prefix}.${name}`] = 'fieldAgeRange';
    }
  }
  if (!nonEmpty(ctx.relation)) errors[`${prefix}.relation`] = 'contentRequired';
}

export function validateDoc(kind: AuthoringContentKind, doc: Doc, creating: boolean): Record<string, ValidationErrorKey> {
  const errors: Record<string, ValidationErrorKey> = {};
  const schema = creating ? draftSchemaFor(kind) : schemaFor(kind);
  const parsed = schema.safeParse(doc);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) errors[issue.path.join('.')] = 'contentBadField';
  }
  if (isEditableKind(kind)) {
    const fields: readonly Field[] = templates[kind];
    for (const field of fields) {
      const value = doc[field.name];
      if (!field.optional && (value == null || (typeof value === 'string' && !value.trim()))) {
        errors[field.name] = 'contentRequired';
      } else if (field.maxLength && typeof value === 'string' && value.trim().length > field.maxLength) {
        errors[field.name] = field.multiline ? 'fieldContentTooLong' : 'fieldLabelTooLong';
      }
    }
  }
  if (kind === 'roleplay_scenario') {
    const tasks = Array.isArray(doc.tasks) ? doc.tasks : [];
    const tasksEn = Array.isArray(doc.tasksEn) ? doc.tasksEn : [];
    if (tasks.length < 1 || tasks.length > 10 || tasksEn.length < 1 || tasksEn.length > 10) {
      errors.tasks = 'fieldTasksCount';
    }
    if (tasks.length !== tasksEn.length) {
      errors.tasksEn = 'fieldTasksMismatch';
    }
    const count = Math.max(tasks.length, tasksEn.length);
    for (let index = 0; index < count; index++) {
      for (const [name, list] of [['tasks', tasks], ['tasksEn', tasksEn]] as const) {
        const value = list[index];
        if (typeof value !== 'string' || !value.trim()) errors[`${name}.${index}`] = 'contentRequired';
        else if (value.trim().length > 300) errors[`${name}.${index}`] = 'fieldTaskTooLong';
      }
    }
    if (doc.unit !== undefined && doc.unit !== '' && (typeof doc.unit !== 'string' || !/^[A-Za-z0-9_-]{1,32}$/.test(doc.unit))) {
      errors.unit = 'contentBadField';
    }
  }
  if (kind === 'honorific_pair') {
    for (const name of ['speakerAge', 'listenerAge'] as const) {
      const value = doc[name];
      if (typeof value === 'number' && (!Number.isInteger(value) || value < 0 || value > 150)) {
        errors[name] = 'fieldAgeRange';
      }
    }
  }
  if (kind === 'tone_set') {
    // validated by schema
  }
  if (kind === 'pitch_reference') {
    const contour = Array.isArray(doc.contour) ? doc.contour : [];
    if (contour.length < PITCH_CONTOUR_MIN_POINTS || contour.length > PITCH_CONTOUR_MAX_POINTS) {
      errors.contour = 'fieldPitchContourCount';
    }
    contour.forEach((pt, idx) => {
      if (typeof pt !== 'number' || !Number.isFinite(pt)) {
        errors[`contour.${idx}`] = 'fieldPitchContourNumber';
      } else if (pt < PITCH_CONTOUR_MIN_SEMITONE || pt > PITCH_CONTOUR_MAX_SEMITONE) {
        errors[`contour.${idx}`] = 'fieldPitchContourRange';
      }
    });
  }
  if (kind === 'app_page') {
    for (const side of ['vi', 'en'] as const) {
      const map = doc[side];
      if (!map || typeof map !== 'object' || Array.isArray(map)) {
        errors[side] = 'contentBadField';
        continue;
      }
      const entries = Object.entries(map as Record<string, unknown>);
      if (entries.length === 0) errors[side] = 'fieldAppPageEmpty';
      else if (entries.length > 100) errors[side] = 'fieldAppPageTooMany';
      for (const [key, value] of entries) {
        if (typeof value !== 'string' || !value.trim()) {
          errors[`${side}.${key}`] = 'contentRequired';
        } else if (value.trim().length > 4000) {
          errors[`${side}.${key}`] = 'fieldPageTextTooLong';
        }
      }
    }
  }
  if (kind === 'sentence') {
    const tokens = Array.isArray(doc.tokens) ? doc.tokens as Token[] : [];
    if (!tokens.length) errors.tokens = 'contentRequired';
    tokens.forEach((token, index) => {
      if (!token.text?.trim()) errors[`tokens.${index}.text`] = 'contentRequired';
      if (!token.tag?.trim()) errors[`tokens.${index}.tag`] = 'contentRequired';
    });
    const accepted = Array.isArray(doc.accepted) ? doc.accepted as number[][] : [];
    if (!accepted.length || accepted.some((order) =>
      !order.length || new Set(order).size !== order.length || order.some((index) => !Number.isInteger(index) || index < 0 || index >= tokens.length),
    )) errors.accepted = 'contentBadField';
  }
  if (kind === 'situation') {
    validateContext(doc.context, 'context', errors);
    const a6 = doc.a6 && typeof doc.a6 === 'object' && !Array.isArray(doc.a6) ? (doc.a6 as Record<string, unknown>) : {};
    for (const key of ['speaker', 'listener', 'pairId', 'explanation', 'explanationEn'] as const) {
      if (!nonEmpty(a6[key])) errors[`a6.${key}`] = 'contentRequired';
    }
  }
  if (kind === 'story') {
    const lines = Array.isArray(doc.lines) ? doc.lines : [];
    if (!lines.length) errors.lines = 'fieldLinesRequired';
    lines.forEach((item, index) => {
      const row = item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>) : {};
      for (const key of ['speaker', 'text', 'en'] as const) {
        if (!nonEmpty(row[key])) errors[`lines.${index}.${key}`] = 'contentRequired';
      }
    });
    const questions = Array.isArray(doc.questions) ? doc.questions : [];
    questions.forEach((item, qIndex) => {
      const row = item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>) : {};
      for (const key of ['q', 'qEn', 'answer'] as const) {
        if (!nonEmpty(row[key])) errors[`questions.${qIndex}.${key}`] = 'contentRequired';
      }
      const distractors = Array.isArray(row.distractors) ? row.distractors : [];
      distractors.forEach((dist, dIndex) => {
        if (!nonEmpty(dist)) errors[`questions.${qIndex}.distractors.${dIndex}`] = 'contentRequired';
      });
    });
  }
  if (kind === 'dialogue') {
    const nodes = Array.isArray(doc.nodes) ? doc.nodes : [];
    if (!nodes.length) errors.nodes = 'fieldNodesRequired';
    const seen = new Map<string, number>();
    nodes.forEach((item, nIndex) => {
      const row = item && typeof item === 'object' && !Array.isArray(item) ? (item as Record<string, unknown>) : {};
      const id = typeof row.id === 'string' ? row.id.trim() : '';
      if (!id) errors[`nodes.${nIndex}.id`] = 'contentRequired';
      else if (seen.has(id)) {
        errors[`nodes.${seen.get(id)!}.id`] = 'fieldNodeIdDuplicate';
        errors[`nodes.${nIndex}.id`] = 'fieldNodeIdDuplicate';
      } else seen.set(id, nIndex);
      if (!nonEmpty(row.cutit)) errors[`nodes.${nIndex}.cutit`] = 'contentRequired';
      if (!nonEmpty(row.cutitEn)) errors[`nodes.${nIndex}.cutitEn`] = 'contentRequired';
      if (row.context !== undefined) validateContext(row.context, `nodes.${nIndex}.context`, errors);
      if (row.a6 !== undefined) {
        const a6 = row.a6 && typeof row.a6 === 'object' && !Array.isArray(row.a6) ? (row.a6 as Record<string, unknown>) : {};
        if (!nonEmpty(a6.speaker)) errors[`nodes.${nIndex}.a6.speaker`] = 'contentRequired';
        if (!nonEmpty(a6.listener)) errors[`nodes.${nIndex}.a6.listener`] = 'contentRequired';
      }
      const options = Array.isArray(row.options) ? row.options : [];
      if (!options.length) errors[`nodes.${nIndex}.options`] = 'contentRequired';
      options.forEach((opt, oIndex) => {
        const o = opt && typeof opt === 'object' && !Array.isArray(opt) ? (opt as Record<string, unknown>) : {};
        for (const key of ['text', 'textEn', 'next'] as const) {
          if (!nonEmpty(o[key])) errors[`nodes.${nIndex}.options.${oIndex}.${key}`] = 'contentRequired';
        }
        if (o.a6 !== undefined) {
          const a6 = o.a6 && typeof o.a6 === 'object' && !Array.isArray(o.a6) ? (o.a6 as Record<string, unknown>) : {};
          if (!nonEmpty(a6.speaker)) errors[`nodes.${nIndex}.options.${oIndex}.a6.speaker`] = 'contentRequired';
          if (!nonEmpty(a6.listener)) errors[`nodes.${nIndex}.options.${oIndex}.a6.listener`] = 'contentRequired';
        }
      });
    });
    const targets = new Set(['end-ok', 'end-retry', ...seen.keys()]);
    nodes.forEach((item, nIndex) => {
      const options = (item as { options?: unknown } | null)?.options;
      if (!Array.isArray(options)) return;
      options.forEach((opt, oIndex) => {
        const next = (opt as { next?: unknown } | null)?.next;
        if (nonEmpty(next) && !targets.has((next as string).trim())) errors[`nodes.${nIndex}.options.${oIndex}.next`] = 'fieldNextMissing';
      });
    });
    const start = typeof doc.start === 'string' ? doc.start.trim() : '';
    if (!start) errors.start = 'contentRequired';
    else if (!seen.has(start)) errors.start = 'fieldStartMissing';
  }
  if (kind === 'unit' && Array.isArray(doc.lessons)) {
    doc.lessons.forEach((lesson, index) => {
      for (const name of ['title', 'titleEn']) {
        if (typeof lesson[name] === 'string' && !lesson[name].trim()) {
          errors[`lessons.${index}.${name}`] = 'contentRequired';
        }
      }
    });
  }
  return errors;
}

export function ItemFields({ api, kind, doc, set, errors, pending }: {
  api: ContentApi;
  kind: EditableKind;
  doc: Doc;
  set(name: string, value: unknown): void;
  errors: Record<string, string>;
  pending(name: string, value: boolean): void;
}) {
  const { t } = useI18n();
  const fields: readonly Field[] = templates[kind];
  return <>
    {fields.length > 0 && <div className="content-fields">
      {fields.map((field) => {
        const setValue = (value: string | undefined) => set(field.name,
          value ? (field.number ? Number(value) : value) : field.keepEmpty ? '' : field.nullable ? null : undefined);
        const label = t(field.label);
        if (field.reference) return <ReferenceInput key={field.name} api={api} kinds={field.reference}
          label={label} hint={field.hint ? t(field.hint) : undefined}
          value={doc[field.name] as string | null | undefined} required={!field.optional}
          error={errors[field.name]} onChange={setValue} onPending={(value) => pending(field.name, value)} />;
        return <ValueField key={field.name} label={label} value={String(doc[field.name] ?? '')}
          error={errors[field.name]} number={field.number} min={field.min} max={field.max} step={field.step}
          multiline={field.multiline} options={field.options}
          hint={field.hint ? t(field.hint) : undefined} onChange={setValue} />;
      })}
    </div>}
    {kind === 'sentence' && <SentenceFields doc={doc} set={set} errors={errors} />}
    {kind === 'letter' && <TraceGuideEditor value={doc.traceGuide as TraceGuide | undefined}
      onChange={(guide) => set('traceGuide', guide)}
      error={Object.entries(errors).find(([key]) => key === 'traceGuide' || key.startsWith('traceGuide.'))?.[1]} />}
    {kind === 'situation' && <SituationFields doc={doc} set={set} errors={errors} />}
    {kind === 'story' && <StoryFields doc={doc} set={set} errors={errors} />}
    {kind === 'dialogue' && <DialogueFields doc={doc} set={set} errors={errors} />}
    {kind === 'roleplay_scenario' && <RoleplayTasksField doc={doc} set={set} errors={errors} />}
    {kind === 'placement_question' && <PlacementFields doc={doc} set={set} errors={errors} />}
    {kind === 'tone_set' && <ToneSetFields doc={doc} set={set} errors={errors} />}
    {kind === 'pitch_reference' && <PitchReferenceFields doc={doc} set={set} errors={errors} />}
    {kind === 'app_page' && <AppPageFields doc={doc} set={set} errors={errors} />}
  </>;
}

export function ValueField({ label, value, error, options, number, min, max, step, placeholder, multiline, rows, hint, wide, onChange }: {
  label: string; value: string; error?: string; options?: readonly Option[];
  number?: boolean; min?: number; max?: number; step?: number;
  multiline?: boolean; rows?: number; hint?: string; wide?: boolean; placeholder?: string;
  onChange(value: string): void;
}) {
  const { t } = useI18n();
  const id = useId();
  const describedBy = [hint ? id + '-hint' : undefined, error ? id + '-error' : undefined].filter(Boolean).join(' ') || undefined;
  const props = { id, value, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy };
  return <div className={multiline || wide ? 'content-field-wide' : undefined}>
    <label htmlFor={id}>{label}</label>
    {hint && <p id={id + '-hint'} className="small muted content-field-hint">{hint}</p>}
    {options ? <select {...props} onChange={(event) => onChange(event.target.value)}>
      {options.map(([value, name]) => <option key={value} value={value}>{name ? t(name) : value === 'ai' ? 'AI' : value === 'fluent' ? 'Fluent' : value}</option>)}
    </select> : multiline ? <textarea {...props} rows={rows ?? 6} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
      : <input {...props} type={number ? 'number' : 'text'} min={min} max={max} step={step} onChange={(event) => onChange(event.target.value)} />}
    {error && <p id={id + '-error'} className="content-field-error">{error}</p>}
  </div>;
}

function AppPageFields({ doc, set, errors }: {
  doc: Doc; set(name: string, value: unknown): void; errors: Record<string, string>;
}) {
  const { t } = useI18n();
  const pageId = typeof doc.id === 'string' && Object.prototype.hasOwnProperty.call(APP_PAGE_MESSAGES, doc.id)
    ? doc.id as keyof typeof APP_PAGE_MESSAGES
    : undefined;
  const base = pageId ? APP_PAGE_MESSAGES[pageId] : undefined;
  const viDoc = (doc.vi && typeof doc.vi === 'object' && !Array.isArray(doc.vi) ? doc.vi : {}) as Record<string, unknown>;
  const enDoc = (doc.en && typeof doc.en === 'object' && !Array.isArray(doc.en) ? doc.en : {}) as Record<string, unknown>;
  const keys = Array.from(new Set([
    ...(base ? Object.keys(base.vi) : []),
    ...(base ? Object.keys(base.en) : []),
    ...Object.keys(viDoc),
    ...Object.keys(enDoc),
  ]));
  const update = (side: 'vi' | 'en', key: string, value: string) => {
    const next = { ...(side === 'vi' ? viDoc : enDoc) };
    if (value === '') delete next[key];
    else next[key] = value;
    set(side, next);
  };
  return <fieldset className="content-group">
    <legend>{t('fieldAppPageTexts')}</legend>
    <p className="small muted content-section-hint">{t('fieldAppPageHint')}</p>
    {pageId === 'page-delete-account' &&
      <p className="small muted content-section-hint">{t('fieldAppPageDeleteAccountHint')}</p>}
    {pageId === 'page-guide' &&
      <p className="small muted content-section-hint">{t('fieldAppPageGuideHint')}</p>}
    {errors.vi && <p className="content-field-error" role="alert">{t('fieldVi')}: {errors.vi}</p>}
    {errors.en && <p className="content-field-error" role="alert">{t('fieldEn')}: {errors.en}</p>}
    <ol className="content-order">
      {keys.map((key) => {
        const baseVi = base && Object.prototype.hasOwnProperty.call(base.vi, key) ? (base.vi as Record<string, string>)[key] : undefined;
        const baseEn = base && Object.prototype.hasOwnProperty.call(base.en, key) ? (base.en as Record<string, string>)[key] : undefined;
        const viValue = typeof viDoc[key] === 'string' ? viDoc[key] as string : '';
        const enValue = typeof enDoc[key] === 'string' ? enDoc[key] as string : '';
        const guideTopic = pageId === 'page-guide' && key.startsWith(APP_GUIDE_TOPIC_PREFIX);
        const label = (text: string | undefined) => guideTopic ? text?.split('\n')[0] ?? key : text ?? key;
        const long = guideTopic || [baseVi, baseEn, viValue, enValue].some((text) => text !== undefined && (text.length > 80 || text.includes('\n')));
        const rows = (text: string) => Math.min(8, Math.max(3, Math.ceil(Math.max(text.length, 1) / 80)));
        return <li className="content-task-row" key={key}>
          <div className="content-fields content-page-fields">
            <ValueField label={`${t('fieldVi')}: ${label(baseVi)}`} value={viValue}
              placeholder={guideTopic ? baseVi : undefined}
              error={errors[`vi.${key}`]} multiline={long} rows={rows(viValue || baseVi || '')} wide={long}
              onChange={(value) => update('vi', key, value)} />
            <ValueField label={`${t('fieldEn')}: ${label(baseEn)}`} value={enValue}
              placeholder={guideTopic ? baseEn : undefined}
              error={errors[`en.${key}`]} multiline={long} rows={rows(enValue || baseEn || '')} wide={long}
              onChange={(value) => update('en', key, value)} />
          </div>
        </li>;
      })}
    </ol>
  </fieldset>;
}

function RoleplayTasksField({ doc, set, errors }: {
  doc: Doc; set(name: string, value: unknown): void; errors: Record<string, string>;
}) {
  const { t } = useI18n();
  const tasks = Array.isArray(doc.tasks) ? doc.tasks.map((item) => (typeof item === 'string' ? item : '')) : [];
  const tasksEn = Array.isArray(doc.tasksEn) ? doc.tasksEn.map((item) => (typeof item === 'string' ? item : '')) : [];
  const count = Math.max(tasks.length, tasksEn.length);
  const viValues = Array.from({ length: count }, (_, i) => tasks[i] ?? '');
  const enValues = Array.from({ length: count }, (_, i) => tasksEn[i] ?? '');
  const commit = (nextVi: string[], nextEn: string[]) => {
    set('tasks', nextVi);
    set('tasksEn', nextEn);
  };
  const update = (index: number, side: 'vi' | 'en', value: string) => {
    const nextVi = [...viValues];
    const nextEn = [...enValues];
    if (side === 'vi') nextVi[index] = value;
    else nextEn[index] = value;
    commit(nextVi, nextEn);
  };
  const move = (index: number, direction: -1 | 1) => {
    const nextVi = [...viValues];
    const nextEn = [...enValues];
    [nextVi[index], nextVi[index + direction]] = [nextVi[index + direction], nextVi[index]];
    [nextEn[index], nextEn[index + direction]] = [nextEn[index + direction], nextEn[index]];
    commit(nextVi, nextEn);
  };
  const remove = (index: number) => {
    commit(viValues.filter((_, i) => i !== index), enValues.filter((_, i) => i !== index));
  };
  const add = () => {
    if (count >= 10) return;
    commit([...viValues, ''], [...enValues, '']);
  };
  return <fieldset className="content-group">
    <legend>{t('fieldTasks')}</legend>
    <p className="small muted content-section-hint">{t('fieldTasksHint', { n: count, max: 10 })}</p>
    {errors.tasks && <p className="content-field-error" role="alert">{errors.tasks}</p>}
    {errors.tasksEn && <p className="content-field-error" role="alert">{errors.tasksEn}</p>}
    <ol className="content-order">
      {Array.from({ length: count }, (_, index) => {
        const label = t('fieldTaskLabel', { n: index + 1 });
        return <li className="content-task-row" key={index}>
          <div className="content-task-head">
            <span className="content-position" aria-hidden="true">{index + 1}</span>
            <div className="row gap content-move">
              <button type="button" className="copy-btn" aria-label={t('unitsMoveUp', { label })} disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
              <button type="button" className="copy-btn" aria-label={t('unitsMoveDown', { label })} disabled={index === count - 1} onClick={() => move(index, 1)}>↓</button>
              <button type="button" className="copy-btn" aria-label={t('unitsRemove', { label })} disabled={count <= 1} onClick={() => remove(index)}>×</button>
            </div>
          </div>
          <div className="content-fields">
            <ValueField label={`${index + 1}. ${t('fieldTaskVi')}`} value={viValues[index]}
              error={errors[`tasks.${index}`]} onChange={(value) => update(index, 'vi', value)} />
            <ValueField label={`${index + 1}. ${t('fieldTaskEn')}`} value={enValues[index]}
              error={errors[`tasksEn.${index}`]} onChange={(value) => update(index, 'en', value)} />
          </div>
        </li>;
      })}
    </ol>
    <Button type="button" variant="secondary" disabled={count >= 10} onClick={add}>{t('fieldAddTask')}</Button>
  </fieldset>;
}

const SENTENCE_BUILDER_TEXT = {
  vi: {
    label: 'Hiện ở màn Ghép câu',
    hint: 'Mặc định: câu kho cũ (s*) hiện, câu khóa học (cs*) ẩn cho đến khi bật.',
  },
  en: {
    label: 'Show in Sentence Builder',
    hint: 'Default: legacy sentences (s*) are shown; course sentences (cs*) stay hidden until enabled.',
  },
} as const;

type Token = { text: string; tag: string };
function SentenceFields({ doc, set, errors }: {
  doc: Doc; set(name: string, value: unknown): void; errors: Record<string, string>;
}) {
  const { t, lang } = useI18n();
  const builderHintId = useId();
  const builderText = SENTENCE_BUILDER_TEXT[lang];
  const showInBuilder = typeof doc.showInBuilder === 'boolean'
    ? doc.showInBuilder
    : typeof doc.id === 'string' && doc.id.length > 0 && doc.id[0] !== 'c';
  const tokens = (doc.tokens ?? []) as Token[];
  const [orders, setOrders] = useState(() => ((doc.accepted ?? []) as number[][])
    .map((order) => order.map((index) => index + 1).join(', ')).join('\n'));
  const updateOrders = (raw: string) => {
    setOrders(raw);
    set('accepted', raw.split('\n').filter((line) => line.trim()).map((line) =>
      line.split(',').map((part) => /^\d+$/.test(part.trim()) ? Number(part) - 1 : NaN)));
  };
  return <fieldset className="content-group">
    <legend>{t('fieldTokens')}</legend>
    <div className="content-field-wide">
      <label className="content-check">
        <input type="checkbox" checked={showInBuilder} aria-describedby={builderHintId}
          onChange={(event) => set('showInBuilder', event.target.checked)} />
        <span>{builderText.label}</span>
      </label>
      <p id={builderHintId} className="small muted content-field-hint">{builderText.hint}</p>
    </div>
    {tokens.map((token, index) => <div className="content-token" key={index}>
      {(['text', 'tag'] as const).map((key) => <ValueField key={key}
        label={`${index + 1}. ${t(key === 'text' ? 'fieldToken' : 'fieldTag')}`} value={token[key]}
        error={errors[`tokens.${index}.${key}`]}
        onChange={(value) => set('tokens', tokens.map((item, i) => i === index ? { ...item, [key]: value } : item))} />)}
      <Button type="button" variant="secondary" disabled={tokens.length < 2}
        onClick={() => set('tokens', tokens.filter((_, i) => i !== index))}>
        {t('unitsRemove', { label: index + 1 })}
      </Button>
    </div>)}
    <Button type="button" variant="secondary" onClick={() => set('tokens', [...tokens, { text: '', tag: '' }])}>{t('fieldAddToken')}</Button>
    <label className="content-order-field">{t('fieldAccepted')}
      <span className="small muted">{t('fieldAcceptedHint')}</span>
      <textarea rows={3} value={orders} aria-invalid={Boolean(errors.accepted)} onChange={(event) => updateOrders(event.target.value)} />
      {errors.accepted && <span className="content-field-error">{errors.accepted}</span>}
    </label>
  </fieldset>;
}
