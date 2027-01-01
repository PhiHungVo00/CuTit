import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AdminRequestError, type AdminClient } from '@vietlearning/api-client/admin';
import type { StaffRoleValue } from '@vietlearning/contracts/api';
import { canEditContent, canReviewContent } from '../content/permissions.js';
import type { SectionId, TabId } from '../navigation.js';
import { can } from '../session.js';

export type WorkCardId =
  | 'feedback'
  | 'reports'
  | 'contentReview'
  | 'audioReview'
  | 'readyToRelease'
  | 'failedJobs'
  | 'health';

export type ServerHealthState = 'healthy' | 'db_unavailable' | 'unsupported' | 'unavailable' | 'checking';

export type WorkCardState =
  | { status: 'loading' }
  | { status: 'ok'; count: number; plus?: boolean; extra?: number }
  | { status: 'health'; health: ServerHealthState }
  | { status: 'error'; unsupported: boolean };

export type WorkSummary = {
  allowed: WorkCardId[];
  cards: Partial<Record<WorkCardId, WorkCardState>>;
  refreshAll: () => void;
  retryCard: (id: WorkCardId) => void;
};

export function allowedWorkCards(roles: readonly StaffRoleValue[]): WorkCardId[] {
  const cards: WorkCardId[] = [];
  const mayEdit = canEditContent(roles);
  const mayReview = canReviewContent(roles);
  if (can.viewQueue(roles)) cards.push('feedback');
  if (can.viewChatReports(roles)) cards.push('reports');
  if (mayEdit) {
    cards.push('contentReview');
    cards.push('audioReview');
  }
  if (mayEdit && mayReview) cards.push('readyToRelease');
  if (can.viewJobs(roles)) cards.push('failedJobs');
  if (can.viewMetrics(roles)) cards.push('health');
  return cards;
}

const isUnsupported = (error: unknown) =>
  error instanceof AdminRequestError && (error.kind === 'not-found' || error.status === 404);

async function fetchCard(client: AdminClient, id: WorkCardId): Promise<WorkCardState> {
  try {
    switch (id) {
      case 'feedback': {
        const res = await client.queue({ limit: 1 });
        return { status: 'ok', count: res.pendingCount };
      }
      case 'reports': {
        const res = await client.chatQueue({ limit: 1 });
        return { status: 'ok', count: res.pendingCount };
      }
      case 'contentReview': {
        const res = await client.contentItems({ status: 'in_review', limit: 1 });
        return { status: 'ok', count: res.total };
      }
      case 'audioReview': {
        const res = await client.contentAudioQueue(0);
        return { status: 'ok', count: res.items.length, plus: res.nextOffset !== null };
      }
      case 'readyToRelease': {
        const res = await client.contentReleasePreview();
        const count = res.changedUnits.length + res.added.length + res.deprecated.length + (res.sharedChanged ? 1 : 0);
        return { status: 'ok', count, extra: res.errors.length };
      }
      case 'failedJobs': {
        const res = await client.contentJobs({ kind: 'import', status: 'failed', limit: 20 });
        return { status: 'ok', count: res.items.length, plus: res.nextCursor !== null };
      }
      case 'health': {
        const report = await client.healthProbe();
        return { status: 'health', health: report.database === 'db_unavailable' ? 'db_unavailable' : report.gateway };
      }
    }
  } catch (error) {
    if (id === 'health') {
      return { status: 'health', health: isUnsupported(error) ? 'unsupported' : 'unavailable' };
    }
    return { status: 'error', unsupported: isUnsupported(error) };
  }
}

export function useWorkSummary(client: AdminClient, roles: readonly StaffRoleValue[], enabled: boolean): WorkSummary {
  const roleKey = [...new Set(roles)].sort().join(',');
  const allowed = useMemo(() => (enabled ? allowedWorkCards(roles) : []), [enabled, roleKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [cards, setCards] = useState<Partial<Record<WorkCardId, WorkCardState>>>({});
  const reqSeq = useRef<Partial<Record<WorkCardId, number>>>({});
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const loadOne = useCallback((id: WorkCardId) => {
    const mine = (reqSeq.current[id] ?? 0) + 1;
    reqSeq.current[id] = mine;
    setCards((prev) => ({
      ...prev,
      [id]: id === 'health' ? { status: 'health', health: 'checking' } : { status: 'loading' },
    }));
    void fetchCard(client, id).then((result) => {
      if (!alive.current || reqSeq.current[id] !== mine) return;
      setCards((prev) => ({ ...prev, [id]: result }));
    });
  }, [client]);

  const refreshAll = useCallback(() => {
    for (const id of allowed) loadOne(id);
  }, [allowed, loadOne]);

  useEffect(() => {
    if (!enabled) {
      setCards({});
      reqSeq.current = {};
      return;
    }
    setCards({});
    for (const id of allowed) loadOne(id);
  }, [client, roleKey, enabled, allowed, loadOne]);

  return { allowed, cards, refreshAll, retryCard: loadOne };
}

export type BadgeMap = {
  sections: Partial<Record<SectionId, { count: number; plus: boolean }>>;
  tabs: Partial<Record<TabId, { count: number; plus: boolean }>>;
};

function sumCounts(...items: Array<WorkCardState | undefined>): { count: number; plus: boolean } | undefined {
  let count = 0;
  let plus = false;
  let any = false;
  for (const item of items) {
    if (item?.status === 'ok') {
      any = true;
      count += item.count;
      if (item.plus) plus = true;
    }
  }
  return any && count > 0 ? { count, plus } : undefined;
}

export function badgeCounts(cards: Partial<Record<WorkCardId, WorkCardState>>): BadgeMap {
  return {
    sections: {
      'can-xu-ly': sumCounts(cards.feedback, cards.reports),
      'bai-hoc': sumCounts(cards.contentReview, cards.audioReview, cards.readyToRelease),
      'he-thong': sumCounts(cards.failedJobs),
    },
    tabs: {
      'gop-y': sumCounts(cards.feedback),
      'bao-cao': sumCounts(cards.reports),
      'duyet': sumCounts(cards.contentReview, cards.audioReview),
      'phat-hanh': sumCounts(cards.readyToRelease),
      'lich-su': sumCounts(cards.failedJobs),
    },
  };
}
