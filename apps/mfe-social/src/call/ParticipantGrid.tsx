import { useEffect, useRef } from 'react';
import { usePipCorner } from '@vietlearning/ui/cu';
import { useCT } from './i18n';

export interface Tile {
  userId: string;
  name: string;
  self?: boolean;
  stream?: MediaStream | null;
  /** có hình để vẽ (camera đang bật) */
  videoOn?: boolean;
  /** chữ trạng thái (vd. "Mạng của Lan không ổn") */
  status?: string;
}

function Media({ stream, video }: { stream: MediaStream; video: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (v.current) v.current.srcObject = stream;
  }, [stream]);
  // eslint-disable-next-line jsx-a11y/media-has-caption
  return <video ref={v} autoPlay playsInline muted className={video ? 'size-full object-cover' : 'hidden'} />;
}

function Sink({ stream }: { stream: MediaStream }) {
  const a = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (a.current) a.current.srcObject = stream;
  }, [stream]);
  return <audio ref={a} autoPlay />;
}

/**
 * Tiếng người khác phát qua <audio> (thẻ <video> luôn tắt tiếng để không phát đôi). Đặt ngoài bố cục để đổi giữa khung gọi thoại
 * và khung gọi video không tạo lại thẻ <audio> (tạo lại có thể ngắt tiếng hoặc bị điện thoại chặn tự phát).
 */
export function CallAudio({ tiles }: { tiles: Tile[] }) {
  return <>{tiles.map((x) => !x.self && x.stream && <Sink key={x.userId} stream={x.stream} />)}</>;
}

/**
 * Gọi video toàn màn hình: 1-1 ⇒ hình người kia phủ màn, hình mình là ô nhỏ kéo được ở góc; chỉ có mình ⇒ hình mình phủ màn;
 * nhóm ⇒ lưới 2 cột phủ màn, mỗi ô có tên.
 */
export function VideoGrid({ tiles }: { tiles: Tile[] }) {
  const t = useCT();
  const pip = usePipCorner();
  const one = tiles.length <= 2;
  const ordered = one ? [...tiles].sort((a, b) => Number(!!a.self) - Number(!!b.self)) : tiles;
  return (
    <ul aria-label={t('call.people')} className={one ? 'vone' : 'vgrid'}>
      {ordered.map((x, i) => {
        const small = one && i > 0;
        return (
          <li key={x.userId} aria-label={x.name} {...(small ? pip : { className: one ? 'vmain' : undefined })}>
            {x.stream && <Media stream={x.stream} video={!!x.videoOn} />}
            {!x.videoOn && (
              <>
                <span aria-hidden="true" className="vini">
                  {x.name.slice(0, 1).toUpperCase()}
                </span>
                {!small && <span>{t('call.audioOnlyTile')}</span>}
              </>
            )}
            {(!one || x.status) && (
              <span className="vname">
                {!one && x.name}
                {x.status && <span role="status">{!one && ' · '}{x.status}</span>}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Lưới người trong cuộc gọi. Chỉ nhận dữ liệu (không biết mesh hay sfu). `compact` (gọi thoại 1-1): chỉ còn thẻ tên, Mai chibi lớn do khung cuộc gọi vẽ. */
export function ParticipantGrid({ tiles, compact }: { tiles: Tile[]; compact?: boolean }) {
  const t = useCT();
  return (
    <ul aria-label={t('call.people')} className={compact ? 'sr-only' : 'm-0 grid min-h-0 w-full flex-1 list-none grid-cols-2 gap-2 overflow-auto p-2'}>
      {tiles.map((x) => (
        <li key={x.userId} aria-label={x.name} className={compact ? 'rounded-full bg-surface px-3 py-1 text-sm font-bold text-ink' : 'relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-2xl border border-line-strong bg-surface-2'}>
          {x.stream && <Media stream={x.stream} video={!!x.videoOn} />}
          {compact ? (
            <>
              <span>{x.name}</span>
              {x.status && (
                <span role="status" className="ml-2 text-xs font-normal text-ink-soft">
                  {x.status}
                </span>
              )}
            </>
          ) : (
            <>
              {!x.videoOn && (
                <div className="flex flex-col items-center gap-1 text-ink">
                  <span aria-hidden="true" className="flex size-16 items-center justify-center rounded-full bg-surface text-2xl font-black">
                    {x.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="text-xs text-ink-soft">{t('call.audioOnlyTile')}</span>
                </div>
              )}
              <div className="absolute inset-x-0 bottom-0 bg-surface/90 px-2 py-1 text-sm font-bold text-ink">
                <span className="block truncate">{x.name}</span>
                {x.status && (
                  <span role="status" className="block truncate text-xs font-normal text-ink-soft">
                    {x.status}
                  </span>
                )}
              </div>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
