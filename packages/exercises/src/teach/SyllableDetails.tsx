import { findLetter, findSyllable, getCourse, PitchReferenceFlyweight, rimeText, TONE_SETS } from '@vietlearning/content';
import { useUiLanguage } from '@vietlearning/state';
import { toneName } from '../build';
import { useT } from '../i18n';
import { ContourChart } from '../tone/ContourChart';

const SPELLING_GROUPS = ['c k q', 'g gh', 'ng ngh'].map((group) => group.split(' '));

type DetailsProps =
  | { syllableId: string }
  | { syllableId: string; chosenOnset: string; targetOnset: string | null };

export default function SyllableDetails(props: DetailsProps) {
  const language = useUiLanguage();
  const t = useT();
  const syllable = findSyllable(props.syllableId);

  if ('chosenOnset' in props) {
    const correctOnset = syllable?.onset ?? props.targetOnset;
    const expected = correctOnset && findLetter(correctOnset);
    const chosen = findLetter(props.chosenOnset);
    if (!expected || !chosen || expected.glyph === chosen.glyph ||
        !SPELLING_GROUPS.some((group) => group.includes(expected.glyph) && group.includes(chosen.glyph))) return null;
    const note = language === 'en' ? expected.spellingNoteEn : expected.spellingNote;
    return note ? <span lang={language} className="block">{note}</span> : null;
  }

  if (!syllable) return null;
  const { id, onset, rime, text, tone } = syllable;
  const initial = onset && findLetter(onset)?.glyph;
  const rhyme = rimeText(rime);
  if (!rhyme || (onset && !initial)) return null;

  const name = toneName(tone, language);
  const teachesTone = rhyme === 'a' && (initial === 'm' || initial === 'l' || initial === 'c') &&
    TONE_SETS.some((set) => set.forms[tone]?.vi === text) &&
    getCourse().units.find((unit) => unit.id === 'u0b')?.lessons.some((lesson) =>
      lesson.exercises.some((ref) => ref.type === 'teach' && ref.target.kind === 'syllable' && ref.target.id === id),
    );
  const reference = teachesTone ? PitchReferenceFlyweight.get(tone) : undefined;

  return (
    <>
      <p lang={language} className="m-0 text-sm text-ink-soft">
        <span lang="vi">{initial ? `${initial} + ${rhyme}` : rhyme}</span>{' + '}
        <span lang={language}>{language === 'vi' ? name.replace(/^thanh /, '') : name}</span>
      </p>
      {reference && (
        <div lang={language} className="flex flex-col gap-2 text-sm text-ink-soft">
          <p>{language === 'en' ? reference.descriptionEn : reference.description}</p>
          {tone === 'nga' && <p>{t('teachSouthernNga')}</p>}
          <ContourChart reference={reference.contour} learner={null} label={t('teachPitchChart')} referenceOnly />
        </div>
      )}
    </>
  );
}
