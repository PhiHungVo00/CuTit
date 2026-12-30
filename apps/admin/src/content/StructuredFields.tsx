import { Button } from '@vietlearning/ui';
import {
  PITCH_CONTOUR_MAX_POINTS,
  PITCH_CONTOUR_MAX_SEMITONE,
  PITCH_CONTOUR_MIN_POINTS,
  PITCH_CONTOUR_MIN_SEMITONE,
} from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import { formalityLabels, honorificRelationLabels, listenerGenderLabels, speakerGenderLabels, toneLabels } from './labels';
import type { Doc, FieldOption } from './ItemFields';
import { ValueField } from './ItemFields';

type Errors = Record<string, string>;
type SetDoc = (name: string, value: unknown) => void;

type StoryLine = { speaker: string; text: string; en: string };
type StoryQuestion = { q: string; qEn: string; answer: string; distractors: string[] };
type DialogueOption = { text: string; textEn: string; next: string; a6?: { speaker: string; listener: string } };
type DialogueNode = {
  id: string;
  cutit: string;
  cutitEn: string;
  context?: Record<string, unknown>;
  a6?: { speaker: string; listener: string };
  options: DialogueOption[];
};

const RELATION_OPTIONS = Object.entries(honorificRelationLabels) as readonly FieldOption[];
const SPEAKER_GENDER_OPTIONS = Object.entries(speakerGenderLabels) as readonly FieldOption[];
const LISTENER_GENDER_OPTIONS = Object.entries(listenerGenderLabels) as readonly FieldOption[];
const FORMALITY_OPTIONS = Object.entries(formalityLabels) as readonly FieldOption[];

const asObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

const asString = (value: unknown) => (typeof value === 'string' ? value : '');
const asNumberText = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? String(value) : '';

function moveItem<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const next = [...list];
  [next[index], next[index + direction]] = [next[index + direction], next[index]];
  return next;
}

function RowActions({ label, index, count, minCount = 0, onMove, onRemove }: {
  label: string;
  index: number;
  count: number;
  minCount?: number;
  onMove(direction: -1 | 1): void;
  onRemove(): void;
}) {
  const { t } = useI18n();
  return (
    <div className="content-task-head">
      <span className="content-position" aria-hidden="true">{index + 1}</span>
      <div className="row gap content-move">
        <button type="button" className="copy-btn" aria-label={t('unitsMoveUp', { label })} disabled={index === 0} onClick={() => onMove(-1)}>↑</button>
        <button type="button" className="copy-btn" aria-label={t('unitsMoveDown', { label })} disabled={index === count - 1} onClick={() => onMove(1)}>↓</button>
        <button type="button" className="copy-btn" aria-label={t('unitsRemove', { label })} disabled={count <= minCount} onClick={onRemove}>×</button>
      </div>
    </div>
  );
}

function ContextFields({ value, prefix, errors, onChange }: {
  value: Record<string, unknown>;
  prefix: string;
  errors: Errors;
  onChange(next: Record<string, unknown>): void;
}) {
  const { t } = useI18n();
  const patch = (key: string, nextValue: unknown) => {
    const next = { ...value };
    if (nextValue === undefined) delete next[key];
    else next[key] = nextValue;
    onChange(next);
  };
  return (
    <div className="content-fields">
      <ValueField label={t('fieldSpeakerAge')} value={asNumberText(value.speakerAge)}
        error={errors[`${prefix}.speakerAge`]} number min={0} max={150} step={1}
        onChange={(raw) => patch('speakerAge', raw.trim() === '' ? undefined : Number(raw))} />
      <ValueField label={t('fieldListenerAge')} value={asNumberText(value.listenerAge)}
        error={errors[`${prefix}.listenerAge`]} number min={0} max={150} step={1}
        onChange={(raw) => patch('listenerAge', raw.trim() === '' ? undefined : Number(raw))} />
      <ValueField label={t('fieldRelation')} value={asString(value.relation)}
        error={errors[`${prefix}.relation`]} options={RELATION_OPTIONS}
        onChange={(raw) => patch('relation', raw || undefined)} />
      <ValueField label={t('fieldFormality')} value={asString(value.formality)}
        error={errors[`${prefix}.formality`]} options={FORMALITY_OPTIONS}
        onChange={(raw) => patch('formality', raw || undefined)} />
      <ValueField label={t('fieldSpeakerGender')} value={asString(value.speakerGender)}
        error={errors[`${prefix}.speakerGender`]} options={SPEAKER_GENDER_OPTIONS}
        onChange={(raw) => patch('speakerGender', raw || undefined)} />
      <ValueField label={t('fieldListenerGender')} value={asString(value.listenerGender)}
        error={errors[`${prefix}.listenerGender`]} options={LISTENER_GENDER_OPTIONS}
        onChange={(raw) => patch('listenerGender', raw || undefined)} />
    </div>
  );
}

function PronounsInputs({ value, prefix, scopeLabel, errors, onChange }: {
  value: { speaker?: unknown; listener?: unknown };
  prefix: string;
  scopeLabel?: string;
  errors: Errors;
  onChange(next: { speaker: string; listener: string }): void;
}) {
  const { t } = useI18n();
  const speaker = asString(value.speaker);
  const listener = asString(value.listener);
  const tag = scopeLabel ? `${scopeLabel} · ` : '';
  return (
    <div className="content-fields">
      <ValueField label={`${tag}${t('fieldSpeaker')}`} value={speaker}
        error={errors[`${prefix}.speaker`]} onChange={(raw) => onChange({ speaker: raw, listener })} />
      <ValueField label={`${tag}${t('fieldListener')}`} value={listener}
        error={errors[`${prefix}.listener`]} onChange={(raw) => onChange({ speaker, listener: raw })} />
    </div>
  );
}

export function SituationFields({ doc, set, errors }: { doc: Doc; set: SetDoc; errors: Errors }) {
  const { t } = useI18n();
  const context = asObject(doc.context);
  const a6 = asObject(doc.a6);
  const patchA6 = (key: string, nextValue: string) => set('a6', { ...a6, [key]: nextValue });
  return (
    <>
      <fieldset className="content-group">
        <legend>{t('fieldContextSection')}</legend>
        <ContextFields value={context} prefix="context" errors={errors} onChange={(next) => set('context', next)} />
      </fieldset>
      <fieldset className="content-group">
        <legend>{t('fieldA6Section')}</legend>
        <div className="content-fields">
          <ValueField label={t('fieldSpeaker')} value={asString(a6.speaker)}
            error={errors['a6.speaker']} onChange={(v) => patchA6('speaker', v)} />
          <ValueField label={t('fieldListener')} value={asString(a6.listener)}
            error={errors['a6.listener']} onChange={(v) => patchA6('listener', v)} />
          <ValueField label={t('fieldPairId')} hint={t('fieldPairIdHint')} value={asString(a6.pairId)}
            error={errors['a6.pairId']} wide onChange={(v) => patchA6('pairId', v)} />
          <ValueField label={t('fieldExplanationVi')} value={asString(a6.explanation)}
            error={errors['a6.explanation']} multiline rows={4} onChange={(v) => patchA6('explanation', v)} />
          <ValueField label={t('fieldExplanationEn')} value={asString(a6.explanationEn)}
            error={errors['a6.explanationEn']} multiline rows={4} onChange={(v) => patchA6('explanationEn', v)} />
        </div>
      </fieldset>
    </>
  );
}

export function StoryFields({ doc, set, errors }: { doc: Doc; set: SetDoc; errors: Errors }) {
  const { t } = useI18n();
  const lines: StoryLine[] = Array.isArray(doc.lines)
    ? doc.lines.map((item) => {
        const row = asObject(item);
        return { speaker: asString(row.speaker), text: asString(row.text), en: asString(row.en) };
      })
    : [];
  const questions: StoryQuestion[] = Array.isArray(doc.questions)
    ? doc.questions.map((item) => {
        const row = asObject(item);
        return {
          q: asString(row.q),
          qEn: asString(row.qEn),
          answer: asString(row.answer),
          distractors: Array.isArray(row.distractors) ? row.distractors.map(asString) : [],
        };
      })
    : [];

  const updateLine = (index: number, patch: Partial<StoryLine>) =>
    set('lines', lines.map((line, i) => (i === index ? { ...line, ...patch } : line)));
  const updateQuestion = (index: number, patch: Partial<StoryQuestion>) =>
    set('questions', questions.map((question, i) => (i === index ? { ...question, ...patch } : question)));

  return (
    <>
      <fieldset className="content-group">
        <legend>{t('fieldStoryLines')}</legend>
        <p className="small muted content-section-hint">{t('fieldStoryLinesHint')}</p>
        {errors.lines && <p className="content-field-error" role="alert">{errors.lines}</p>}
        <ol className="content-order">
          {lines.map((line, index) => {
            const label = t('fieldLineLabel', { n: index + 1 });
            return (
              <li className="content-task-row" key={index}>
                <RowActions label={label} index={index} count={lines.length} minCount={1}
                  onMove={(dir) => set('lines', moveItem(lines, index, dir))}
                  onRemove={() => set('lines', lines.filter((_, i) => i !== index))} />
                <div className="content-fields">
                  <ValueField label={`${index + 1}. ${t('fieldLineSpeaker')}`} value={line.speaker}
                    error={errors[`lines.${index}.speaker`]} wide
                    onChange={(v) => updateLine(index, { speaker: v })} />
                  <ValueField label={`${index + 1}. ${t('fieldVi')}`} value={line.text}
                    error={errors[`lines.${index}.text`]} multiline rows={2}
                    onChange={(v) => updateLine(index, { text: v })} />
                  <ValueField label={`${index + 1}. ${t('fieldEn')}`} value={line.en}
                    error={errors[`lines.${index}.en`]} multiline rows={2}
                    onChange={(v) => updateLine(index, { en: v })} />
                </div>
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="secondary"
          onClick={() => set('lines', [...lines, { speaker: '', text: '', en: '' }])}>
          {t('fieldAddLine')}
        </Button>
      </fieldset>

      <fieldset className="content-group">
        <legend>{t('fieldStoryQuestions')}</legend>
        <p className="small muted content-section-hint">{t('fieldStoryQuestionsHint')}</p>
        {errors.questions && <p className="content-field-error" role="alert">{errors.questions}</p>}
        <ol className="content-order">
          {questions.map((question, qIndex) => {
            const qLabel = t('fieldQuestionLabel', { n: qIndex + 1 });
            return (
              <li className="content-task-row" key={qIndex}>
                <RowActions label={qLabel} index={qIndex} count={questions.length}
                  onMove={(dir) => set('questions', moveItem(questions, qIndex, dir))}
                  onRemove={() => set('questions', questions.filter((_, i) => i !== qIndex))} />
                <div className="content-fields">
                  <ValueField label={`${qIndex + 1}. ${t('fieldQuestionVi')}`} value={question.q}
                    error={errors[`questions.${qIndex}.q`]}
                    onChange={(v) => updateQuestion(qIndex, { q: v })} />
                  <ValueField label={`${qIndex + 1}. ${t('fieldQuestionEn')}`} value={question.qEn}
                    error={errors[`questions.${qIndex}.qEn`]}
                    onChange={(v) => updateQuestion(qIndex, { qEn: v })} />
                  <ValueField label={`${qIndex + 1}. ${t('fieldAnswer')}`} value={question.answer}
                    error={errors[`questions.${qIndex}.answer`]} wide
                    onChange={(v) => updateQuestion(qIndex, { answer: v })} />
                </div>
                <div className="content-group">
                  <p className="small muted content-field-hint">{t('fieldDistractors')}</p>
                  {question.distractors.map((dist, dIndex) => {
                    const dLabel = t('fieldDistractorLabel', { q: qIndex + 1, n: dIndex + 1 });
                    return (
                      <div className="content-token" key={dIndex}>
                        <ValueField label={`${qIndex + 1}.${dIndex + 1}. ${t('fieldDistractor')}`} value={dist}
                          error={errors[`questions.${qIndex}.distractors.${dIndex}`]}
                          onChange={(v) => updateQuestion(qIndex, {
                            distractors: question.distractors.map((item, i) => (i === dIndex ? v : item)),
                          })} />
                        <div className="row gap content-move">
                          <button type="button" className="copy-btn" aria-label={t('unitsMoveUp', { label: dLabel })}
                            disabled={dIndex === 0}
                            onClick={() => updateQuestion(qIndex, { distractors: moveItem(question.distractors, dIndex, -1) })}>↑</button>
                          <button type="button" className="copy-btn" aria-label={t('unitsMoveDown', { label: dLabel })}
                            disabled={dIndex === question.distractors.length - 1}
                            onClick={() => updateQuestion(qIndex, { distractors: moveItem(question.distractors, dIndex, 1) })}>↓</button>
                          <button type="button" className="copy-btn" aria-label={t('unitsRemove', { label: dLabel })}
                            onClick={() => updateQuestion(qIndex, {
                              distractors: question.distractors.filter((_, i) => i !== dIndex),
                            })}>×</button>
                        </div>
                      </div>
                    );
                  })}
                  <Button type="button" variant="secondary"
                    onClick={() => updateQuestion(qIndex, { distractors: [...question.distractors, ''] })}>
                    {t('fieldAddDistractor')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="secondary"
          onClick={() => set('questions', [...questions, { q: '', qEn: '', answer: '', distractors: [''] }])}>
          {t('fieldAddQuestion')}
        </Button>
      </fieldset>
    </>
  );
}

function nextNodeId(nodes: readonly DialogueNode[]): string {
  const used = new Set(nodes.map((node) => node.id.trim()));
  let n = nodes.length + 1;
  while (used.has(`n${n}`)) n++;
  return `n${n}`;
}

export function DialogueFields({ doc, set, errors }: { doc: Doc; set: SetDoc; errors: Errors }) {
  const { t } = useI18n();
  const nodes: DialogueNode[] = Array.isArray(doc.nodes)
    ? doc.nodes.map((item) => {
        const row = asObject(item);
        const options: DialogueOption[] = Array.isArray(row.options)
          ? row.options.map((opt) => {
              const o = asObject(opt);
              const a6Raw = o.a6 && typeof o.a6 === 'object' && !Array.isArray(o.a6) ? asObject(o.a6) : undefined;
              return {
                text: asString(o.text),
                textEn: asString(o.textEn),
                next: asString(o.next),
                ...(a6Raw ? { a6: { speaker: asString(a6Raw.speaker), listener: asString(a6Raw.listener) } } : {}),
              };
            })
          : [];
        const ctxRaw = row.context && typeof row.context === 'object' && !Array.isArray(row.context)
          ? asObject(row.context)
          : undefined;
        const a6Raw = row.a6 && typeof row.a6 === 'object' && !Array.isArray(row.a6) ? asObject(row.a6) : undefined;
        return {
          id: asString(row.id),
          cutit: asString(row.cutit),
          cutitEn: asString(row.cutitEn),
          ...(ctxRaw ? { context: ctxRaw } : {}),
          ...(a6Raw ? { a6: { speaker: asString(a6Raw.speaker), listener: asString(a6Raw.listener) } } : {}),
          options,
        };
      })
    : [];

  const nodeIds = Array.from(new Set(nodes.map((n) => n.id.trim()).filter(Boolean)));
  const startValue = asString(doc.start);
  const startOptions: FieldOption[] = [
    ['', 'fieldPickStart'],
    ...nodeIds.map((id): FieldOption => [id]),
    ...(startValue && !nodeIds.includes(startValue) ? [[startValue] as FieldOption] : []),
  ];
  const nextOptionsFor = (current: string): FieldOption[] => [
    ['', 'fieldPickNext'],
    ...nodeIds.map((id): FieldOption => [id]),
    ['end-ok', 'fieldDialogueEndOk'],
    ['end-retry', 'fieldDialogueEndRetry'],
    ...(current && current !== 'end-ok' && current !== 'end-retry' && !nodeIds.includes(current) ? [[current] as FieldOption] : []),
  ];

  const updateNode = (index: number, patch: Partial<DialogueNode>) =>
    set('nodes', nodes.map((node, i) => (i === index ? { ...node, ...patch } : node)));
  const setNodeOptional = (index: number, key: 'context' | 'a6', value: unknown) =>
    set('nodes', nodes.map((node, i) => {
      if (i !== index) return node;
      const next = { ...node };
      if (value === undefined) delete next[key];
      else next[key] = value as never;
      return next;
    }));
  const updateOption = (nodeIndex: number, optIndex: number, nextOpt: DialogueOption) => {
    const node = nodes[nodeIndex];
    updateNode(nodeIndex, { options: node.options.map((opt, i) => (i === optIndex ? nextOpt : opt)) });
  };

  return (
    <>
      <div className="content-fields">
        <ValueField label={t('fieldDialogueStart')} value={startValue}
          error={errors.start} options={startOptions} wide
          onChange={(v) => set('start', v)} />
      </div>
      <fieldset className="content-group">
        <legend>{t('fieldDialogueNodes')}</legend>
        <p className="small muted content-section-hint">{t('fieldDialogueNodesHint')}</p>
        {errors.nodes && <p className="content-field-error" role="alert">{errors.nodes}</p>}
        <ol className="content-order">
          {nodes.map((node, nIndex) => {
            const nLabel = t('fieldNodeLabel', { n: nIndex + 1 });
            return (
              <li className="content-task-row" key={nIndex}>
                <RowActions label={nLabel} index={nIndex} count={nodes.length} minCount={1}
                  onMove={(dir) => set('nodes', moveItem(nodes, nIndex, dir))}
                  onRemove={() => set('nodes', nodes.filter((_, i) => i !== nIndex))} />
                <div className="content-fields">
                  <ValueField label={`${nIndex + 1}. ${t('fieldNodeId')}`} value={node.id}
                    error={errors[`nodes.${nIndex}.id`]} wide
                    onChange={(v) => updateNode(nIndex, { id: v })} />
                  <ValueField label={`${nIndex + 1}. ${t('fieldCutitVi')}`} value={node.cutit}
                    error={errors[`nodes.${nIndex}.cutit`]} multiline rows={2}
                    onChange={(v) => updateNode(nIndex, { cutit: v })} />
                  <ValueField label={`${nIndex + 1}. ${t('fieldCutitEn')}`} value={node.cutitEn}
                    error={errors[`nodes.${nIndex}.cutitEn`]} multiline rows={2}
                    onChange={(v) => updateNode(nIndex, { cutitEn: v })} />
                </div>
                <div className="row gap">
                  <label className="content-check">
                    <input type="checkbox" checked={Boolean(node.context)}
                      onChange={(e) => setNodeOptional(
                        nIndex,
                        'context',
                        e.target.checked ? { speakerAge: 20, listenerAge: 50, relation: 'social' } : undefined,
                      )} />
                    <span>{t('fieldIncludeContext')}</span>
                  </label>
                  <label className="content-check">
                    <input type="checkbox" checked={Boolean(node.a6)}
                      onChange={(e) => setNodeOptional(
                        nIndex,
                        'a6',
                        e.target.checked ? { speaker: '', listener: '' } : undefined,
                      )} />
                    <span>{t('fieldIncludePronouns')}</span>
                  </label>
                </div>
                {node.context && (
                  <ContextFields value={node.context} prefix={`nodes.${nIndex}.context`} errors={errors}
                    onChange={(next) => setNodeOptional(nIndex, 'context', next)} />
                )}
                {node.a6 && (
                  <PronounsInputs value={node.a6} prefix={`nodes.${nIndex}.a6`} scopeLabel={nLabel} errors={errors}
                    onChange={(next) => setNodeOptional(nIndex, 'a6', next)} />
                )}
                <div className="content-group">
                  <p className="small muted content-field-hint">{t('fieldDialogueOptions')}</p>
                  <ol className="content-order">
                    {node.options.map((opt, oIndex) => {
                      const oLabel = t('fieldOptionLabel', { node: nIndex + 1, n: oIndex + 1 });
                      return (
                        <li className="content-task-row" key={oIndex}>
                          <RowActions label={oLabel} index={oIndex} count={node.options.length}
                            onMove={(dir) => updateNode(nIndex, { options: moveItem(node.options, oIndex, dir) })}
                            onRemove={() => updateNode(nIndex, { options: node.options.filter((_, i) => i !== oIndex) })} />
                          <div className="content-fields">
                            <ValueField label={`${nIndex + 1}.${oIndex + 1}. ${t('fieldOptionVi')}`} value={opt.text}
                              error={errors[`nodes.${nIndex}.options.${oIndex}.text`]}
                              onChange={(v) => updateOption(nIndex, oIndex, { ...opt, text: v })} />
                            <ValueField label={`${nIndex + 1}.${oIndex + 1}. ${t('fieldOptionEn')}`} value={opt.textEn}
                              error={errors[`nodes.${nIndex}.options.${oIndex}.textEn`]}
                              onChange={(v) => updateOption(nIndex, oIndex, { ...opt, textEn: v })} />
                            <ValueField label={`${nIndex + 1}.${oIndex + 1}. ${t('fieldOptionNext')}`} value={opt.next}
                              error={errors[`nodes.${nIndex}.options.${oIndex}.next`]} options={nextOptionsFor(opt.next)} wide
                              onChange={(v) => updateOption(nIndex, oIndex, { ...opt, next: v })} />
                          </div>
                          <label className="content-check">
                            <input type="checkbox" checked={Boolean(opt.a6)}
                              onChange={(e) => {
                                const nextOpt = { ...opt };
                                if (e.target.checked) nextOpt.a6 = { speaker: '', listener: '' };
                                else delete nextOpt.a6;
                                updateOption(nIndex, oIndex, nextOpt);
                              }} />
                            <span>{t('fieldIncludePronouns')}</span>
                          </label>
                          {opt.a6 && (
                            <PronounsInputs value={opt.a6} prefix={`nodes.${nIndex}.options.${oIndex}.a6`}
                              scopeLabel={oLabel} errors={errors}
                              onChange={(next) => updateOption(nIndex, oIndex, { ...opt, a6: next })} />
                          )}
                        </li>
                      );
                    })}
                  </ol>
                  <Button type="button" variant="secondary"
                    onClick={() => updateNode(nIndex, { options: [...node.options, { text: '', textEn: '', next: 'end-ok' }] })}>
                    {t('fieldAddOption')}
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
        <Button type="button" variant="secondary"
          onClick={() => {
            const id = nextNodeId(nodes);
            set('nodes', [...nodes, { id, cutit: '', cutitEn: '', options: [] }]);
          }}>
          {t('fieldAddNode')}
        </Button>
      </fieldset>
    </>
  );
}

export function PlacementFields({ doc, set, errors }: { doc: Doc; set: SetDoc; errors: Errors }) {
  const { t } = useI18n();
  const options = Array.isArray(doc.options) ? doc.options.map(asString) : [];
  const remove = (index: number) => {
    set('options', options.filter((_, i) => i !== index));
    const answer = doc.answer as number | undefined;
    if (answer === index) set('answer', undefined);
    else if (answer !== undefined && answer > index) set('answer', answer - 1);
  };
  return <fieldset className="content-group">
    <legend>{t('fieldPlacementOptions')}</legend>
    {errors.options && <p className="content-field-error">{errors.options}</p>}
    {options.map((option, i) => <div className="content-token" key={i}>
      <ValueField label={t('fieldPlacementOption', { n: i + 1 })} value={option}
        error={errors[`options.${i}`]} onChange={(value) => set('options', options.map((old, j) => i === j ? value : old))} />
      <Button type="button" variant="secondary" disabled={options.length <= 2} onClick={() => remove(i)}>
        {t('unitsRemove', { label: i + 1 })}
      </Button>
    </div>)}
    <Button type="button" variant="secondary" disabled={options.length >= 10} onClick={() => set('options', [...options, ''])}>
      {t('fieldPlacementAddOption')}
    </Button>
    <ValueField label={t('fieldPlacementAnswer')} error={errors.answer}
      value={typeof doc.answer === 'number' ? String(doc.answer + 1) : ''}
      options={ [['', 'fieldPlacementChooseAnswer'], ...options.map((_, i) => [String(i + 1)] as const)] }
      onChange={(value) => set('answer', value ? Number(value) - 1 : undefined)} />
  </fieldset>;
}

export function ToneSetFields({ doc, set, errors }: { doc: Doc; set: SetDoc; errors: Errors }) {
  const { t } = useI18n();
  const forms = asObject(doc.forms);
  const update = (tone: string, language: 'vi' | 'en', value: string) => {
    const form = { vi: '', en: '', ...asObject(forms[tone]), [language]: value };
    const next = { ...forms };
    if (form.vi || form.en) next[tone] = form;
    else delete next[tone];
    set('forms', next);
  };
  return <fieldset className="content-group">
    <legend>{t('fieldToneForms')}</legend>
    <p className="small muted content-section-hint">{t('fieldToneAudioHint')}</p>
    {errors.forms && <p className="content-field-error">{errors.forms}</p>}
    {Object.entries(toneLabels).map(([tone, label]) => <div className="content-fields" key={tone}>
      {(['vi', 'en'] as const).map((lang) => <ValueField key={lang}
        label={`${t(label)} · ${t(lang === 'vi' ? 'fieldVi' : 'fieldEn')}`}
        value={asString(asObject(forms[tone])[lang])} error={errors[`forms.${tone}.${lang}`]}
        onChange={(value) => update(tone, lang, value)} />)}
    </div>)}
  </fieldset>;
}

export function PitchReferenceFields({ doc, set, errors }: { doc: Doc; set: SetDoc; errors: Errors }) {
  const { t } = useI18n();
  const points = Array.isArray(doc.contour) ? doc.contour : [];
  const updatePoint = (index: number, raw: string) => {
    const next = [...points];
    next[index] = raw.trim() === '' ? NaN : Number(raw);
    set('contour', next);
  };
  const validNums = points.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const svgW = 280;
  const svgH = 84;
  const polyline = validNums.length >= 2 && validNums.length === points.length
    ? validNums.map((v, i) => {
        const x = (i / Math.max(1, validNums.length - 1)) * (svgW - 16) + 8;
        const clamped = Math.max(PITCH_CONTOUR_MIN_SEMITONE, Math.min(PITCH_CONTOUR_MAX_SEMITONE, v));
        const y = svgH - 8 - ((clamped - PITCH_CONTOUR_MIN_SEMITONE) / (PITCH_CONTOUR_MAX_SEMITONE - PITCH_CONTOUR_MIN_SEMITONE)) * (svgH - 16);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ')
    : null;
  return <fieldset className="content-group">
    <legend>{t('fieldPitchContour')}</legend>
    <p className="small muted content-section-hint">
      {t('fieldPitchContourHint', {
        min: PITCH_CONTOUR_MIN_POINTS,
        max: PITCH_CONTOUR_MAX_POINTS,
        lo: PITCH_CONTOUR_MIN_SEMITONE,
        hi: PITCH_CONTOUR_MAX_SEMITONE,
      })}
    </p>
    {polyline && (
      <svg width={svgW} height={svgH} viewBox={`0 0 ${svgW} ${svgH}`} role="img" aria-label={t('fieldPitchContour')}>
        <line x1={8} y1={svgH / 2} x2={svgW - 8} y2={svgH / 2} stroke="currentColor" strokeOpacity={0.25} strokeDasharray="4 4" />
        <polyline fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" points={polyline} />
      </svg>
    )}
    {errors.contour && <p className="content-field-error" role="alert">{errors.contour}</p>}
    <div className="content-fields">
      {points.map((pt, i) => (
        <div className="content-token" key={i}>
          <ValueField
            label={t('fieldPitchContourPoint', { n: i + 1 })}
            value={typeof pt === 'number' && Number.isFinite(pt) ? String(pt) : ''}
            error={errors[`contour.${i}`]}
            number
            min={PITCH_CONTOUR_MIN_SEMITONE}
            max={PITCH_CONTOUR_MAX_SEMITONE}
            step={0.1}
            onChange={(raw) => updatePoint(i, raw)}
          />
          <Button type="button" variant="secondary" disabled={points.length <= PITCH_CONTOUR_MIN_POINTS}
            onClick={() => set('contour', points.filter((_, idx) => idx !== i))}>
            {t('unitsRemove', { label: i + 1 })}
          </Button>
        </div>
      ))}
    </div>
    <Button type="button" variant="secondary" disabled={points.length >= PITCH_CONTOUR_MAX_POINTS}
      onClick={() => set('contour', [...points, 0])}>
      {t('fieldPitchAddPoint')}
    </Button>
  </fieldset>;
}
