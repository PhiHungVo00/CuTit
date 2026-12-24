import { useLayoutEffect, useState, type ComponentProps } from 'react';
import { defineMessages } from '@vietlearning/state';
import { Button } from '@vietlearning/ui';
import { CallSummary } from '../CallParts';
import type { LiveWordsResult, LoadLiveWords } from './liveSession';

const { useT } = defineMessages(
  { looking: 'Đang tìm từ mới…', empty: 'Lần này không có từ mới.', error: 'Chưa lấy được từ mới.', retry: 'Thử lại' },
  { looking: 'Looking for new words…', empty: 'No new words this time.', error: "Couldn't get the new words.", retry: 'Try again' }
);

export default function LiveCallSummary({ loadWords, words = [], ...summary }: ComponentProps<typeof CallSummary> & {
  loadWords: LoadLiveWords | null;
}) {
  const t = useT();
  const [result, setResult] = useState<LiveWordsResult>();
  const [attempt, setAttempt] = useState(0);

  useLayoutEffect(() => {
    if (!loadWords) return;
    const controller = new AbortController();
    const { signal } = controller;
    void loadWords(signal).then((value) => {
      if (!signal.aborted) setResult(value);
    });
    return () => controller.abort();
  }, [loadWords, attempt]);

  const found = Array.isArray(result) ? result : [];
  const looking = loadWords !== null && result === undefined;
  const notice = looking ? 'looking' : typeof result === 'string' ? 'error' : 'empty';
  const wordsNotice = found.length > 0 ? null : (
    <div className="flex flex-col items-start gap-2">
      <p role={looking ? 'status' : undefined} className="m-0 text-[15px] text-ink-soft">{t(notice)}</p>
      {result === 'error' && (
        <Button variant="secondary" onClick={() => {
          setResult(undefined);
          setAttempt((value) => value + 1);
        }}>
          {t('retry')}
        </Button>
      )}
    </div>
  );
  return <CallSummary {...summary} words={[...found, ...words]} wordsNotice={wordsNotice} />;
}
