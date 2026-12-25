/**
 * Nguồn nội dung đổi được. App mang sẵn `BUNDLED` (JSON trong src/data/); bản tải về từ gói nội dung
 * được nạp bằng `setContentSource`. Mọi nơi đọc nội dung khóa học đi qua đây (hàm `get*` / `find*`),
 * không giữ hằng cấp mô-đun, để lần render sau thấy nguồn mới.
 *
 * KHÔNG phụ thuộc `@vietlearning/contracts` (contracts đã devDepend content). Kiểm Zod làm ở Gateway, test, tools.
 */
import unit0a from './data/course/unit-0a.json' with { type: 'json' };
import unit0b from './data/course/unit-0b.json' with { type: 'json' };
import unit0c from './data/course/unit-0c.json' with { type: 'json' };
import unit0d from './data/course/unit-0d.json' with { type: 'json' };
import unit0e from './data/course/unit-0e.json' with { type: 'json' };
import unit0f from './data/course/unit-0f.json' with { type: 'json' };
import unit0g from './data/course/unit-0g.json' with { type: 'json' };
import unit1 from './data/course/unit-1.json' with { type: 'json' };
import unit2 from './data/course/unit-2.json' with { type: 'json' };
import unit3 from './data/course/unit-3.json' with { type: 'json' };
import wordData from './data/course/words.json' with { type: 'json' };
import courseSentenceData from './data/course/sentences.json' with { type: 'json' };
import oldSentenceData from './data/sentences.json' with { type: 'json' };
import letterData from './data/course/letters.json' with { type: 'json' };
import rimeData from './data/course/rimes.json' with { type: 'json' };
import syllableData from './data/course/syllables.json' with { type: 'json' };
import mediaData from './data/course/media.json' with { type: 'json' };
import situationData from './data/course/situations.json' with { type: 'json' };
import storyData from './data/course/stories.json' with { type: 'json' };
import dialogueData from './data/course/dialogues.json' with { type: 'json' };
import release from './data/release.json' with { type: 'json' };
import type {
  Course, CourseWord, Letter, Lesson, MediaAsset, Rime, Syllable, Unit,
} from './course/course.js';
import type { SentenceBank } from './sentences/sentences.js';
import type { Situation } from './course/situations.js';
import type { Story } from './course/stories.js';
import type { Dialogue } from './course/dialogues.js';
import { ROLEPLAY_SCENARIOS, type RoleplayScenario } from './scenarios/scenarios.js';
import { CULTURE_CARDS, type CultureCard } from './culture/culture.js';
import type { HonorificPairItem } from './honorifics/HonorificInterpreter.js';
import type { DialectEntry } from './dialects/dialectMap.js';
import type { AppPage } from './pages/appPages.js';

export interface DeprecatedLearnerIds {
  roleplayScenarios?: string[];
  cultureCards?: string[];
  honorificPairs?: string[];
  dialectEntries?: string[];
}

/** Cùng hình với `ContentBundleSchema` của `@vietlearning/contracts/course`. */
export interface ContentBundle {
  course: Course;
  words: CourseWord[];
  /** mọi câu ghép: kho cũ `s*` và câu của khóa học `cs*` */
  sentences: SentenceBank[];
  letters: Letter[];
  rimes: Rime[];
  syllables: Syllable[];
  media: MediaAsset[];
  situations: Situation[];
  stories: Story[];
  dialogues: Dialogue[];
  roleplayScenarios?: RoleplayScenario[];
  cultureCards?: CultureCard[];
  honorificPairs?: HonorificPairItem[];
  dialectEntries?: DialectEntry[];
  appPages?: AppPage[];
  /** Mã mục gốc/đã phát hành bị ngừng dùng để `withPublished` không hiện lại bản đóng gói. */
  deprecatedLearnerIds?: DeprecatedLearnerIds;
}

export const BUNDLED: ContentBundle = {
  course: { id: 'vi-a1', units: [unit0a, unit0b, unit0c, unit0d, unit0e, unit0f, unit0g, unit1, unit2, unit3] as Unit[] },
  words: wordData as CourseWord[],
  sentences: [...(oldSentenceData as SentenceBank[]), ...(courseSentenceData as SentenceBank[])],
  letters: letterData as Letter[],
  rimes: rimeData as Rime[],
  syllables: syllableData as Syllable[],
  media: mediaData as MediaAsset[],
  situations: situationData as Situation[],
  stories: storyData as Story[],
  dialogues: dialogueData as Dialogue[],
};

interface Index {
  lessons: Map<string, { unit: Unit; lesson: Lesson; index: number }>;
  words: Map<string, CourseWord>;
  sentences: Map<string, SentenceBank>;
  letters: Map<string, Letter>;
  rimes: Map<string, Rime>;
  syllables: Map<string, Syllable>;
  media: Map<string, MediaAsset>;
  stories: Map<string, Story>;
  situations: Map<string, Situation>;
}

const byId = <T extends { id: string }>(list: readonly T[]) => new Map(list.map((x) => [x.id, x] as const));

/** Giữ thứ tự bản gốc, bỏ mã đã ngừng dùng, thay theo mã, nối mục mới vào cuối. */
export function withPublished<T extends { id: string }>(
  bundled: readonly T[],
  published?: readonly T[],
  deprecatedIds?: readonly string[],
): readonly T[] {
  if (!published?.length && !deprecatedIds?.length) return bundled;
  const items = byId(bundled);
  if (deprecatedIds?.length) {
    for (const id of deprecatedIds) items.delete(id);
  }
  if (published?.length) {
    for (const item of published) items.set(item.id, item);
  }
  return [...items.values()];
}
/** Câu của khóa học mang mã `cs*`; mã còn lại là kho cũ `s*` (câu cũ giữ mã cũ, câu mới luôn `cs*`). */
const isCourseSentence = (s: SentenceBank) => s.id[0] === 'c';

let source: ContentBundle = BUNDLED;
let revision = 0;
let index: Index | null = null;
/**
 * Build của bản app đang chạy: Vite thay `import.meta.env` lúc dựng gói app (bản dev và Node: 0 = hỗ trợ mọi bài).
 * Đọc ở đây (chunk dùng chung) thay vì gọi `setRuntimeAppBuild` ở `main.tsx` để gói đầu của app không phải nạp gói nội dung.
 */
const viteEnv = (import.meta as unknown as { env?: { DEV?: boolean; VITE_APP_BUILD?: string } }).env;
let runtimeBuild = viteEnv?.DEV ? 0 : Number(viteEnv?.VITE_APP_BUILD) || 0;
/** Bảng build tối thiểu của bản mang sẵn lấy từ `release.json` (chỉ mục > 0; mục vắng = 0). */
let lessonMinBuilds: Record<string, number> = release.lessonMinBuilds;
let testOutMinBuilds: Record<string, number> = release.testOutMinBuilds;

function idx(): Index {
  return (index ??= {
    lessons: new Map(
      source.course.units.flatMap((unit) => unit.lessons.map((lesson, i) => [lesson.id, { unit, lesson, index: i }] as const)),
    ),
    words: byId(source.words),
    sentences: byId(source.sentences),
    letters: byId(source.letters),
    rimes: byId(source.rimes),
    syllables: byId(source.syllables),
    media: byId(source.media),
    stories: byId(source.stories),
    situations: byId(source.situations),
  });
}

/** Thay nguồn, dựng lại chỉ mục tra cứu, tăng `contentRevision()`. */
export function setContentSource(bundle: ContentBundle): void {
  source = bundle;
  index = null;
  revision += 1;
}
export function getContentSource(): ContentBundle {
  return source;
}
export function contentRevision(): number {
  return revision;
}

export const getCourse = (): Course => source.course;
export const getCourseWords = (): readonly CourseWord[] => source.words;
export const getAllSentences = (): readonly SentenceBank[] => source.sentences;
export const getCourseSentences = (): readonly SentenceBank[] => source.sentences.filter(isCourseSentence);
export const getSentenceItems = (): readonly SentenceBank[] => source.sentences.filter((s) => !isCourseSentence(s));
export const getStories = (): readonly Story[] => source.stories;
export const getSituations = (): readonly Situation[] => source.situations;
export const getDialogues = (): readonly Dialogue[] => source.dialogues;
export const getRoleplayScenarios = (): readonly RoleplayScenario[] =>
  withPublished(ROLEPLAY_SCENARIOS, source.roleplayScenarios, source.deprecatedLearnerIds?.roleplayScenarios);
/** Kịch bản nhập vai khép lại một unit của lộ trình. */
export const scenarioForUnit = (unitId: string): RoleplayScenario | undefined => getRoleplayScenarios().find((item) => item.unit === unitId);
export const getCultureCards = (): readonly CultureCard[] =>
  withPublished(CULTURE_CARDS, source.cultureCards, source.deprecatedLearnerIds?.cultureCards);
export const getLetters = (): readonly Letter[] => source.letters;
export const getRimes = (): readonly Rime[] => source.rimes;
export const getSyllables = (): readonly Syllable[] => source.syllables;
export const getMedia = (): readonly MediaAsset[] => source.media;

export const findLesson = (id: string) => idx().lessons.get(id);
export const findWord = (id: string) => idx().words.get(id);
/** Tìm trong cả kho cũ (s*) lẫn câu mới của khóa học (cs*) */
export const findSentence = (id: string) => idx().sentences.get(id);
export const findLetter = (id: string) => idx().letters.get(id);
export const findRime = (id: string) => idx().rimes.get(id);
export const findSyllable = (id: string) => idx().syllables.get(id);
export const findMedia = (id: string) => idx().media.get(id);
export const findStory = (id: string) => idx().stories.get(id);
export const findSituation = (id: string) => idx().situations.get(id);

/** `build <= 0` (bản dev) nghĩa là hỗ trợ mọi bài. */
export function setRuntimeAppBuild(build: number): void {
  runtimeBuild = build;
}
export function setLessonMinBuilds(m: Record<string, number>): void {
  lessonMinBuilds = m;
}
export function setTestOutMinBuilds(m: Record<string, number>): void {
  testOutMinBuilds = m;
}
export function lessonSupported(lessonId: string): boolean {
  return runtimeBuild <= 0 || (lessonMinBuilds[lessonId] ?? 0) <= runtimeBuild;
}
export function testOutSupported(unitId: string): boolean {
  return runtimeBuild <= 0 || (testOutMinBuilds[unitId] ?? 0) <= runtimeBuild;
}
