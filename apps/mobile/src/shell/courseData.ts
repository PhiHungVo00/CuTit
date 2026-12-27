/**
 * Dữ liệu tĩnh chép nguyên văn từ `packages/content/src/data/course/unit-*.json`
 * (u0a, u0b, u0c, u0d, u0e, u0f, u0g, u1, u2, u3).
 * Số câu (`questionCount`) tính theo đúng quy tắc của web: bỏ qua thẻ `teach` và `trace`.
 */

export interface CourseLesson {
  id: string;
  title: string;
  questionCount: number;
  roleplay?: string;
}

export interface CourseUnit {
  id: string;
  level: 'A1';
  group?: 'intro';
  title: string;
  hasTestOut: boolean;
  lessons: readonly CourseLesson[];
}

export const COURSE_UNITS: readonly CourseUnit[] = [
  {
    id: 'u0a',
    level: 'A1',
    group: 'intro',
    title: 'Nguyên âm',
    hasTestOut: true,
    lessons: [
      { id: 'u0al1', title: 'a và o', questionCount: 6 },
      { id: 'u0al2', title: 'ă và â', questionCount: 2 },
      { id: 'u0al3', title: 'e và ê', questionCount: 2 },
      { id: 'u0al4', title: 'i và y', questionCount: 2 },
      { id: 'u0al5', title: 'ô và ơ', questionCount: 2 },
      { id: 'u0al6', title: 'u và ư', questionCount: 2 },
      { id: 'u0al7', title: 'Tập tô nguyên âm', questionCount: 0 },
    ],
  },
  {
    id: 'u0b',
    level: 'A1',
    group: 'intro',
    title: 'Dấu thanh',
    hasTestOut: true,
    lessons: [
      { id: 'u0bl1', title: 'Ngang, huyền, sắc', questionCount: 5 },
      { id: 'u0bl2', title: 'Hỏi, ngã, nặng', questionCount: 5 },
      { id: 'u0bl3', title: 'la, là, lá, lạ', questionCount: 6 },
      { id: 'u0bl4', title: 'ca, cà, cá, cả', questionCount: 6 },
      { id: 'u0bl5', title: 'Ôn 6 thanh', questionCount: 9 },
      { id: 'u0bl6', title: 'Tập tô dấu thanh', questionCount: 0 },
    ],
  },
  {
    id: 'u0c',
    level: 'A1',
    group: 'intro',
    title: 'Phụ âm',
    hasTestOut: true,
    lessons: [
      { id: 'u0cl1', title: 'b, c, k', questionCount: 9 },
      { id: 'u0cl2', title: 'd, đ, l', questionCount: 9 },
      { id: 'u0cl3', title: 'g, gh, h', questionCount: 9 },
      { id: 'u0cl4', title: 'm, n, nh', questionCount: 9 },
      { id: 'u0cl5', title: 'ng, ngh', questionCount: 7 },
      { id: 'u0cl6', title: 'p, ph, t, th', questionCount: 10 },
      { id: 'u0cl7', title: 'r, s, x', questionCount: 9 },
      { id: 'u0cl8', title: 'v, gi, kh', questionCount: 9 },
      { id: 'u0cl9', title: 'ch, tr', questionCount: 7 },
      { id: 'u0cl10', title: 'q, qu', questionCount: 5 },
      { id: 'u0cl11', title: 'Tập tô b đến h', questionCount: 0 },
      { id: 'u0cl12', title: 'Tập tô m đến q', questionCount: 0 },
    ],
  },
  {
    id: 'u0d',
    level: 'A1',
    group: 'intro',
    title: 'Vần dễ',
    hasTestOut: true,
    lessons: [
      { id: 'u0dl1', title: 'an, ăn, ân', questionCount: 7 },
      { id: 'u0dl2', title: 'on, ôn, ơn', questionCount: 7 },
      { id: 'u0dl3', title: 'en, ên, in, un', questionCount: 9 },
      { id: 'u0dl4', title: 'am, ăm, âm', questionCount: 7 },
      { id: 'u0dl5', title: 'om, ôm, ơm', questionCount: 7 },
      { id: 'u0dl6', title: 'em, êm, im, um', questionCount: 9 },
      { id: 'u0dl7', title: 'ai, ay, ây', questionCount: 7 },
      { id: 'u0dl8', title: 'oi, ôi, ơi', questionCount: 7 },
      { id: 'u0dl9', title: 'ui, ưi', questionCount: 5 },
      { id: 'u0dl10', title: 'ao, eo', questionCount: 5 },
      { id: 'u0dl11', title: 'au, âu, êu', questionCount: 7 },
      { id: 'u0dl12', title: 'iu, ưu', questionCount: 5 },
      { id: 'u0dl13', title: 'Đọc đoạn', questionCount: 1 },
      { id: 'u0dl14', title: 'Chính tả', questionCount: 6 },
    ],
  },
  {
    id: 'u0e',
    level: 'A1',
    group: 'intro',
    title: 'Vần có c, t, p, nh, ch, ng',
    hasTestOut: true,
    lessons: [
      { id: 'u0el1', title: 'ac, ăc, âc', questionCount: 7 },
      { id: 'u0el2', title: 'oc, ôc', questionCount: 5 },
      { id: 'u0el3', title: 'uc, ưc', questionCount: 5 },
      { id: 'u0el4', title: 'at, ăt, ât', questionCount: 7 },
      { id: 'u0el5', title: 'ot, ôt, ơt', questionCount: 7 },
      { id: 'u0el6', title: 'et, êt, it', questionCount: 7 },
      { id: 'u0el7', title: 'ut, ưt', questionCount: 5 },
      { id: 'u0el8', title: 'ap, ăp, âp', questionCount: 7 },
      { id: 'u0el9', title: 'op, ôp, ơp', questionCount: 7 },
      { id: 'u0el10', title: 'ep, êp, ip, up', questionCount: 9 },
      { id: 'u0el11', title: 'anh, ênh, inh', questionCount: 7 },
      { id: 'u0el12', title: 'ach, êch, ich', questionCount: 7 },
      { id: 'u0el13', title: 'ang, ăng, âng', questionCount: 7 },
      { id: 'u0el14', title: 'ong, ông, ung, ưng', questionCount: 9 },
      { id: 'u0el15', title: 'Đọc đoạn', questionCount: 1 },
      { id: 'u0el16', title: 'Chính tả', questionCount: 6 },
    ],
  },
  {
    id: 'u0f',
    level: 'A1',
    group: 'intro',
    title: 'Vần có nguyên âm đôi',
    hasTestOut: true,
    lessons: [
      { id: 'u0fl1', title: 'ia, ua, ưa', questionCount: 7 },
      { id: 'u0fl2', title: 'iêc, iên, iêp', questionCount: 7 },
      { id: 'u0fl3', title: 'iêng, iêm, yên', questionCount: 7 },
      { id: 'u0fl4', title: 'iêt, iêu, yêu', questionCount: 7 },
      { id: 'u0fl5', title: 'uôi, uôm', questionCount: 5 },
      { id: 'u0fl6', title: 'uôc, uôt', questionCount: 5 },
      { id: 'u0fl7', title: 'uôn, uông', questionCount: 5 },
      { id: 'u0fl8', title: 'ươi, ươu', questionCount: 5 },
      { id: 'u0fl9', title: 'ươc, ươt', questionCount: 5 },
      { id: 'u0fl10', title: 'ươm, ươp', questionCount: 5 },
      { id: 'u0fl11', title: 'ươn, ương', questionCount: 5 },
      { id: 'u0fl12', title: 'Đọc đoạn', questionCount: 1 },
      { id: 'u0fl13', title: 'Chính tả', questionCount: 6 },
    ],
  },
  {
    id: 'u0g',
    level: 'A1',
    group: 'intro',
    title: 'Vần có âm đệm',
    hasTestOut: true,
    lessons: [
      { id: 'u0gl1', title: 'oa, oe', questionCount: 5 },
      { id: 'u0gl2', title: 'oan, oăn', questionCount: 5 },
      { id: 'u0gl3', title: 'oat, oăt', questionCount: 5 },
      { id: 'u0gl4', title: 'oai, uê, uy', questionCount: 7 },
      { id: 'u0gl5', title: 'uân, uât', questionCount: 5 },
      { id: 'u0gl6', title: 'uyên, uyêt', questionCount: 5 },
      { id: 'u0gl7', title: 'Đọc đoạn', questionCount: 1 },
      { id: 'u0gl8', title: 'Chính tả', questionCount: 6 },
    ],
  },
  {
    id: 'u1',
    level: 'A1',
    title: 'Chào hỏi & xưng hô',
    hasTestOut: true,
    lessons: [
      { id: 'u1l1', title: 'Xin chào!', questionCount: 8 },
      { id: 'u1l2', title: 'Anh, chị, em', questionCount: 12 },
      { id: 'u1l3', title: 'Bạn tên là gì?', questionCount: 11 },
      { id: 'u1l4', title: 'Bạn có khỏe không?', questionCount: 12 },
      { id: 'u1l5', title: 'Nhập vai: Hàng xóm', questionCount: 0, roleplay: 'sc5' },
    ],
  },
  {
    id: 'u2',
    level: 'A1',
    title: 'Số đếm & mua bán',
    hasTestOut: true,
    lessons: [
      { id: 'u2l1', title: 'Số từ 1 đến 5', questionCount: 11 },
      { id: 'u2l2', title: 'Số từ 6 đến 10', questionCount: 10 },
      { id: 'u2l3', title: 'Bao nhiêu tiền?', questionCount: 12 },
      { id: 'u2l4', title: 'Đi chợ', questionCount: 12 },
      { id: 'u2l5', title: 'Nhập vai: Mua trái cây', questionCount: 0, roleplay: 'sc6' },
    ],
  },
  {
    id: 'u3',
    level: 'A1',
    title: 'Gọi món & hỏi đường',
    hasTestOut: true,
    lessons: [
      { id: 'u3l1', title: 'Gọi món', questionCount: 12 },
      { id: 'u3l2', title: 'Ngon quá!', questionCount: 11 },
      { id: 'u3l3', title: 'Ở đâu?', questionCount: 12 },
      { id: 'u3l4', title: 'Rẽ trái, rẽ phải', questionCount: 12 },
      { id: 'u3l5', title: 'Nhập vai: Ăn trưa', questionCount: 0, roleplay: 'sc7' },
    ],
  },
];
