import { memo } from 'react';
import { CU_CAST } from '@vietlearning/ui/cu';
import { useT } from '../i18n';

export interface CuTitWisdomCardProps {
  wisdom: string;
  explanation: string;
  relationName: string;
}

/** Thẻ "Bé Cu Tít mách nước": ca dao/tục ngữ + giải thích văn hóa. Màu lấy từ design tokens. */
export const CuTitWisdomCard = memo(function CuTitWisdomCard({ wisdom, explanation, relationName }: CuTitWisdomCardProps) {
  const t = useT();
  return (
    <section aria-labelledby="ct-wisdom-title" className="card" style={{ marginTop: 14 }}>
      <div className="replies" style={{ flexWrap: 'nowrap', alignItems: 'center', gap: 12 }}>
        <img className="cast" src={CU_CAST.coach} alt={t('cutitAlt')} width={60} height={60} style={{ flex: '0 0 60px' }} />
        <div>
          <h2 id="ct-wisdom-title" style={{ fontSize: 20 }}>
            {t('wisdomTitle')}
          </h2>
          <p className="caption" style={{ fontSize: 13 }}>
            {t('rule')} <b>{relationName}</b>
          </p>
        </div>
      </div>

      <blockquote className="quote" style={{ marginInline: 0 }}>
        <b className="eyebrow" style={{ fontSize: 10 }}>{t('oldSaying')}</b>
        <p lang="vi" style={{ fontStyle: 'italic', fontWeight: 600 }}>“{wisdom}”</p>
      </blockquote>

      <p style={{ marginTop: 12, fontSize: 14, color: 'var(--muted)' }}>
        <b style={{ color: 'var(--ink)' }}>{t('meaning')}</b>
        {explanation}
      </p>
    </section>
  );
});
