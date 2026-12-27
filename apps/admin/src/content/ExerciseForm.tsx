import { useState } from 'react';
import { Button } from '@vietlearning/ui';
import { ExerciseRefSchema, TRACE_GLYPHS, type AuthoringContentKind, type ContentKind, type ExerciseRef } from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import type { ContentApi } from './api';
import { exerciseLabels, kindLabels, toneLabels } from './labels';
import { ReferenceInput } from './ReferenceInput';

type ExerciseType = ExerciseRef['type'];

const directRefs = {
  meaning: ['word', 'word'], listen: ['word', 'word'], fill: ['sentence', 'sentence'],
  build: ['sentence', 'sentence'], speak: ['sentence', 'sentence'], situation: ['situation', 'situation'],
  story: ['story', 'story'], assemble: ['syllable', 'syllable'],
  pronoun: ['honorific_pair', 'pair'], dialect: ['dialect_entry', 'entry'],
} as const satisfies Partial<Record<ExerciseType, readonly [AuthoringContentKind, string]>>;

const targetKinds = {
  teach: ['word', 'syllable', 'letter', 'rime'],
  pickImage: ['word', 'syllable'],
  listenPick: ['syllable', 'letter', 'rime'],
} as const satisfies Partial<Record<ExerciseType, readonly ContentKind[]>>;

export function linkedContent(ref: ExerciseRef): { kind: AuthoringContentKind; id: string } | undefined {
  if ('target' in ref) return ref.target;
  const link = directRefs[ref.type as keyof typeof directRefs];
  return link ? { kind: link[0], id: (ref as unknown as Record<string, string>)[link[1]] } : undefined;
}

export function exerciseCaption(ref: ExerciseRef): string {
  return linkedContent(ref)?.id ?? ('word' in ref ? ref.word : 'pair' in ref ? ref.pair : 'entry' in ref ? ref.entry : 'glyph' in ref ? ref.glyph : '');
}

export function ExerciseForm({ api, onAdd }: { api: ContentApi; onAdd(ref: ExerciseRef): void }) {
  const { t } = useI18n();
  const [type, setType] = useState<ExerciseType | ''>('');
  return <div className="content-group content-add">
    <label>{t('unitsPickType')}
      <select value={type} onChange={(event) => setType(event.target.value as typeof type)}>
        <option value="">—</option>
        {ExerciseRefSchema.options.map((schema) => {
          const value = schema.shape.type.value;
          return <option key={value} value={value}>{t(exerciseLabels[value])}</option>;
        })}
      </select>
    </label>
    {type && <ExerciseOptions key={type} api={api} type={type} onAdd={(ref) => { onAdd(ref); setType(''); }} />}
  </div>;
}

function ExerciseOptions({ api, type, onAdd }: { api: ContentApi; type: ExerciseType; onAdd(ref: ExerciseRef): void }) {
  const { t, lang } = useI18n();
  const [values, setValues] = useState<Record<string, unknown>>({ dir: 'vi-en', blank: 0, region: 'central', tone: 'ngang', glyph: 'a' });
  const [id, setId] = useState<string>();
  const [pending, setPending] = useState(false);
  const targets = targetKinds[type as keyof typeof targetKinds];
  const [target, setTarget] = useState<ContentKind | undefined>(targets?.[0]);
  const direct = directRefs[type as keyof typeof directRefs];
  const kind = target ?? direct?.[0];
  const input = { type, ...values, ...(target ? { target: { kind: target, id } } : direct ? { [direct[1]]: id } : {}) };
  const parsed = ExerciseRefSchema.safeParse(input);
  const region = values.region === 'south' ? 'south' : 'central';

  const set = (name: string, value: unknown) => setValues((before) => ({ ...before, [name]: value }));
  const select = (name: string, label: string, options: readonly (readonly [string, string])[]) =>
    <label>{label}
      <select value={String(values[name] ?? '')} onChange={(event) => set(name, event.target.value || undefined)}>
        {values[name] === undefined && <option value="">—</option>}
        {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>;

  return <>
    {targets && <label>{t('unitsTarget')}
      <select value={target} onChange={(event) => { setTarget(event.target.value as ContentKind); setId(undefined); setPending(false); }}>
        {targets.map((value) => <option key={value} value={value}>{t(kindLabels[value])}</option>)}
      </select>
    </label>}
    {type === 'meaning' && select('dir', t('unitsDirection'), [['vi-en', t('unitsViEn')], ['en-vi', t('unitsEnVi')]])}
    {type === 'fill' && <label>{t('unitsBlank')}
      <input type="number" min={1} step={1} value={typeof values.blank === 'number' ? values.blank + 1 : ''}
        onChange={(event) => set('blank', event.target.value ? Number(event.target.value) - 1 : undefined)} />
    </label>}
    {type === 'tone' && <>
      <label>{t('fieldVi')}<input onChange={(event) => set('word', event.target.value.trim() || undefined)} /></label>
      {select('tone', t('fieldTone'), Object.entries(toneLabels).map(([value, name]) => [value, t(name)]))}
    </>}
    {type === 'trace' && select('glyph', t('unitsGlyph'), TRACE_GLYPHS.map((glyph) => [glyph, glyph in toneLabels ? t(toneLabels[glyph as keyof typeof toneLabels]) : glyph]))}
    {type === 'dialect' &&
      <label>{t('unitsRegion')}
        <select value={region} onChange={(event) => {
          set('region', event.target.value);
          setId(undefined);
          setPending(false);
        }}>
          <option value="central">{t('unitsCentral')}</option><option value="south">{t('unitsSouth')}</option>
        </select>
      </label>}
    {kind && <ReferenceInput key={type === 'dialect' ? region : kind} api={api} kinds={kind}
      label={t(type === 'pronoun' ? 'unitsPair' : type === 'dialect' ? 'unitsDialect' : kindLabels[kind]).toLocaleLowerCase(lang)}
      approvedOnly={type === 'pronoun' || type === 'dialect'} dialectRegion={type === 'dialect' ? region : undefined}
      value={id} onChange={setId} onPending={setPending} required />}
    <Button type="button" variant="secondary" disabled={!parsed.success || pending}
      onClick={() => { if (parsed.success) onAdd(parsed.data); }}>{t('unitsAddExercise')}</Button>
  </>;
}
