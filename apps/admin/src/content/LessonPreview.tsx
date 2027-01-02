import { useEffect, useId, useState } from 'react';
import { Button } from '@vietlearning/ui';
import '@vietlearning/ui/cu-base.css';
import '@vietlearning/ui/cu-learn.css';
import { AdminRequestError } from '@vietlearning/api-client/admin';
import { BUNDLED, DIALECT_DICTIONARY, getContentSource, HONORIFIC_PAIRS_20, setContentSource, type ContentBundle } from '@vietlearning/content';
import { buildItem, ExerciseView, registerPreviewAudio, registerPreviewMedia, stopPlayback, type ExerciseItem } from '@vietlearning/exercises';
import { learnerStore } from '@vietlearning/state';
import { ContentBundleSchema, isTraceLetter, schemaFor, type AuthoringContentKind, type Lesson, type Unit } from '@vietlearning/contracts/course';
import { useI18n } from '../i18n';
import { CaseDialog } from '../ops';
import type { ContentApi } from './api';
import { unitLessonError } from './unitLessonCopy';
import { ContentArtwork } from './ContentArtwork';
import { linkedContent } from './ExerciseForm';
import { useContentRequest } from './useContentRequest';

const fields = {
  word: 'words', sentence: 'sentences', letter: 'letters', rime: 'rimes', syllable: 'syllables',
  media: 'media', situation: 'situations', story: 'stories', dialogue: 'dialogues',
  honorific_pair: 'honorificPairs', dialect_entry: 'dialectEntries',
} as const satisfies Partial<Record<AuthoringContentKind, keyof ContentBundle>>;
type LinkedKind = keyof typeof fields;

type LoadedEntry = { kind: LinkedKind; id: string; doc: { id: string; image?: string; onset?: string | null; rime?: string } };

function hasBundled(kind: LinkedKind, id: string): boolean {
  if (kind === 'honorific_pair') return HONORIFIC_PAIRS_20.some((item) => item.id === id);
  if (kind === 'dialect_entry') return DIALECT_DICTIONARY.some((item) => item.id === id);
  return (BUNDLED[fields[kind]] ?? []).some((item) => item.id === id);
}

async function assemblePreview(api: ContentApi, unit: Unit, lesson: Lesson): Promise<{ bundle: ContentBundle; media: Map<string, Blob> }> {
  const docs = new Map<string, Promise<LoadedEntry | null>>();
  function load(kind: LinkedKind, id: string) {
    let request = docs.get(id);
    if (!request) {
      request = api.detail(id).then(({ current, approved }) => {
        const approvedOnly = kind === 'honorific_pair' || kind === 'dialect_entry';
        const entry = approvedOnly || current.status === 'superseded' ? approved : current;
        if (!entry) {
          if (hasBundled(kind, id)) return null;
          throw new Error('Mục xem trước không đúng loại');
        }
        if (entry.kind !== kind) throw new Error('Mục xem trước không đúng loại');
        return { kind, id, doc: schemaFor(kind).parse(entry.doc) as LoadedEntry['doc'] };
      }, (error: unknown) => {
        if (error instanceof AdminRequestError && error.status === 404 && hasBundled(kind, id)) return null;
        throw error;
      });
      docs.set(id, request);
    }
    return request;
  }

  const links = lesson.exercises.flatMap((ref) => {
    if (ref.type === 'trace' && isTraceLetter(ref.glyph)) return [{ kind: 'letter' as const, id: ref.glyph }];
    const link = linkedContent(ref);
    return link && link.kind in fields ? [link] : [];
  });
  const targets = (await Promise.all(links.map(({ kind, id }) => load(kind as LinkedKind, id))))
    .filter((entry): entry is LoadedEntry => entry !== null);
  const dependencies = targets.flatMap(({ kind, doc }) => {
    const requests: ReturnType<typeof load>[] = [];
    if (doc.image) requests.push(load('media', doc.image));
    if (kind === 'syllable' && doc.onset) requests.push(load('letter', doc.onset));
    if (kind === 'syllable' && doc.rime) requests.push(load(doc.rime.startsWith('l') ? 'letter' : 'rime', doc.rime));
    return requests;
  });
  const entries = [...targets, ...(await Promise.all(dependencies)).filter((entry): entry is LoadedEntry => entry !== null)];

  // Kho đi kèm cung cấp phương án nhiễu. Mục tham chiếu trong bài được lấy từ bản đang soạn ở Gateway.
  const overlays: Partial<Record<(typeof fields)[LinkedKind], Map<string, unknown>>> = {};
  for (const { kind, id, doc } of entries) {
    const field = fields[kind];
    const items = overlays[field] ??= new Map((BUNDLED[field] ?? []).map((item) => [item.id, item]));
    items.set(id, doc);
  }
  const bundle = ContentBundleSchema.parse({
    ...BUNDLED,
    ...Object.fromEntries(Object.entries(overlays).map(([field, items]) => [field, [...items.values()]])),
    course: { ...BUNDLED.course, units: [unit, ...BUNDLED.course.units.filter((item) => item.id !== unit.id)] },
  });
  const mediaEntries = await Promise.all(bundle.media.flatMap((item) =>
    overlays.media?.has(item.id) && item.file
      ? [api.previewMedia(item.file).then((blob) => [item.id, blob] as const, () => null)]
      : []));
  const media = new Map(mediaEntries.filter((entry): entry is readonly [string, Blob] => entry !== null));
  return { bundle, media };
}

export function LessonPreview({ api, lesson, unit, onClose }: {
  api: ContentApi; lesson: Lesson; unit: Unit; onClose(): void;
}) {
  const { t, lang } = useI18n();
  const titleId = useId();
  const [index, setIndex] = useState(0);
  const [items, setItems] = useState<Array<ExerciseItem | null>>();
  const [done, setDone] = useState(false);
  const [dialect, setDialect] = useState(() => learnerStore.getState().preferences.dialect);
  const request = useContentRequest(() => assemblePreview(api, unit, lesson), [api, unit, lesson]);
  const data = request.data;

  useEffect(() => {
    if (!data) return;
    const previous = getContentSource();
    const { uiLanguage, dialect: previousDialect } = learnerStore.getState().preferences;
    setContentSource(data.bundle);
    learnerStore.getState().setPreferences({ uiLanguage: lang, dialect });
    const urls = new Map<string, string>();
    for (const [id, blob] of data.media) urls.set(id, URL.createObjectURL(blob));
    const clearMedia = registerPreviewMedia(titleId, urls);
    setItems(lesson.exercises.map((ref, index) => {
      try { return buildItem(ref, index + 1, undefined, lesson.id); }
      catch { return null; }
    }));
    return () => {
      stopPlayback();
      clearMedia();
      for (const url of urls.values()) URL.revokeObjectURL(url);
      setContentSource(previous);
      learnerStore.getState().setPreferences({ uiLanguage, dialect: previousDialect });
    };
  }, [api, data, dialect, lang, lesson.exercises, lesson.id, titleId]);

  useEffect(() => {
    if (!data || done) return;
    const clear = registerPreviewAudio(async (text, region, signal) => {
      const { items } = await api.audio.list({ text, dialect: region });
      const approved = items.find(({ status }) => status === 'approved');
      if (approved && !signal?.aborted) return api.audio.preview(approved.key);
    });
    return () => {
      clear();
      stopPlayback();
    };
  }, [api, data, dialect, done, index]);

  const item = items?.[index];
  const next = () => {
    if (index + 1 === lesson.exercises.length) setDone(true);
    else setIndex(index + 1);
  };

  return <CaseDialog open onClose={onClose} closeLabel={t('previewClose')} labelledBy={titleId} className="content-preview-dialog">
    <header className="content-preview-head">
      <h2 id={titleId}><span className="eyebrow">{t('previewOpen')}</span>{lang === 'en' ? lesson.titleEn : lesson.title}</h2>
      <ContentArtwork scene="preview" />
    </header>
    <label>{t('audioDialect')}
      <select value={dialect} onChange={(event) => setDialect(event.target.value as typeof dialect)}>
        <option value="north">{t('audioNorth')}</option>
        <option value="central">{t('unitsCentral')}</option>
        <option value="south">{t('unitsSouth')}</option>
      </select>
    </label>
    {request.error !== undefined && <div className="error" role="alert">
      <p>{unitLessonError(t, lang, request.error)}</p>
      <Button type="button" variant="secondary" onClick={request.retry}>{t('retry')}</Button>
    </div>}
    {!request.error && !items && <p role="status">{t('loading')}</p>}
    {items && (done || !items.length ? <div className="content-group">
      <p role="status">{t('previewDone')}</p>
      {!!items.length && <Button type="button" onClick={() => { setIndex(0); setDone(false); }}>{t('previewRestart')}</Button>}
    </div> : <>
      <div className="content-preview-progress">
        <p className="small muted" id={`${titleId}-progress`}>{t('previewStep', { i: index + 1, n: items.length })}</p>
        <progress aria-labelledby={`${titleId}-progress`} value={index + 1} max={items.length} />
      </div>
      {item ? <div className="content-preview cu"><ExerciseView key={`${index}:${dialect}`} item={item} seed={index + 1} onDone={next} onSkip={next} /></div> :
        <p role="alert" className="error">{t('previewUnavailable')}</p>}
      <div className="row between content-actions content-preview-actions">
        <Button type="button" variant="secondary" disabled={index === 0} onClick={() => setIndex(index - 1)}>{t('previewPrevious')}</Button>
        <Button type="button" onClick={next}>{t('previewNext')}</Button>
      </div>
    </>)}
  </CaseDialog>;
}
