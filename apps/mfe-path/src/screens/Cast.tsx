import { CU_CAST } from '@vietlearning/ui/cu';
import { useT } from '../i18n';

/** Cu Tít chibi toàn thân của prototype (cùng bộ với Bà Năm, Mai) cho các màn kết quả. */
export function CuCast({ pose, size }: { pose: 'happy' | 'coach'; size: number }) {
  const t = useT();
  return <img className="cast" src={CU_CAST[pose]} alt={t(pose === 'happy' ? 'mascotCelebrate' : 'mascotCheer')} width={size} height={Math.round(size * 1.1)} decoding="async" />;
}
