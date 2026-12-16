import { useEffect, useRef, useState } from 'react';
import { request } from '@vietlearning/api-client';
import {
  CHALLENGE_LENGTH, FriendChallengeSchema, FriendChallengesSchema,
  type FriendChallenge, type FriendChallengeAction
} from '@vietlearning/contracts/api/friend-challenge';
import type { FriendQuest } from '@vietlearning/contracts/api';
import { defineMessages, useLearner } from '@vietlearning/state';

const { useT } = defineMessages({
  playing: 'Cùng {name}', confirm: 'Xác nhận rút lui', keep: 'Chơi tiếp',
  title: 'Thử thách từ vựng', friend: 'Chơi cùng', invitation: '{name} · có lời mời',
  rules: 'Cùng 5 câu, mỗi người làm một lần trong 24 giờ. Chỉ hai bạn thấy điểm vòng này sau khi cả hai nộp. Không cộng XP.',
  invite: 'Mời cùng chơi', incoming: '{name} mời bạn cùng chơi.', outgoing: 'Đang chờ {name} nhận lời.',
  accept: 'Nhận lời', decline: 'Từ chối', cancel: 'Hủy lời mời', leave: 'Rút lui',
  waiting: 'Đã nộp. Đang chờ {name}.', closed: 'Vòng này đã đóng.',
  result: 'Bạn: {mine}/{n} · {name}: {theirs}/{n}', draw: 'Hòa nhau!', win: 'Bạn thắng!', lose: '{name} thắng!',
  question: 'Câu {i}/{n} · Chọn nghĩa tiếng Anh', next: 'Câu tiếp', back: 'Câu trước', submit: 'Nộp bài',
  expires: 'Kết thúc lúc {time}', refresh: 'Cập nhật', loading: 'Đang tải…',
  failed: 'Chưa kết nối được. Hãy bấm Cập nhật để kiểm tra lại.',
  changed: 'Trạng thái đã thay đổi. Hãy bấm Cập nhật.', content: 'Chưa có đủ từ đã duyệt để tạo vòng chơi.',
  unavailable: 'Chưa thể chơi cùng người bạn này.', limited: 'Bạn thử lại sau một phút nhé.'
}, {
  playing: 'With {name}', confirm: 'Confirm withdrawal', keep: 'Keep playing',
  title: 'Vocabulary challenge', friend: 'Play with', invitation: '{name} · invited you',
  rules: 'Same 5 questions, one attempt each within 24 hours. Only you two see these scores after both submit. No XP.',
  invite: 'Invite to play', incoming: '{name} invited you to play.', outgoing: 'Waiting for {name} to accept.',
  accept: 'Accept', decline: 'Decline', cancel: 'Cancel invitation', leave: 'Withdraw',
  waiting: 'Submitted. Waiting for {name}.', closed: 'This round is closed.',
  result: 'You: {mine}/{n} · {name}: {theirs}/{n}', draw: 'It’s a tie!', win: 'You won!', lose: '{name} won!',
  question: 'Question {i}/{n} · Choose the English meaning', next: 'Next question', back: 'Previous question', submit: 'Submit',
  expires: 'Ends {time}', refresh: 'Refresh', loading: 'Loading…',
  failed: 'Could not connect. Refresh to check again.',
  changed: 'The round has changed. Refresh to update.', content: 'Not enough approved vocabulary to play yet.',
  unavailable: 'You can’t play with this friend right now.', limited: 'Try again in a minute.'
});

type Friend = Pick<FriendQuest, 'id' | 'displayName'>;
type Play = Extract<FriendChallenge, { state: 'play' }>;
type ErrorKey = 'failed' | 'changed' | 'content' | 'unavailable' | 'limited';
const endpoint = '/v1/friend-challenges';

function Quiz({ round, busy, submit }: { round: Play; busy: boolean; submit: (answers: number[]) => void }) {
  const t = useT();
  const [answers, setAnswers] = useState<number[]>([]);
  const [i, setIndex] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = round.questions[i];
  const last = i === round.questions.length - 1;
  const go = (index: number) => {
    setIndex(index);
    heading.current?.focus();
  };
  return (
    <>
      <h3 ref={heading} lang="vi" tabIndex={-1} style={{ fontSize: '1.375rem' }} aria-live="polite">{current.prompt}</h3>
      <fieldset key={i} className="pref-choice" disabled={busy}>
        <legend>{t('question', { i: i + 1, n: round.questions.length })}</legend>
        {current.options.map((option, at) => (
          <label key={at} className={answers[i] === at ? 'on' : ''}>
            <input type="radio" name="challenge-answer" value={at} checked={answers[i] === at}
              onChange={() => {
                const next = [...answers];
                next[i] = at;
                setAnswers(next);
              }} />
            <span lang="en">{option}</span>
          </label>
        ))}
      </fieldset>
      <div style={{ display: 'flex', gap: 8 }}>
        {i > 0 && <button type="button" className="quiet block" disabled={busy} onClick={() => go(i - 1)}>{t('back')}</button>}
        <button type="button" className="cta block" disabled={busy || answers[i] === undefined}
          onClick={() => last ? submit(answers) : go(i + 1)}>{t(last ? 'submit' : 'next')}</button>
      </div>
    </>
  );
}

/** Không lưu ở máy. Lựa chọn chỉ rời trang khi người chơi bấm nộp bài. */
export default function ChallengePanel({ friends }: { friends: Friend[] }) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const [rounds, setRounds] = useState<FriendChallenge[] | null>(null);
  const [selected, setSelected] = useState('');
  const [confirmLeaving, setConfirmLeaving] = useState('');
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const invalidated = useRef(false);
  const [verified, setVerified] = useState(false);
  const active = friends.find((f) => f.id === selected) ?? friends[0];
  const current = rounds?.find((r) => r.friendshipId === active?.id);

  async function run(body?: FriendChallengeAction) {
    if (pending.current || document.hidden) return;
    invalidated.current = false;
    const controller = new AbortController();
    pending.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError(null);
    try {
      if (!body) {
        const { rounds: fresh } = await request(endpoint, { schema: FriendChallengesSchema, signal });
        if (signal.aborted || invalidated.current) return;
        setHidden(false);
        setVerified(true);
        setRounds(fresh);
        setSelected((id) => id || (fresh.find((r) => r.state === 'incoming') ?? fresh[0])?.friendshipId || '');
      } else {
        const next = await request(endpoint + '/' + active.id, { schema: FriendChallengeSchema, body, signal });
        if (signal.aborted || invalidated.current) return;
        if (!verified && next.state === 'result') {
          invalidated.current = true;
          return;
        }
        setSelected(active.id);
        setRounds((rows) => [next, ...(rows ?? []).filter((row) => row.friendshipId !== next.friendshipId)]);
      }
    } catch (e) {
      if (signal.aborted || invalidated.current) return;
      setVerified(false);
      const { status, code } = e as { status?: number; code?: string };
      if (status === 401 || status === 403 || (!body && (status === 404 || status === 409))) {
        setHidden(true);
        setRounds(null);
      } else if (status === 404 || (status === 409 && code !== 'challenge_content_unavailable')) {
        setRounds(null);
        setError(status === 404 ? 'unavailable' : 'changed');
      } else {
        setError(code === 'challenge_content_unavailable' ? 'content' : status === 429 ? 'limited' : 'failed');
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        // Chỉ xác minh lại bằng GET, không phát lại lệnh nhận lời hoặc nộp bài.
        if (invalidated.current && !document.hidden && navigator.onLine) void run();
        else setBusy(false);
      }
    }
  }

  useEffect(() => {
    let suspended = document.hidden || !navigator.onLine;
    const recheck = () => {
      const paused = document.hidden || !navigator.onLine;
      if (paused === suspended) return;
      suspended = paused;
      if (paused) {
        setVerified(false);
        if (pending.current) invalidated.current = true;
        if (!navigator.onLine) setError('failed');
      } else if (!pending.current) void run();
    };
    if (!suspended) void run();
    else if (!navigator.onLine) setError('failed');
    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('online', recheck);
    window.addEventListener('offline', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('online', recheck);
      window.removeEventListener('offline', recheck);
      pending.current?.abort();
      pending.current = null;
    };
  }, []);

  useEffect(() => {
    // Không hỏi liên tục khi không có vòng, đã đóng, bị từ chối hoặc mất mạng.
    if (error || hidden || !rounds?.some((row) => row.state !== 'closed')) return;
    const timer = setInterval(() => {
      if (!pending.current && !document.hidden && navigator.onLine) void run();
    }, 30_000);
    return () => clearInterval(timer);
  }, [rounds, error, hidden]);

  if (hidden || !active) return null;
  const name = active.displayName;
  const playing = current?.state === 'play';
  return (
    <section className="card stack" aria-label={t('title')} aria-busy={busy} style={{ overflowWrap: 'anywhere', minWidth: 0 }}>
      {playing ? <p className="eyebrow">{t('playing', { name })}</p> : (
        <>
          <h2>{t('title')}</h2>
          <p className="note">{t('rules')}</p>
        </>
      )}
      {rounds && (
        <>
          {(!playing || friends.length > 1) && (
            <>
              <label className="lbl" htmlFor="challenge-friend">{t('friend')}</label>
              <select id="challenge-friend" className="field" value={active.id} disabled={busy}
                onChange={(event) => { setSelected(event.target.value); setError(null); setConfirmLeaving(''); }}>
                {friends.map((f) => (
                  <option key={f.id} value={f.id}>
                    {rounds.some((r) => r.friendshipId === f.id && r.state === 'incoming') ? t('invitation', { name: f.displayName }) : f.displayName}
                  </option>
                ))}
              </select>
            </>
          )}
          {!current && <button type="button" className="cta block" disabled={busy} onClick={() => void run({ action: 'invite' })}>{t('invite')}</button>}
          {current && (current.state !== 'result' || verified) && (
            <>
              {current.state === 'play' ? (
                <Quiz key={current.roundId} round={current} busy={busy}
                  submit={(answers) => void run({ action: 'submit', roundId: current.roundId, answers })} />
              ) : current.state === 'result' ? (
                <div role="status">
                  <h3>{t(current.mine === current.theirs ? 'draw' : current.mine > current.theirs ? 'win' : 'lose', { name })}</h3>
                  <p>{t('result', { name, mine: current.mine, theirs: current.theirs, n: CHALLENGE_LENGTH })}</p>
                </div>
              ) : <p role="status">{t(current.state, { name })}</p>}
              {current.state === 'incoming' && (
                <button type="button" className="cta block" disabled={busy}
                  onClick={() => void run({ action: 'accept', roundId: current.roundId })}>{t('accept')}</button>
              )}
              {current.state !== 'closed' && current.state !== 'result' && (
                confirmLeaving === current.roundId ? (
                  <>
                    <button type="button" className="quiet block" disabled={busy} onClick={() => setConfirmLeaving('')}>{t('keep')}</button>
                    <button type="button" className="quiet block" disabled={busy}
                      onClick={() => void run({ action: 'decline', roundId: current.roundId })}>{t('confirm')}</button>
                  </>
                ) : (
                  <button type="button" className="quiet block" disabled={busy}
                    onClick={() => current.state === 'play' || current.state === 'waiting' ? setConfirmLeaving(current.roundId) :
                      void run({ action: 'decline', roundId: current.roundId })}>
                    {t(current.state === 'outgoing' ? 'cancel' : current.state === 'incoming' ? 'decline' : 'leave')}
                  </button>
                )
              )}
              <p className="note">{t('expires', { time: new Date(current.expiresAt).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' }) })}</p>
            </>
          )}
        </>
      )}
      {error && <p className="msg error" role="alert">{t(error)}</p>}
      {(!playing || error) && (
        <button type="button" className="quiet block" disabled={busy} onClick={() => void run()}>{t(busy ? 'loading' : 'refresh')}</button>
      )}
    </section>
  );
}
