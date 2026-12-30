import { useCallback, useMemo, useState } from 'react';
import {
  HONORIFIC_PAIRS_20,
  HonorificInterpreter,
  type FormalityLevel,
  type HonorificPairItem,
  type RelationCategory
} from '@vietlearning/content';
import type { AgeStep, ContextStep, Gender, PartnerGender } from './options';

export interface HonorificPreset {
  relation: RelationCategory;
  age: AgeStep;
  ctx: ContextStep;
  partner: PartnerGender;
  /** Cặp chuẩn trong Bảng 20 cặp khi thanh trượt không tả được người đối diện (vd. Bà: chỉ có cặp ông bà, thanh trượt ra Cụ) */
  pairId?: string;
}

const FORMALITY: Record<ContextStep, FormalityLevel> = { 0: 'formal', 1: 'polite', 2: 'intimate' };

function agesFor(step: AgeStep, relation: RelationCategory): { user: number; partner: number } {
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

/**
 * Quan hệ hiển thị trên bàn điều khiển. Dữ liệu có cả 'work' (công sở) và 'civic' (đoàn thể, đình làng);
 * thuật toán phân biệt hai loại nhưng giao diện gộp chung một nút "Công việc & đoàn thể".
 * 'stranger' được thuật toán xử lý như 'social'.
 */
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
  // 'đình làng', không phải 'đình': "Thân mật gia đình" cũng chứa chữ 'đình' nhưng là thân mật
  if (t.includes('đình làng') || t.startsWith('Trang trọng')) return 0;
  if (t.includes('Thân mật') || t.includes('Ruột thịt')) return 2;
  return 1;
}

/**
 * Toàn bộ state + logic của bàn điều khiển xưng hô (Thuật toán A6), tách khỏi giao diện
 * để các component chỉ lo hiển thị và có thể test logic riêng.
 */
export function useHonorificPlayground(initial?: HonorificPreset, pairs: readonly HonorificPairItem[] = HONORIFIC_PAIRS_20) {
  const [ageStep, setAgeStepRaw] = useState<AgeStep>(initial?.age ?? 0);
  const [contextStep, setContextStepRaw] = useState<ContextStep>(initial?.ctx ?? 0);
  const [relation, setRelationRaw] = useState<RelationCategory>(initial?.relation ?? 'kin');
  const [userGender, setUserGenderRaw] = useState<Gender>('male');
  const [partnerGender, setPartnerGenderRaw] = useState<PartnerGender>(initial?.partner ?? 'male');
  const [isReversed, setIsReversedRaw] = useState(false);
  const [explicitId, setExplicitId] = useState(initial?.pairId ?? null);
  const explicitPair = pairs.find((pair) => pair.id === explicitId) ?? null;

  // Mọi thay đổi thủ công trên bàn điều khiển đều bỏ cặp đã chọn từ Bảng 20 cặp
  const manual = useCallback(<T,>(setter: (v: T) => void) => (v: T) => {
    setExplicitId(null);
    setter(v);
  }, []);

  const setters = useMemo(
    () => ({
      setAgeStep: manual(setAgeStepRaw),
      setContextStep: manual(setContextStepRaw),
      setRelation: manual(setRelationRaw),
      setUserGender: manual(setUserGenderRaw),
      setPartnerGender: manual(setPartnerGenderRaw),
      toggleReversed: () => {
        setExplicitId(null);
        setIsReversedRaw((r) => !r);
      }
    }),
    [manual]
  );

  const result = useMemo(() => {
    const { user, partner } = agesFor(ageStep, relation);
    const ctx = isReversed
      ? {
          speakerAge: partner,
          listenerAge: user,
          speakerGender: (partnerGender === 'female' ? 'female' : 'male') as Gender,
          listenerGender: userGender as PartnerGender
        }
      : { speakerAge: user, listenerAge: partner, speakerGender: userGender, listenerGender: partnerGender };

    return new HonorificInterpreter(pairs).interpret({
      ...ctx,
      relation: explicitPair?.relation ?? relation,
      formality: FORMALITY[contextStep],
      pairId: explicitPair?.id
    });
  }, [ageStep, contextStep, relation, userGender, partnerGender, isReversed, explicitPair, pairs]);

  /** Áp dụng một cặp từ Bảng 20 cặp lên bàn điều khiển. */
  const applyPair = useCallback((pair: HonorificPairItem, listenerGender?: PartnerGender) => {
    setExplicitId(pair.id);
    // Thuật toán vẫn dùng đúng pair.relation (qua explicitPair); giao diện đánh dấu nhóm tương ứng
    setRelationRaw(toUiRelation(pair.relation));
    setAgeStepRaw(ageStepFromPair(pair));
    setContextStepRaw(contextStepFromPair(pair));
    const partner = listenerGender ?? pair.listenerGender;
    if (partner) setPartnerGenderRaw(partner);
    if (pair.speakerGender) setUserGenderRaw(pair.speakerGender);
    setIsReversedRaw(false);
  }, []);

  return {
    state: { ageStep, contextStep, relation, userGender, partnerGender, isReversed, explicitPair },
    ...setters,
    applyPair,
    result
  };
}
