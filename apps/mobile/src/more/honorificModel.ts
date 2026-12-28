/**
 * Thuật toán A6 (HonorificInterpreter) và hook `useHonorificPlayground`
 * port nguyên văn từ `packages/content/src/honorifics/HonorificInterpreter.ts`
 * và `apps/mfe-knowledge/src/components/honorific/useHonorificPlayground.ts`.
 */
import { useCallback, useMemo, useState } from 'react';
import {
  HonorificInterpreter, getHonorificPairs,
  type FormalityLevel, type HonorificPairItem, type RelationCategory,
} from '../../../../packages/content/src/honorifics/HonorificInterpreter';
export { GENERATION_GAP, HonorificInterpreter } from '../../../../packages/content/src/honorifics/HonorificInterpreter';

export type AgeStep = 0 | 1 | 2 | 3;
export type ContextStep = 0 | 1 | 2;
export type Gender = 'male' | 'female';
export type PartnerGender = Gender | 'neutral';

export interface HonorificPreset {
  relation: RelationCategory;
  age: AgeStep;
  ctx: ContextStep;
  partner: PartnerGender;
  pairId?: string;
}

export const AGE_STEPS: AgeStep[] = [0, 1, 2, 3];
export const CONTEXT_STEPS: ContextStep[] = [0, 1, 2];
export const RELATIONS: { id: RelationCategory }[] = [
  { id: 'kin' },
  { id: 'social' },
  { id: 'traditional' },
  { id: 'teacher_student' },
  { id: 'work' },
];
export const USER_GENDERS: Gender[] = ['male', 'female'];
export const PARTNER_GENDERS: PartnerGender[] = ['male', 'female', 'neutral'];
export const SPEEDS = [0.8, 1.0, 1.2] as const;

export const HONORIFIC_LABELS = {
  relation: {
    kin: 'Gia tộc & họ hàng',
    social: 'Xã hội & đời sống',
    traditional: 'Sân đình & tín ngưỡng',
    teacher_student: 'Thầy trò',
    work: 'Công việc & đoàn thể',
    civic: 'Công sở',
    stranger: 'Người lạ',
  } as Record<RelationCategory, string>,
  age: ['Bề trên', 'Lớn hơn', 'Ngang hàng', 'Nhỏ hơn'] as const,
  ageDesc: [
    'Bậc cha chú, cao niên (+15 ~ 60 tuổi)',
    'Anh/chị tiền bối (+3 ~ 8 tuổi)',
    'Đồng niên, bạn bè (±2 tuổi)',
    'Em út, hậu bối (-3 ~ 20 tuổi)',
  ] as const,
  context: ['Trang trọng', 'Lịch sự', 'Thân mật'] as const,
  contextDesc: [
    'Đình làng, việc họ, lễ hội, nghi lễ',
    'Phố phường, công sở, trường lớp',
    'Láng giềng, gia đình sum họp, tri kỷ',
  ] as const,
  gender: {
    male: 'Nam',
    female: 'Nữ',
    neutral: 'Chung',
  } as Record<PartnerGender, string>,
};

const FORMALITY: Record<ContextStep, FormalityLevel> = {
  0: 'formal',
  1: 'polite',
  2: 'intimate',
};

function agesFor(
  step: AgeStep,
  relation: RelationCategory,
): { user: number; partner: number } {
  switch (step) {
    case 0:
      return { user: 20, partner: relation === 'traditional' ? 75 : 55 };
    case 1:
      return { user: 20, partner: 26 };
    case 2:
      return { user: 22, partner: 22 };
    case 3:
      return { user: 28, partner: 16 };
  }
}

export function toUiRelation(r: RelationCategory): RelationCategory {
  if (r === 'civic') return 'work';
  if (r === 'stranger') return 'social';
  return r;
}

function ageStepFromPair(pair: HonorificPairItem): AgeStep {
  const diff = pair.listenerAge - pair.speakerAge;
  if (diff > 10) return 0;
  if (diff > 2) return 1;
  if (diff >= -2) return 2;
  return 3;
}

function contextStepFromPair(pair: HonorificPairItem): ContextStep {
  const t = pair.contextLevelText;
  if (t.includes('đình làng') || t.startsWith('Trang trọng')) return 0;
  if (t.includes('Thân mật') || t.includes('Ruột thịt')) return 2;
  return 1;
}

export function useHonorificPlayground(initial?: HonorificPreset, pairs: readonly HonorificPairItem[] = getHonorificPairs()) {
  const [ageStep, setAgeStepRaw] = useState<AgeStep>(initial?.age ?? 0);
  const [contextStep, setContextStepRaw] = useState<ContextStep>(
    initial?.ctx ?? 0,
  );
  const [relation, setRelationRaw] = useState<RelationCategory>(
    initial?.relation ?? 'kin',
  );
  const [userGender, setUserGenderRaw] = useState<Gender>('male');
  const [partnerGender, setPartnerGenderRaw] = useState<PartnerGender>(
    initial?.partner ?? 'male',
  );
  const [isReversed, setIsReversedRaw] = useState(false);
  // Keep only the selected ID. A published edit resolves to the new value;
  // a deprecated ID cannot keep displaying a stale pair object.
  const [explicitId, setExplicitId] = useState(initial?.pairId ?? null);
  const explicitPair = pairs.find(pair => pair.id === explicitId) ?? null;

  const manual = useCallback(
    <T,>(setter: (v: T) => void) =>
      (v: T) => {
        setExplicitId(null);
        setter(v);
      },
    [],
  );

  const setters = useMemo(
    () => ({
      setAgeStep: manual(setAgeStepRaw),
      setContextStep: manual(setContextStepRaw),
      setRelation: manual(setRelationRaw),
      setUserGender: manual(setUserGenderRaw),
      setPartnerGender: manual(setPartnerGenderRaw),
      toggleReversed: () => {
        setExplicitId(null);
        setIsReversedRaw(r => !r);
      },
    }),
    [manual],
  );

  const result = useMemo(() => {
    const { user, partner } = agesFor(ageStep, relation);
    const ctx = isReversed
      ? {
          speakerAge: partner,
          listenerAge: user,
          speakerGender: (partnerGender === 'female' ? 'female' : 'male') as Gender,
          listenerGender: userGender as PartnerGender,
        }
      : {
          speakerAge: user,
          listenerAge: partner,
          speakerGender: userGender,
          listenerGender: partnerGender,
        };

    return new HonorificInterpreter(pairs).interpret({
      ...ctx,
      relation: explicitPair?.relation ?? relation,
      formality: FORMALITY[contextStep],
      pairId: explicitPair?.id,
    });
  }, [
    ageStep,
    contextStep,
    relation,
    userGender,
    partnerGender,
    isReversed,
    explicitPair,
    pairs,
  ]);

  const applyPair = useCallback(
    (pair: HonorificPairItem, listenerGender?: PartnerGender) => {
      setExplicitId(pair.id);
      setRelationRaw(toUiRelation(pair.relation));
      setAgeStepRaw(ageStepFromPair(pair));
      setContextStepRaw(contextStepFromPair(pair));
      const partner = listenerGender ?? pair.listenerGender;
      if (partner) setPartnerGenderRaw(partner);
      if (pair.speakerGender) setUserGenderRaw(pair.speakerGender);
      setIsReversedRaw(false);
    },
    [],
  );

  return {
    state: {
      ageStep,
      contextStep,
      relation,
      userGender,
      partnerGender,
      isReversed,
      explicitPair,
    },
    ...setters,
    applyPair,
    result,
  };
}
