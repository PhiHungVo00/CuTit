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
    <section aria-labelledby="ct-wisdom-title" className="card ex [contain-intrinsic-size:auto_520px] [content-visibility:auto]">
      <div className="ex-head" style={{ justifyContent: 'flex-start', flexWrap: 'nowrap', gap: 10 }}>
        <img className="cast" src={CU_CAST.think} alt="Bé Cu Tít" width={56} height={62} decoding="async" />
        <div>
          <h2 id="ct-wisdom-title">{t('wisdomTitle')}</h2>
          <p className="caption">
            {t('rule')} <b>{relationName}</b>
          </p>
        </div>
      </div>
      <blockquote className="feedback" style={{ margin: 0 }}>
        <p className="eyebrow">{t('oldSaying')}</p>
        <strong>“{wisdom}”</strong>
      </blockquote>
      <p>
        <b>{t('meaning')}</b>
        {explanation}
      </p>
    </section>
  );
});
