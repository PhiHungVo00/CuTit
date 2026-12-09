import { memo } from 'react';
import type { RelationCategory } from '@vietlearning/content';
import { ChoiceGroup } from './ChoiceGroup';
import { useT } from '../../i18n';
import {
  AGE_STEPS,
  CONTEXT_STEPS,
  PARTNER_GENDERS,
  RELATIONS,
  USER_GENDERS,
  type AgeStep,
  type ContextStep,
  type Gender,
  type PartnerGender
} from './options';


interface ControlPanelProps {
  relation: RelationCategory;
  ageStep: AgeStep;
  contextStep: ContextStep;
  userGender: Gender;
  partnerGender: PartnerGender;
  isReversed: boolean;
  setRelation: (v: RelationCategory) => void;
  setAgeStep: (v: AgeStep) => void;
  setContextStep: (v: ContextStep) => void;
  setUserGender: (v: Gender) => void;
  setPartnerGender: (v: PartnerGender) => void;
  toggleReversed: () => void;
}

/** Bàn điều khiển ngữ cảnh xưng hô: quan hệ, tuổi, bối cảnh, giới tính, chiều nói. */
export const ControlPanel = memo(function ControlPanel(p: ControlPanelProps) {
  const t = useT();
  const relationChoices = RELATIONS.map((r) => ({
    id: r.id,
    label: t(`relation.${r.id}`)
  }));
  const ageChoices = AGE_STEPS.map((a) => ({ id: a, label: t(`age.${a}`) }));
  const contextChoices = CONTEXT_STEPS.map((c) => ({ id: c, label: t(`context.${c}`) }));
  const userGenders = USER_GENDERS.map((g) => ({ id: g, label: t(`gender.${g}`) }));
  const partnerGenders = PARTNER_GENDERS.map((g) => ({ id: g, label: t(`gender.${g}`) }));
  return (
    <section aria-labelledby="ct-controls-title" className="card ex">
      <h2 id="ct-controls-title">{t('controls')}</h2>

      <ChoiceGroup label={t('relationLabel')} value={p.relation} options={relationChoices} onChange={p.setRelation} columns={2} />

      <ChoiceGroup
        label={t('ageLabel')}
        value={p.ageStep}
        options={ageChoices}
        onChange={p.setAgeStep}
        columns={2}
        hint={t(`age.${p.ageStep}.desc`)}
      />

      <ChoiceGroup
        label={t('contextLabel')}
        value={p.contextStep}
        options={contextChoices}
        onChange={p.setContextStep}
        hint={t(`context.${p.contextStep}.desc`)}
      />

      <div className="ex" style={{ borderTop: '1px dashed var(--line)', paddingTop: 12 }}>
        <ChoiceGroup
          label={t('me', { role: p.isReversed ? t('listener') : t('speaker') })}
          value={p.userGender}
          options={userGenders}
          onChange={p.setUserGender}
        />
        <ChoiceGroup
          label={t('them', { role: p.isReversed ? t('speaker') : t('listener') })}
          value={p.partnerGender}
          options={partnerGenders}
          onChange={p.setPartnerGender}
        />

        <div className="chips" style={{ gridTemplateColumns: '1fr' }}>
          <button type="button" className="quiet" aria-pressed={p.isReversed} onClick={p.toggleReversed}>
            {p.isReversed ? t('theyTalk') : t('iTalk')}
          </button>
        </div>
      </div>
    </section>
  );
});
