import type { CSSProperties, ReactNode } from 'react';
import type { LearnerEvent } from '@vietlearning/contracts/api/private-event';
import { defineMessages } from '@vietlearning/state';
import { CuIcon } from '@vietlearning/ui/cu-icon';

const { useT } = defineMessages({
  heading: 'Bảng điểm', group: 'Bảng điểm nhóm', me: 'Bạn', player: 'Bạn chơi', rank: 'Hạng {n}', score: '{n} trên 5',
}, {
  heading: 'Standings', group: 'Group standings', me: 'You', player: 'Player', rank: 'Rank {n}', score: '{n} out of 5',
});

type Standing = Extract<LearnerEvent, { state: 'finalized' }>['standings'][number] & {
  identity?: { name: string; avatar: string | null } | null;
};

const styles = {
  heading: { font: '800 18px/1.25 var(--display)', marginBottom: 8 },
  list: { display: 'grid', gap: 8, listStyle: 'none', margin: 0, padding: 0 },
  row: { display: 'grid', gridTemplateColumns: '28px 48px minmax(0,1fr) auto', alignItems: 'center', gap: 8,
    padding: 8, border: '1px solid var(--line)', borderRadius: 'var(--r-ctl)', background: 'var(--card)', overflowWrap: 'anywhere' },
  mine: { borderColor: 'var(--green)', background: 'var(--moss)' },
  rank: { font: '800 15px/1.25 var(--display)', textAlign: 'center', paddingBlock: 4 },
  medal: { borderRadius: 10, border: '2px solid var(--card)', boxShadow: '0 2px var(--book-rim)' },
  alias: { display: 'grid', placeItems: 'center', width: 48, height: 48, borderRadius: '50%', background: 'var(--zone-passport)' },
  name: { fontSize: 15, fontWeight: 700 },
  you: { display: 'block', color: 'var(--green)', fontSize: 13 },
  score: { font: '800 15px/1.25 var(--display)', padding: '4px 8px', borderRadius: 999, whiteSpace: 'nowrap', background: 'var(--zone-passport)' },
} satisfies Record<string, CSSProperties>;
const medalColors = ['var(--gold)', 'var(--violet)', 'var(--coral)'];

export function EventStandings({ rows, renderChibi }: {
  rows: Standing[] | null;
  renderChibi?: (avatar: string | null) => ReactNode;
}) {
  const t = useT();
  const heading = t(renderChibi ? 'heading' : 'group');
  return <>
    <h4 style={styles.heading}>{heading}</h4>
    {rows && <ol role="list" aria-label={heading} style={styles.list}>
      {rows.map(({ alias, rank, score, mine, identity }, i) => <li key={alias + ':' + i}
        value={rank} aria-current={mine ? 'true' : undefined} style={mine ? { ...styles.row, ...styles.mine } : styles.row}>
        <span style={rank <= 3 ? { ...styles.rank, ...styles.medal, background: medalColors[rank - 1] } : styles.rank}>
          <span className="sr-only">{t('rank', { n: rank })}</span><span aria-hidden="true">{rank}</span>
        </span>
        {identity && renderChibi ? renderChibi(identity.avatar) : <span style={styles.alias} aria-hidden="true">
          <CuIcon id="train-flag" viewBox="0 0 24 24" className="size-5" />
        </span>}
        <span style={styles.name}>
          <bdi>{identity?.name ?? (mine ? t('me') : `${t('player')} ${alias}`)}</bdi>
          {mine && identity && <span style={styles.you}>{t('me')}</span>}
        </span>
        <strong style={styles.score}>
          <span className="sr-only">{t('score', { n: score })}</span><span aria-hidden="true">{score}/5</span>
        </strong>
      </li>)}
    </ol>}
  </>;
}
