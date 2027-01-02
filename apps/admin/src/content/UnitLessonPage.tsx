import { lazy, Suspense, useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { StaffRoleValue } from '@vietlearning/contracts/api';
import { CourseOrderSchema, type AuthoringContentKind, type ExerciseRef, type Lesson, type Unit } from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import { CaseDialog, OpsGlyph } from '../ops';
import { useUnsaved } from '../unsaved';
import type { ContentApi, ItemSummary } from './api';
import { ContentEmpty } from './ContentArtwork';
import { ExerciseForm, exerciseCaption, linkedContent } from './ExerciseForm';
import { ItemEditor, type ItemEditorContext } from './ItemEditor';
import { ReferenceInput } from './ReferenceInput';
import { canReviewContent } from './permissions';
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
        {(doc, set, editable, errors, context) => <UnitLessons api={api} roles={roles} unit={doc as Unit} set={set} editable={editable} errors={errors} editor={context} />}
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

function deleteLessonErrorText(t: ReturnType<typeof useI18n>['t'], lang: 'vi' | 'en', error: unknown): string {
  const copy = unitLessonCopy[lang];
  if (error instanceof AdminRequestError) {
    if (error.code === 'bad_state') return copy.lessonDeletePublished;
    if (error.code === 'not_found') return copy.lessonDeleteNotFound;
  }
  return unitLessonError(t, lang, error);
}

function UnitLessons({ api, roles, unit, set, editable, errors, editor }: {
  api: ContentApi; roles: readonly StaffRoleValue[]; unit: Unit; set(name: string, value: unknown): void; editable: boolean; errors: Record<string, string>; editor: ItemEditorContext;
}) {
  const { t, lang } = useI18n();
  const copy = unitLessonCopy[lang];
  const deleteTitleId = useId();
  const [selected, setSelected] = useState(unit.lessons[0]?.id);
  const [preview, setPreview] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [lessonError, setLessonError] = useState<{ lessonId: string; error: unknown }>();
  const [lessonNotice, setLessonNotice] = useState<string>();
  const lesson = unit.lessons.find((item) => item.id === selected);
  const lessonIndex = unit.lessons.findIndex((item) => item.id === selected);
  const savedLessonIds = new Set(((editor.current?.doc as Unit | undefined)?.lessons ?? []).map((item) => item.id));
  const lessonSaved = Boolean(lesson && savedLessonIds.has(lesson.id));
  const deletableLessonIds = editor.deletion ? new Set(editor.deletion.lessons) : undefined;
  const mayReview = canReviewContent(roles);
  const mayDeleteSaved = Boolean(
    lessonSaved && mayReview && editor.current && editor.current.status !== 'superseded' && api.deleteLesson &&
      (!deletableLessonIds || deletableLessonIds.has(lesson!.id)),
  );
  const canDeleteUnit = Boolean(
    unit.inactive && mayReview && editor.current && editor.current.status !== 'superseded' && !editor.isDeprecated &&
      editor.deletion?.item === true,
  );
  const updateLesson = (changes: Partial<Lesson>) => set('lessons', unit.lessons.map((item) => item === lesson ? { ...item, ...changes } : item));
  const nextSelectionAfterRemoving = (removedId: string) => {
    const index = unit.lessons.findIndex((item) => item.id === removedId);
    const remaining = unit.lessons.filter((item) => item.id !== removedId);
    return remaining[Math.min(index, remaining.length - 1)]?.id;
  };
  const discardNewLesson = (lessonId: string) => {
    setLessonError(undefined);
    set('lessons', unit.lessons.filter((item) => item.id !== lessonId));
    setSelected(nextSelectionAfterRemoving(lessonId));
    setLessonNotice(copy.lessonDiscardedNew);
  };
  async function deleteSavedLesson() {
    if (!confirmDeleteId || !editor.current || !api.deleteLesson || deleting) return;
    const lessonId = confirmDeleteId;
    setConfirmDeleteId(undefined);
    setDeleting(true);
    setLessonError(undefined);
    setLessonNotice(undefined);
    try {
      await api.deleteLesson(unit.id, lessonId, editor.current.hash);
    } catch (caught) {
      setLessonError({ lessonId, error: caught });
      setDeleting(false);
      return;
    }
    const nextSelected = nextSelectionAfterRemoving(lessonId);
    try {
      const fresh = await api.detail(unit.id);
      editor.applyServerChange(fresh, (previous) => {
        const currentLessons = Array.isArray(previous.lessons) ? previous.lessons as Lesson[] : [];
        return { ...previous, lessons: currentLessons.filter((item) => item.id !== lessonId) };
      });
      setSelected(nextSelected);
      setLessonNotice(copy.lessonDeleted);
    } catch {
      set('lessons', unit.lessons.filter((item) => item.id !== lessonId));
      setSelected(nextSelected);
      setLessonNotice(copy.lessonDeletedReloadFailed);
    } finally {
      setDeleting(false);
    }
  }
  const confirmingLesson = unit.lessons.find((item) => item.id === confirmDeleteId);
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
        {canDeleteUnit && <Button type="button" variant="secondary" disabled={deleting} onClick={editor.openRemoveDialog}>
          {copy.unitDelete}
        </Button>}
      </div>
      {unit.inactive && mayReview && !editor.isDeprecated && editor.deletion?.item === false && (
        <p className="small muted">{copy.unitDeletePublishedHint}</p>
      )}
      <div className="row between">
        <h3>{t('unitsLessons')}</h3>
        {editable && <Button type="button" variant="secondary" onClick={() => {
          const id = `${unit.id}-${crypto.randomUUID()}`;
          set('lessons', [...unit.lessons, { id, title: '', titleEn: '', exercises: [] }]);
          setSelected(id);
          setLessonError(undefined);
          setLessonNotice(undefined);
        }}>{t('unitsNewLesson')}</Button>}
      </div>
      {lessonNotice && <p role="status" className="ok">{lessonNotice}</p>}
      {!unit.lessons.length && <p className="content-inline-empty muted">{t('unitsNoLessons')}</p>}
      <ol className="content-order">
        {unit.lessons.map((item, index) => <li key={item.id} className="content-order-row">
          <button type="button" className="item" aria-current={selected === item.id} onClick={() => {
            setSelected(item.id);
            setLessonError(undefined);
            setLessonNotice(undefined);
          }}>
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
          <div className="row gap">
            <Button type="button" variant="secondary" onClick={() => updateLesson({ inactive: lesson.inactive ? undefined : true })}>
              {lesson.inactive ? copy.lessonActive : copy.lessonInactive}
            </Button>
            {!lessonSaved && <Button type="button" variant="secondary" onClick={() => discardNewLesson(lesson.id)}>
              {copy.lessonDiscardNew}
            </Button>}
            {mayDeleteSaved && <Button type="button" variant="secondary" disabled={deleting} onClick={() => {
              setLessonError(undefined);
              setLessonNotice(undefined);
              setConfirmDeleteId(lesson.id);
            }}>{copy.lessonDelete}</Button>}
          </div>
        </div>}
        {!editable && mayDeleteSaved && <div className="row gap content-actions">
          <Button type="button" variant="secondary" disabled={deleting} onClick={() => {
            setLessonError(undefined);
            setLessonNotice(undefined);
            setConfirmDeleteId(lesson.id);
          }}>{copy.lessonDelete}</Button>
        </div>}
        {lessonError?.lessonId === lesson.id && <div role="alert" className="error">
          <p>{deleteLessonErrorText(t, lang, lessonError.error)}</p>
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
    <CaseDialog open={Boolean(confirmingLesson)} onClose={() => !deleting && setConfirmDeleteId(undefined)} labelledBy={deleteTitleId} className="release-confirm">
      <h2 id={deleteTitleId}>{copy.lessonDeleteTitle(confirmingLesson?.title || t('unitsNewTitle'))}</h2>
      <p>{copy.lessonDeleteHint}</p>
      <div className="row gap content-actions">
        <Button type="button" variant="secondary" disabled={deleting} onClick={() => setConfirmDeleteId(undefined)}>{t('releaseCancel')}</Button>
        <Button type="button" variant="danger" disabled={deleting} onClick={() => void deleteSavedLesson()}>{copy.lessonDeleteConfirm}</Button>
      </div>
    </CaseDialog>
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
