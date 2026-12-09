import { useEffect, useRef } from 'react';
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

function Media({ stream, muted, video }: { stream: MediaStream; muted: boolean; video: boolean }) {
  const v = useRef<HTMLVideoElement>(null);
  const a = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (v.current) v.current.srcObject = stream;
    if (a.current) a.current.srcObject = stream;
  }, [stream]);
  return (
    <>
      {/* âm thanh người khác phát qua <audio>; <video> luôn tắt tiếng để không phát đôi */}
      {!muted && <audio ref={a} autoPlay />}
      {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
      <video ref={v} autoPlay playsInline muted className={video ? 'size-full object-cover' : 'hidden'} />
    </>
  );
}

/** Lưới người trong cuộc gọi. Chỉ nhận dữ liệu (không biết mesh hay sfu). `compact` (gọi thoại 1-1): chỉ còn thẻ tên, Mai chibi lớn do khung cuộc gọi vẽ. */
export function ParticipantGrid({ tiles, compact }: { tiles: Tile[]; compact?: boolean }) {
  const t = useCT();
  return (
    <ul aria-label={t('call.people')} className={compact ? 'm-0 flex list-none flex-wrap justify-center gap-2 p-0' : 'm-0 grid min-h-0 w-full flex-1 list-none grid-cols-2 gap-2 overflow-auto p-2'}>
      {tiles.map((x) => (
        <li key={x.userId} aria-label={x.name} className={compact ? 'rounded-full bg-surface px-3 py-1 text-sm font-bold text-ink' : 'relative flex aspect-[3/4] items-center justify-center overflow-hidden rounded-2xl border border-line-strong bg-surface-2'}>
          {x.stream && <Media stream={x.stream} muted={!!x.self} video={!!x.videoOn} />}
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
