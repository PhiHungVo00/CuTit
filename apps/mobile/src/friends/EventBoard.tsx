/**
 * Bảng điểm sự kiện nhóm V3 (fallback V1 khi Gateway 404) — chuyển từ
 * `apps/mfe-learner/src/events/EventBoard.tsx`.
 */
import { useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { request } from '@vietlearning/api-client';
import { LearnerEventsSchema } from '@vietlearning/contracts/api/private-event';
import {
  EventProfileBoard as BoardSchema,
  type EventProfileBoardData as EventBoardData,
} from '@vietlearning/contracts/api/private-event-sharing';
import { eventBoardMessages } from '../i18n/social';
import { theme } from '../theme';
import { EventChibi } from './EventChibi';
import { EventStandings } from './EventStandings';
import { useEventSession, type EventSession } from './useEventSession';

const root = '/v1/private-events';
type Rows = EventBoardData['standings'];

// Chỉ dùng V1 khi Gateway chưa có V3. Không gắn danh tính vào phản hồi cũ hoặc ghép danh sách theo bí danh.
async function fetchBoard(
  id: string,
  { getToken }: EventSession,
  signal: AbortSignal,
): Promise<EventBoardData | null> {
  try {
    return await request(`${root}/${id}/board-v3`, {
      getToken,
      signal,
      schema: BoardSchema,
    });
  } catch (error) {
    if (signal.aborted || (error as { status?: number })?.status !== 404) {
      throw error;
    }
    const v1 = await request(root, {
      getToken,
      signal,
      schema: LearnerEventsSchema,
    });
    const event = v1.events.find(e => e.id === id);
    if (event?.state !== 'finalized') return null;
    return {
      validForMs: 15_000,
      standings: event.standings.map(row => ({ ...row, identity: null })),
    };
  }
}

export function EventBoard({ id }: { id: string }) {
  const t = eventBoardMessages.useT();
  const eventSession = useEventSession();
  const [rows, setRows] = useState<Rows | null>(null);

  useEffect(() => {
    if (!eventSession) {
      setRows(null);
      return;
    }
    let refresh: ReturnType<typeof setTimeout> | undefined;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let disposed = false;

    const clear = () => {
      controller?.abort();
      if (refresh !== undefined) clearTimeout(refresh);
      if (expiry !== undefined) clearTimeout(expiry);
      if (!disposed) setRows(null);
    };

    const read = async () => {
      if (
        disposed ||
        eventSession.signal.aborted ||
        AppState.currentState !== 'active'
      ) {
        return clear();
      }
      controller?.abort();
      const next = new AbortController();
      controller = next;
      const { signal } = next;
      const start = Date.now();
      // Tính từ lúc gửi, kể cả khi phản hồi tới chậm. Không nới hạn khi chờ lần đọc sau.
      refresh = setTimeout(() => void read(), 10_000);
      try {
        const value = await fetchBoard(id, eventSession, signal);
        if (disposed || signal.aborted || eventSession.signal.aborted) return;
        const elapsed = Date.now() - start;
        const left = (value?.validForMs ?? 0) - elapsed;
        if (
          !value ||
          elapsed < 0 ||
          left <= 0 ||
          AppState.currentState !== 'active'
        ) {
          setRows(null);
          return;
        }
        if (expiry !== undefined) clearTimeout(expiry);
        expiry = setTimeout(() => {
          if (!disposed) setRows(null);
        }, left);
        setRows(value.standings);
      } catch {
        if (!disposed && !signal.aborted) setRows(null);
      }
    };

    const onAbort = () => clear();
    eventSession.signal.addEventListener('abort', onAbort);
    void read();

    return () => {
      disposed = true;
      eventSession.signal.removeEventListener('abort', onAbort);
      clear();
    };
  }, [id, eventSession]);

  return (
    <View>
      <EventStandings
        rows={eventSession ? rows : null}
        renderChibi={avatar => <EventChibi avatar={avatar} size={48} />}
      />
      {!eventSession || !rows ? (
        <Text style={styles.note}>{t('wait')}</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
    marginTop: 6,
    includeFontPadding: false,
  },
});

export default EventBoard;
