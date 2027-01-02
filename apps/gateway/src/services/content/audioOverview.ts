import { asc, eq } from 'drizzle-orm';
import {
  BUNDLED, dialogueForLesson, findSentence, findSituation, findStory, findSyllable, findTeachContent,
  findWord, getContentSource, isIntroUnit, localizeText, sentenceText, setContentSource, speakableTexts,
  type ContentBundle, type Dialect, type Unit,
} from '@vietlearning/content';
import { DialectSchema, type AdminAudioCoverage, type AdminAudioKind, type AdminAudioQueue } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { releasedAudioMapKeys } from './audio.js';
import { releaseAssetSource, type AudioMap } from './audioPacks.js';
import { activeCourseBundle } from './publish.js';

const normalize = (text: string) => text.normalize('NFC').trim();
type Group = AdminAudioCoverage['units'][number]['groups'][number];

function groupsForUnit(unit: Unit, dialect: Dialect, common: Set<string>, available: (text: string) => boolean): Group[] {
  const required = new Set(speakableTexts(unit.id, dialect));
  const byKind = new Map<AdminAudioKind, Set<string>>();
  const localized = (text: string) => localizeText(text, dialect);
  function add(kind: AdminAudioKind, texts: string[]) {
    const items = byKind.get(kind) ?? new Set<string>();
    const source = kind === 'situation' ? common : required;
    for (const text of texts.map(normalize)) if (source.has(text)) items.add(text);
    if (items.size) byKind.set(kind, items);
  }

  for (const ref of [...unit.lessons.flatMap((lesson) => lesson.exercises), ...unit.testOut]) {
    switch (ref.type) {
      case 'meaning':
      case 'listen': {
        const word = findWord(ref.word);
        if (word) add('word', [localized(word.vi)]);
        break;
      }
      case 'build':
      case 'fill':
      case 'speak': {
        const sentence = findSentence(ref.sentence);
        if (sentence) add('sentence', [localized(sentenceText(sentence))]);
        break;
      }
      case 'teach':
      case 'listenPick':
      case 'pickImage': {
        const target = findTeachContent(ref.target);
        if (target) add(ref.target.kind, ref.target.kind === 'word'
          ? [localized(target.text)] : [target.sound ?? target.text, target.text]);
        break;
      }
      case 'assemble': {
        const syllable = findSyllable(ref.syllable);
        if (syllable) add('syllable', [syllable.text]);
        break;
      }
      case 'tone':
        add('syllable', [ref.word]);
        break;
      case 'story': {
        const story = findStory(ref.story);
        // Intro reading passages also use story refs, with a separate clip for each line.
        if (story) add(isIntroUnit(unit) ? 'passage' : 'storyLine', story.lines.map((line) => localized(line.text)));
        break;
      }
      case 'situation': {
        const situation = findSituation(ref.situation);
        if (situation) add('situation', [situation.scene]);
        break;
      }
    }
  }
  for (const lesson of unit.lessons) {
    const dialogue = dialogueForLesson(unit.id, lesson, { includeUnreviewed: false });
    if (dialogue) add('dialogue', dialogue.nodes.flatMap((node) =>
      [localized(node.cutit), ...node.options.map((option) => localized(option.text))]));
  }

  return Array.from(byKind, ([kind, items]) => {
    const missing = [...items].filter((text) => !available(text));
    return { kind, dialect, total: items.size, covered: items.size - missing.length, missing };
  });
}

export async function audioCoverage(db: Db): Promise<AdminAudioCoverage> {
  const t = schema.contentAudio;
  const [release, approved] = await Promise.all([
    releaseAssetSource(db),
    db.select({ text: t.text, dialect: t.dialect }).from(t).where(eq(t.status, 'approved')),
  ]);
  const bundle = activeCourseBundle((release?.snapshot as ContentBundle | undefined) ?? BUNDLED);
  const packs = Object.entries((release?.audioMap as AudioMap | undefined) ?? {});
  const released = new Map(packs.map(([pack, clips]) => [pack,
    new Set(Object.entries(clips).filter(([, key]) => Boolean(key)).map(([text]) => normalize(text))),
  ]));
  const approvedKeys = new Set(approved.map(({ dialect, text }) => JSON.stringify([dialect, normalize(text)])));

  const previous = getContentSource();
  // The content lookups use process-wide indexes. Keep the source swap synchronous, as buildAudioMap does.
  if (bundle !== previous) setContentSource(bundle);
  try {
    const common = new Set(speakableTexts('chung', 'north'));
    return { units: bundle.course.units.map((unit) => ({
      id: unit.id, title: unit.title, titleEn: unit.titleEn,
      groups: DialectSchema.options.flatMap((dialect) => {
        const unitPack = released.get(`${unit.id}-${dialect}`);
        const commonPack = released.get(`chung-${dialect}`);
        return groupsForUnit(unit, dialect, common, (text) =>
          Boolean(unitPack?.has(text) || commonPack?.has(text) || approvedKeys.has(JSON.stringify([dialect, text]))));
      }),
    })) };
  } finally {
    if (bundle !== previous) setContentSource(previous);
  }
}

export async function audioReviewQueue(db: Db, viewer: string, mayReview: boolean, offset: number, selfReview = false): Promise<AdminAudioQueue> {
  const t = schema.contentAudio;
  const pageSize = 20;
  const rows = await db.select({
    id: t.id, text: t.text, dialect: t.dialect, key: t.sha256, origin: t.origin,
    createdAt: t.createdAt, needsHuman: t.needsHuman, editedBy: t.editedBy,
  }).from(t).where(eq(t.status, 'in_review'))
    .orderBy(asc(t.createdAt), asc(t.id)).limit(pageSize + 1).offset(offset);
  const page = rows.slice(0, pageSize);
  const inMap = mayReview ? await releasedAudioMapKeys(db, page.map((item) => item.key)) : new Set<string>();
  return {
    items: page.map(({ editedBy, createdAt, ...item }) => ({
      ...item,
      createdAt: createdAt.toISOString(),
      canReview: mayReview && (selfReview || editedBy !== viewer),
      canDelete: mayReview && !inMap.has(item.key),
    })),
    nextOffset: rows.length > pageSize ? offset + pageSize : null,
  };
}
