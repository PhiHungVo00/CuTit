import { useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { CONTENT_KINDS, draftSchemaFor, schemaFor, type ContentKind } from '@vietlearning/contracts/course';
import { useI18n, type T } from '../i18n';
import { ReferenceInput } from './ReferenceInput';
import { toneLabels } from './labels';
import type { ContentApi } from './api';

export type Doc = Record<string, unknown>;
type Key = Parameters<T>[0];
type Option = readonly [string, Key?];
type Field = {
  name: string;
  label: Key;
  optional?: boolean;
  options?: readonly Option[];
  reference?: ContentKind | readonly ContentKind[];
  number?: boolean;
  nullable?: boolean;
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
    { name: 'source', label: 'fieldImageSource', options: [['fluent'], ['ai'], ['other', 'fieldOther']] },
    { name: 'license', label: 'fieldLicense' }, { name: 'credit', label: 'fieldCredit' },
    { name: 'altVi', label: 'fieldAltVi' }, { name: 'altEn', label: 'fieldAltEn' },
    { name: 'fluentName', label: 'fieldFluentName', optional: true },
  ],
} as const satisfies Partial<Record<ContentKind, readonly Field[]>>;

export type EditableKind = keyof typeof templates;
export const editableKinds = CONTENT_KINDS.filter(isEditableKind);

export function isEditableKind(kind: ContentKind): kind is EditableKind {
  return Object.hasOwnProperty.call(templates, kind);
}

export function initialDoc(kind: ContentKind): Doc {
  switch (kind) {
    case 'unit': return { level: 'A1', icon: '📗', lessons: [], testOut: [] };
    case 'letter': return { kind: 'vowel' };
    case 'syllable': return { onset: null, tone: 'ngang' };
    case 'media': return { kind: 'image', source: 'other' };
    case 'sentence': return { level: 1, tokens: [{ text: '', tag: '' }], accepted: [[0]] };
    default: return {};
  }
}

export function validateDoc(kind: ContentKind, doc: Doc, creating: boolean): Record<string, 'contentRequired' | 'contentBadField'> {
  const errors: Record<string, 'contentRequired' | 'contentBadField'> = {};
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
    <div className="content-fields">
      {fields.map((field) => {
        const setValue = (value: string | undefined) => set(field.name,
          value ? (field.number ? Number(value) : value) : field.nullable ? null : undefined);
        const label = t(field.label);
        if (field.reference) return <ReferenceInput key={field.name} api={api} kinds={field.reference}
          label={label} value={doc[field.name] as string | null | undefined} required={!field.optional}
          error={errors[field.name]} onChange={setValue} onPending={(value) => pending(field.name, value)} />;
        return <ValueField key={field.name} label={label} value={String(doc[field.name] ?? '')}
          error={errors[field.name]} number={field.number} options={field.options} onChange={setValue} />;
      })}
    </div>
    {kind === 'sentence' && <SentenceFields doc={doc} set={set} errors={errors} />}
  </>;
}

function ValueField({ label, value, error, options, number, onChange }: {
  label: string; value: string; error?: string; options?: readonly Option[];
  number?: boolean; onChange(value: string): void;
}) {
  const { t } = useI18n();
  const id = useId();
  const props = { id, value, 'aria-invalid': Boolean(error), 'aria-describedby': error ? id + '-error' : undefined };
  return <div>
    <label htmlFor={id}>{label}</label>
    {options ? <select {...props} onChange={(event) => onChange(event.target.value)}>
      {options.map(([value, name]) => <option key={value} value={value}>{name ? t(name) : value === 'ai' ? 'AI' : 'Fluent'}</option>)}
    </select> : <input {...props} type={number ? 'number' : 'text'} onChange={(event) => onChange(event.target.value)} />}
    {error && <p id={id + '-error'} className="content-field-error">{error}</p>}
  </div>;
}

type Token = { text: string; tag: string };
function SentenceFields({ doc, set, errors }: {
  doc: Doc; set(name: string, value: unknown): void; errors: Record<string, string>;
}) {
  const { t } = useI18n();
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
