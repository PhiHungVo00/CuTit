import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { findLesson, type RoleplayScenario } from '@vietlearning/content';
import type { ChatCorrection, NewWord } from '@vietlearning/contracts/api';
import { useLearner } from '@vietlearning/state';
import { Icon } from '@vietlearning/ui';
import { CU_CAST, CuFrame, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import { ChatPanel } from '../chat/ChatPanel';
import { useChatSession } from '../chat/useChatSession';
import { t as tConv, useT } from '../i18n';
import { buildSummary } from '../summary/summaryItems';
import { SessionSummary } from '../summary/SessionSummary';
import { useRoleplayScenarios } from './useRoleplayScenarios';

/** Dấu nhiệm vụ: sao khi xong, vòng rỗng khi chưa (không dùng emoji) */
const TaskMark = ({ done }: { done: boolean }) =>
  done ? <Icon name="luyen-tap" size={16} className="inline align-text-bottom text-heading" /> : <span aria-hidden="true" className="inline-block size-3 rounded-full border-2 border-line-strong align-baseline" />;

/** Tên/nhiệm vụ của kịch bản theo ngôn ngữ giao diện (Gateway vẫn chấm theo chỉ số nhiệm vụ) */
function useScenarioText() {
  const en = useLearner((s) => s.preferences.uiLanguage) === 'en';
  return {
    en,
    title: (s: RoleplayScenario) => (en ? s.titleEn : s.title),
    place: (s: RoleplayScenario) => (en ? s.locationEn : s.location),
    tasks: (s: RoleplayScenario) => (en ? s.tasksEn : s.tasks)
  };
}

/**
 * Một buổi nhập vai. `lessonId` (từ URL `?bai=`) = bài nhập vai cuối unit của lộ trình: kết thúc khi đã nói ≥ 1 lượt
 * thì ghi tiến độ bài như bài thường (store tiến độ dùng chung qua subpath state, không import mfe-path).
 */
function Session({ scenario, lessonId, onExit }: { scenario: RoleplayScenario; lessonId?: string; onExit: () => void }) {
  const t = useT();
  const text = useScenarioText();
  const learnerDialect = useLearner((s) => s.preferences.dialect);
  const [done, setDone] = useState<number[]>([]);
  const [corrections, setCorrections] = useState<ChatCorrection[]>([]);
  const [words, setWords] = useState<NewWord[]>([]);
  const [turns, setTurns] = useState(0);
  const [ended, setEnded] = useState(false);
  const [xp, setXp] = useState<number | null>(null);
  const session = useChatSession({
    scenarioId: scenario.id,
    // "all" = theo phương ngữ người học chọn
    dialect: scenario.targetDialect === 'all' ? learnerDialect : scenario.targetDialect,
    onTurnDone: ({ completedTasks, correction, newWords }) => {
      // Nhiệm vụ do Gateway chấm (contract: completedTasks), client chỉ hiển thị
      setDone((d) => Array.from(new Set([...d, ...completedTasks])).sort());
      if (correction) setCorrections((c) => [...c, correction]);
      setWords((w) => [...w, ...newWords]);
      setTurns((n) => n + 1);
    }
  });
  const tasks = text.tasks(scenario);
  const allDone = done.length === tasks.length;

  const finish = async () => {
    session.cancel();
    if (lessonId && turns > 0) {
      // Store tiến độ ở subpath riêng (chunk lười): chỉ tải khi thật sự ghi bài
      const { progressStore } = await import('@vietlearning/state/progress');
      setXp(progressStore.getState().completeLesson(lessonId, { total: tasks.length, firstTryCorrect: done.length }).xp);
    }
    setEnded(true);
  };

  if (ended) {
    const lesson = lessonId ? findLesson(lessonId)?.lesson : undefined;
    return (
      <section role="status" aria-labelledby="ct-rp-sum" className="card">
        <h2 id="ct-rp-sum">{t('summary', { done: done.length, total: tasks.length })}</h2>
        {lesson && xp !== null && <p style={{ marginTop: 8, fontWeight: 800 }}>{t('lessonDoneXp', { lesson: text.en ? lesson.titleEn : lesson.title, xp })}</p>}
        {lessonId && xp === null && <p className="caption" style={{ marginTop: 8 }}>{t('lessonNotCounted')}</p>}
        <ul className="tasks">
          {tasks.map((task, i) => (
            <li key={task}>
              <TaskMark done={done.includes(i)} /> {task}
            </li>
          ))}
        </ul>
        <SessionSummary items={buildSummary(corrections, words, (s) => tConv('youWrote', { text: s }))} />
        {lessonId ? (
          <Link to="/" className="cta urgent" style={{ marginTop: 14, textDecoration: 'none' }}>
            {t('backToPath')}
          </Link>
        ) : (
          <button type="button" className="cta urgent" style={{ marginTop: 14 }} onClick={onExit}>
            {t('otherScenario')}
          </button>
        )}
      </section>
    );
  }

  return (
    <>
      <section aria-labelledby="ct-tasks" className="card" style={{ marginBottom: 14 }}>
        <h2 id="ct-tasks" style={{ fontSize: 20 }}>
          {text.title(scenario)} · {text.place(scenario)}
        </h2>
        <ul className="tasks" aria-label={t('tasks')}>
          {tasks.map((task, i) => (
            <li key={task}>
              <span aria-hidden="true">
                <TaskMark done={done.includes(i)} />{' '}
              </span>
              <span className={done.includes(i) ? 'done' : undefined}>{task}</span>
              <span className="sr-only">{done.includes(i) ? t('taskDone') : t('taskTodo')}</span>
            </li>
          ))}
        </ul>
        {scenario.reviewed === false && <p className="caption" style={{ marginTop: 8, fontStyle: 'italic' }}>{t('draftScenario')}</p>}
      </section>
      <ChatPanel session={session} avatar={false} tutorName={t('npc')} placeholder={t('npcPlaceholder')} emptyHint={t('rpEmpty', { place: text.place(scenario), task: tasks[0] })} />
      <button type="button" className={allDone ? 'cta urgent' : 'quiet'} style={{ width: '100%', marginTop: 14 }} onClick={() => void finish()}>
        {allDone ? t('finishAll') : t('finish')}
      </button>
    </>
  );
}

/** Nhân vật prototype đứng ở đầu mỗi tình huống (Mai là chủ sạp ở tình huống chợ) */
const SCENARIO_CAST = [CU_CAST.mai, CU_CAST.elder, CU_CAST.wave, CU_CAST.happy, CU_CAST.think, CU_CAST.coach];

/**
 * Màn hình M7: chọn kịch bản, nhập vai với nhân vật, theo dõi nhiệm vụ, tổng kết lỗi + từ mới.
 * `?kb=<kịch bản>&bai=<bài lộ trình>`: mở thẳng bài nhập vai cuối unit (lộ trình chỉ liên kết qua URL).
 */
export function RoleplayScreen() {
  const t = useT();
  const text = useScenarioText();
  const [params] = useSearchParams();
  const bai = params.get('bai');
  const scenarios = useRoleplayScenarios();
  const requested = scenarios.find((s) => s.id === params.get('kb'));
  const [scenario, setScenario] = useState<RoleplayScenario | null | undefined>(requested);
  useEffect(() => {
    if (requested) setScenario((current) => current === undefined ? requested : current);
  }, [requested]);
  // Chỉ ghi tiến độ khi bài trong URL đúng là bài nhập vai của kịch bản này (URL sửa tay không ghi nhầm bài khác)
  const lessonId = bai && scenario && findLesson(bai)?.lesson.roleplay === scenario.id ? bai : undefined;
  return (
    <CuFrame
      zone="story"
      eyebrow={t('roleplayEyebrow')}
      title={t('roleplayTitle')}
      back={
        <Link to="/hoi-thoai" className="quiet detail-back" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Icon name="chat" size={18} />
          {t('chatLink')}
        </Link>
      }
    >
      {scenario ? (
        <Session key={scenario.id} scenario={scenario} lessonId={lessonId} onExit={() => setScenario(null)} />
      ) : (
        <>
          <section className="card route-mock" aria-labelledby="ct-rp-pick" style={{ marginBottom: 14 }}>
            <header className="mock-hero" data-tour="roleplay-intro">
              <div>
                <p className="eyebrow">{t('roleplayKicker')}</p>
                <h2 id="ct-rp-pick">{t('roleplayPick')}</h2>
                <p>{t('roleplayLead')}</p>
              </div>
              <div className="mock-art" aria-hidden="true">
                <img className="cast" src={CU_CAST.mai} alt="" width={105} height={105} />
                <CuProp id="market" />
              </div>
            </header>
          </section>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
            {scenarios.map((s, i) => (
              <li key={s.id}>
                <button type="button" data-tour={i === 0 ? 'roleplay-start' : undefined} onClick={() => setScenario(s)} className="scenario">
                  <img className="cast" src={SCENARIO_CAST[i % SCENARIO_CAST.length]} alt="" width={64} height={64} loading="lazy" />
                  <b>{text.title(s)}</b>
                  <span>
                    {text.place(s)} · {t(`dialect.${s.targetDialect}`)} · {t('taskCount', { n: s.tasks.length })}
                  </span>
                  <span className="scenario-start">{t('startWithTask', { task: text.tasks(s)[0] })}</span>
                  <Icon name="mui-ten-phai" size={20} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </CuFrame>
  );
}
