import { CU_CAST, CuIcon } from '@vietlearning/ui/cu';
import { useT } from '../i18n';

/** Cu Tít chibi toàn thân của prototype (cùng bộ với Bà Năm, Mai) cho các màn kết quả. */
export function CuCast({ pose, size }: { pose: 'happy' | 'coach'; size: number }) {
  const t = useT();
  return <img className="cast" src={CU_CAST[pose]} alt={t(pose === 'happy' ? 'mascotCelebrate' : 'mascotCheer')} width={size} height={Math.round(size * 1.1)} decoding="async" />;
}

/** Cảnh nền chỉ để trang trí. Tư thế ở màn tổng kết giữ nguyên mô tả cho trình đọc. */
export function LessonScene({ pose }: { pose?: 'happy' | 'coach' }) {
  const wave = <img className="cast" src={CU_CAST.wave} alt="" />;
  return (
    <div className="ct-scene">
      <CuIcon id="home-scene" viewBox="0 0 260 168" />
      <span className={pose === 'happy' ? 'ct-flight' : undefined}>
        {pose ? <CuCast pose={pose} size={103} /> : wave}
        {pose === 'happy' && wave}
      </span>
      {pose === 'happy' && <><i aria-hidden="true">✦</i><i aria-hidden="true">✧</i></>}
    </div>
  );
}
