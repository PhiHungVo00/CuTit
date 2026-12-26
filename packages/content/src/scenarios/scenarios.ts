/**
 * Bản gốc kịch bản nhập vai M7, dùng chung cho client và Gateway khi chưa có bản phát hành.
 * targetDialect "all" = dùng phương ngữ người học chọn.
 */
import { getContentSource } from '../source.js';
import { withPublished } from '../withPublished.js';
import scenarioData from '../data/scenarios.json' with { type: 'json' };

export interface RoleplayScenario {
  id: string;
  title: string;
  titleEn: string;
  location: string;
  locationEn: string;
  targetDialect: 'all' | 'north' | 'central' | 'south';
  tasks: string[];
  /** cùng thứ tự với tasks (Gateway chấm theo chỉ số) */
  tasksEn: string[];
  /** GĐ3: kịch bản khép lại unit này của lộ trình (vd. "u1") */
  unit?: string;
  /** false = bản nháp chờ người bản ngữ duyệt (kịch bản M7 cũ không có trường này) */
  reviewed?: boolean;
}

export const ROLEPLAY_SCENARIOS: readonly RoleplayScenario[] = scenarioData as RoleplayScenario[];

// Đặt ở đây (không ở source.ts) để dữ liệu kịch bản không vào gói dữ liệu khóa học.
export const getRoleplayScenarios = (): readonly RoleplayScenario[] => {
  const source = getContentSource();
  return withPublished(ROLEPLAY_SCENARIOS, source.roleplayScenarios, source.deprecatedLearnerIds?.roleplayScenarios);
};
/** Kịch bản nhập vai khép lại một unit của lộ trình. */
export const scenarioForUnit = (unitId: string): RoleplayScenario | undefined => getRoleplayScenarios().find((item) => item.unit === unitId);
