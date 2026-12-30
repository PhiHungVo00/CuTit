import { lazy, Suspense, useState } from 'react';
import { Button } from '@vietlearning/ui';
import type { StaffRoleValue } from '@vietlearning/contracts/api';
import type { AdminClient } from '@vietlearning/api-client/admin';
import { CourseOrderSchema, type AuthoringContentKind, type ExerciseRef, type Lesson, type Unit } from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import { OpsGlyph } from '../ops';
import { useUnsaved } from '../unsaved';
import type { ContentApi, ItemSummary } from './api';
import { ContentEmpty } from './ContentArtwork';
import { ExerciseForm, exerciseCaption, linkedContent } from './ExerciseForm';
import { ItemEditor } from './ItemEditor';
import { ReferenceInput } from './ReferenceInput';
import { exerciseLabels } from './labels';
import { unitLessonCopy, unitLessonError } from './unitLessonCopy';
import { useContentRequest } from './useContentRequest';
import { ExportPanel } from './import/ExportPanel';

const LessonPreview = lazy(() => import('./LessonPreview').then((module) => ({ default: module.LessonPreview })));

export function UnitLessonPage({ api, roles, initialUnitId, exportJson }: {
  api: ContentApi; roles: readonly StaffRoleValue[]; initialUnitId?: string; exportJson?: AdminClient['contentExport'];
}) {
  const { t, lang } = useI18n();
  const { confirmDiscard } = useUnsaved();
  const copy = unitLessonCopy[lang];
  const [unitId, setUnitId] = useState(initialUnitId);
  const selectUnit = (nextId: string) => {
    if (nextId === unitId) return;
    confirmDiscard(() => setUnitId(nextId), 'unit');
  };
  const course = useContentRequest(async () => {
    const detail = await api.detail('vi-a1');
    CourseOrderSchema.parse(detail.current.doc);
    return detail;
  }, [api]);
  const units = useContentRequest(async () => {
    const units = new Map<string, ItemSummary>();
    let offset = 0;
    let total: number;
    do {
      const page = await api.list({ kind: 'unit', limit: 100, offset });
      for (const item of page.items) units.set(item.id, item);
      offset += page.items.length;
      total = page.items.length ? page.total : offset;
    } while (offset < total);
    return units;
  }, [api]);
  const unit = useContentRequest(() => unitId ? api.detail(unitId) : undefined, [api, unitId]);

  return <div className="content-layout">
    <section className="ops-panel">
      <div className="ops-panel-title"><h2>{t('unitsOrder')}</h2></div>
      <p className="small muted content-section-hint">{t('unitsOrderHint')}</p>
      <RequestStatus request={course} />
      {course.data && <ItemEditor api={api} roles={roles} kind="course" detail={course.data} unsavedScope="course" saveLabel={t('unitsSave')} onSaved={() => undefined}>
        {(doc, set, editable) => {
          const ids = doc.unitIds as string[];
          const unlisted = Array.from(units.data?.values() ?? []).filter((item) => !item.deprecated && !ids.includes(item.id));
          return <>
            <ol className="content-order">
              {ids.map((id, index) => {
                const label = units.data?.get(id)?.label ?? id;
                return <li key={id} className="content-order-row">
                  <button type="button" className="item" aria-current={unitId === id} onClick={() => selectUnit(id)}>
                    <span className="content-position" aria-hidden="true">{index + 1}</span>
                    <span className="content-card-copy">
                      <span className="excerpt">{label}</span>
                      {label !== id && <span className="small muted">{id}</span>}
                    </span>
                  </button>
                  {editable && <MoveButtons label={label} index={index} length={ids.length}
                    move={(direction) => set('unitIds', moveAt(ids, index, direction))} />}
                </li>;
              })}
            </ol>
            {unlisted.length > 0 && <section className="content-group">
              <h3>{copy.unitUnlisted}</h3>
              <ul className="content-order">
                {unlisted.map(({ id, label }) => <li key={id} className="content-order-row">
                  <button type="button" className="item" aria-current={unitId === id} onClick={() => selectUnit(id)}>
                    <span className="excerpt">{label}</span>
                  </button>
                  {editable && <Button type="button" variant="secondary" aria-label={`${copy.unitAdd} · ${label}`}
                    onClick={() => set('unitIds', [...ids, id])}>{copy.unitAdd}</Button>}
                </li>)}
              </ul>
            </section>}
          </>;
        }}
      </ItemEditor>}
    </section>
    <section className="ops-panel content-detail">
      {!unitId && <ContentEmpty scene="lessons" title={t('unitsAwaitSelection')} hint={t('unitsEdit')} />}
      {unitId && <RequestStatus request={unit} />}
      {unitId && unit.data && exportJson && <ExportPanel key={unitId} unit={unitId} request={exportJson} />}
      {unit.data && <ItemEditor key={unitId} api={api} roles={roles} kind="unit" detail={unit.data} unsavedScope="unit"
        onSaved={units.retry} onRemoved={units.retry}>
        {(doc, set, editable, errors) => <UnitLessons api={api} unit={doc as Unit} set={set} editable={editable} errors={errors} />}
      </ItemEditor>}
    </section>
  </div>;
}

function RequestStatus({ request }: { request: { data?: unknown; error?: unknown; retry(): void } }) {
  const { t, lang } = useI18n();
  if (request.error) return <div role="alert" className="error">
    <p>{unitLessonError(t, lang, request.error)}</p>
    <Button type="button" variant="secondary" onClick={request.retry}>{t('retry')}</Button>
  </div>;
  if (!request.data) return <p role="status">{t('loading')}</p>;
  return null;
}

function moveAt<T>(values: readonly T[], index: number, direction: -1 | 1) {
  const next = [...values];
  [next[index], next[index + direction]] = [next[index + direction], next[index]];
  return next;
}

function MoveButtons({ label, index, length, move }: {
  label: string; index: number; length: number; move(direction: -1 | 1): void;
}) {
  const { t } = useI18n();
  return <div className="row gap content-move">
    <button type="button" className="copy-btn" aria-label={t('unitsMoveUp', { label })} disabled={index === 0} onClick={() => move(-1)}>↑</button>
    <button type="button" className="copy-btn" aria-label={t('unitsMoveDown', { label })} disabled={index === length - 1} onClick={() => move(1)}>↓</button>
  </div>;
}

function UnitLessons({ api, unit, set, editable, errors }: {
  api: ContentApi; unit: Unit; set(name: string, value: unknown): void; editable: boolean; errors: Record<string, string>;
}) {
  const { t, lang } = useI18n();
  const copy = unitLessonCopy[lang];
  const [selected, setSelected] = useState(unit.lessons[0]?.id);
  const [preview, setPreview] = useState(false);
  const lesson = unit.lessons.find((item) => item.id === selected);
  const lessonIndex = unit.lessons.findIndex((item) => item.id === selected);
  const updateLesson = (changes: Partial<Lesson>) => set('lessons', unit.lessons.map((item) => item === lesson ? { ...item, ...changes } : item));
  // Nhãn tiếng Việt của mục được bài tập trỏ tới: tải danh sách theo loại, tránh một lượt `detail` mỗi mục (giới hạn 120 lượt/phút).
  const kinds = Array.from(new Set([...unit.lessons.flatMap((item) => item.exercises), ...unit.testOut]
    .flatMap((ref) => linkedContent(ref)?.kind ?? []))).sort().join(',');
  const labels = useContentRequest(async () => {
    const found = new Map<string, string>();
    for (const kind of kinds ? kinds.split(',') as AuthoringContentKind[] : []) {
      let offset = 0;
      let total: number;
      do {
        const page = await api.list({ kind, limit: 500, offset });
        for (const item of page.items) found.set(item.id, item.label);
        offset += page.items.length;
        total = page.items.length ? page.total : offset;
      } while (offset < total);
    }
    return found;
  }, [api, kinds]);
  return <>
    <section className="content-group">
      <div className="row gap content-actions">
        {unit.inactive && <span className="badge">{copy.inactive}</span>}
        {editable && <Button type="button" variant="secondary" onClick={() => set('inactive', unit.inactive ? undefined : true)}>
          {unit.inactive ? copy.unitActive : copy.unitInactive}
        </Button>}
      </div>
      <div className="row between">
        <h3>{t('unitsLessons')}</h3>
        {editable && <Button type="button" variant="secondary" onClick={() => {
          const id = `${unit.id}-${crypto.randomUUID()}`;
          set('lessons', [...unit.lessons, { id, title: '', titleEn: '', exercises: [] }]);
          setSelected(id);
        }}>{t('unitsNewLesson')}</Button>}
      </div>
      {!unit.lessons.length && <p className="content-inline-empty muted">{t('unitsNoLessons')}</p>}
      <ol className="content-order">
        {unit.lessons.map((item, index) => <li key={item.id} className="content-order-row">
          <button type="button" className="item" aria-current={selected === item.id} onClick={() => setSelected(item.id)}>
            <span className="content-position" aria-hidden="true">{index + 1}</span>
            <span className="content-card-copy">
              <span className="excerpt">{item.title || t('unitsNewTitle')}</span>
              <span className="small muted">{t('unitsExerciseCount', { n: item.exercises.length })}</span>
              {item.inactive && <span className="small muted">{copy.inactive}</span>}
            </span>
          </button>
          {editable && <MoveButtons label={item.title || t('unitsNewTitle')} index={index} length={unit.lessons.length}
            move={(direction) => set('lessons', moveAt(unit.lessons, index, direction))} />}
        </li>)}
      </ol>
      {lesson && <section key={lesson.id} className="content-lesson">
        <div className="row between content-lesson-head"><div className="content-lesson-label">
          <span className="ops-event-mark" aria-hidden="true"><OpsGlyph name="book" /></span>
          <h3>{lesson.title || t('unitsNewTitle')}</h3>
        </div>
          <Button type="button" variant="secondary" disabled={!lesson.exercises.length} onClick={() => setPreview(true)}>{t('previewOpen')}</Button>
        </div>
        {editable && <div className="content-fields">
          {(['title', 'titleEn'] as const).map((name) => {
            const error = errors[`lessons.${lessonIndex}.${name}`];
            return <label key={name}>{t(name === 'title' ? 'fieldTitle' : 'fieldTitleEn')}
              <input value={lesson[name]} aria-invalid={Boolean(error)} onChange={(event) => updateLesson({ [name]: event.target.value })} />
              {error && <span className="content-field-error">{error}</span>}
            </label>;
          })}
          <ReferenceInput api={api} kinds="roleplay_scenario" label={copy.roleplay} value={lesson.roleplay}
            onChange={(roleplay) => updateLesson({ roleplay })} approvedOnly hint={copy.roleplayHint}
            error={errors[`lessons.${lessonIndex}.roleplay`]} />
          <Button type="button" variant="secondary" onClick={() => updateLesson({ inactive: lesson.inactive ? undefined : true })}>
            {lesson.inactive ? copy.lessonActive : copy.lessonInactive}
          </Button>
        </div>}
        {!editable && lesson.roleplay && <p className="small">{copy.roleplay} · {lesson.roleplay}</p>}
        <ExerciseOrder api={api} labels={labels.data} refs={lesson.exercises} editable={editable} onChange={(exercises) => updateLesson({ exercises })} />
      </section>}
    </section>
    <details className="content-group content-test-out">
      <summary>{t('unitsTestOut')}</summary>
      <ExerciseOrder api={api} labels={labels.data} refs={unit.testOut} editable={editable} onChange={(refs) => set('testOut', refs)} />
    </details>
    {preview && lesson && <Suspense fallback={<p role="status">{t('loading')}</p>}>
      <LessonPreview api={api} lesson={lesson} unit={unit} onClose={() => setPreview(false)} />
    </Suspense>}
  </>;
}

function ExerciseOrder({ api, labels, refs, editable, onChange }: {
  api: ContentApi; labels?: Map<string, string>; refs: ExerciseRef[]; editable: boolean; onChange(refs: ExerciseRef[]): void;
}) {
  const { t } = useI18n();
  return <div className="content-exercises">
    <h3>{t('unitsExercises')}</h3>
    {!refs.length && <p className="small muted">{t('unitsNoExercises')}</p>}
    <ol className="content-order">
      {refs.map((ref, index) => {
        const name = t(exerciseLabels[ref.type]);
        const label = `${index + 1}. ${name}`;
        const link = linkedContent(ref);
        const text = link ? labels?.get(link.id) : undefined;
        const caption = exerciseCaption(ref);
        return <li className="content-order-row" key={index}>
          <div className="content-order-text"><strong>{label}</strong>
            {link && text && text !== link.id
              ? <span className="content-exercise-caption"><span>{text}</span> <span className="small muted">{link.id}</span></span>
              : <span className="small muted">{caption}</span>}
          </div>
          {editable && <div className="row gap">
            <MoveButtons label={label} index={index} length={refs.length} move={(direction) => onChange(moveAt(refs, index, direction))} />
            <button type="button" className="copy-btn" aria-label={t('unitsRemove', { label })} onClick={() => onChange(refs.filter((_, i) => i !== index))}>×</button>
          </div>}
        </li>;
      })}
    </ol>
    {editable && <ExerciseForm api={api} onAdd={(ref) => onChange([...refs, ref])} />}
  </div>;
}
