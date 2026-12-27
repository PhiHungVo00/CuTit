/**
 * Dữ liệu tĩnh chép nguyên văn từ `packages/content/src/data/course/unit-*.json`
 * (u0a, u0b, u0c, u0d, u0e, u0f, u0g, u1, u2, u3).
 * Số câu (`questionCount`) tính theo đúng quy tắc của web: bỏ qua thẻ `teach` và `trace`.
 */

export interface CourseLesson {
  id: string;
  title: string;
  titleEn: string;
  questionCount: number;
  roleplay?: string;
}

export interface CourseUnit {
  id: string;
  level: 'A1';
  group?: 'intro';
  title: string;
  titleEn: string;
  hasTestOut: boolean;
  lessons: readonly CourseLesson[];
}

export const COURSE_UNITS: readonly CourseUnit[] = [
  {
    id: 'u0a',
    level: 'A1',
    group: 'intro',
    title: 'Nguyên âm',
    titleEn: 'Vowels',
    hasTestOut: true,
    lessons: [
      { id: 'u0al1', title: 'a và o', titleEn: 'a and o', questionCount: 6 },
      { id: 'u0al2', title: 'ă và â', titleEn: 'ă and â', questionCount: 2 },
      { id: 'u0al3', title: 'e và ê', titleEn: 'e and ê', questionCount: 2 },
      { id: 'u0al4', title: 'i và y', titleEn: 'i and y', questionCount: 2 },
      { id: 'u0al5', title: 'ô và ơ', titleEn: 'ô and ơ', questionCount: 2 },
      { id: 'u0al6', title: 'u và ư', titleEn: 'u and ư', questionCount: 2 },
      { id: 'u0al7', title: 'Tập tô nguyên âm', titleEn: 'Trace the vowels', questionCount: 0 },
    ],
  },
  {
    id: 'u0b',
    level: 'A1',
    group: 'intro',
    title: 'Dấu thanh',
    titleEn: 'Tones',
    hasTestOut: true,
    lessons: [
      { id: 'u0bl1', title: 'Ngang, huyền, sắc', titleEn: 'Level, falling, rising', questionCount: 5 },
      { id: 'u0bl2', title: 'Hỏi, ngã, nặng', titleEn: 'Dipping, broken, heavy', questionCount: 5 },
      { id: 'u0bl3', title: 'la, là, lá, lạ', titleEn: 'la, là, lá, lạ', questionCount: 6 },
      { id: 'u0bl4', title: 'ca, cà, cá, cả', titleEn: 'ca, cà, cá, cả', questionCount: 6 },
      { id: 'u0bl5', title: 'Ôn 6 thanh', titleEn: 'Review: 6 tones', questionCount: 9 },
      { id: 'u0bl6', title: 'Tập tô dấu thanh', titleEn: 'Trace the tone marks', questionCount: 0 },
    ],
  },
  {
    id: 'u0c',
    level: 'A1',
    group: 'intro',
    title: 'Phụ âm',
    titleEn: 'Consonants',
    hasTestOut: true,
    lessons: [
      { id: 'u0cl1', title: 'b, c, k', titleEn: 'b, c, k', questionCount: 9 },
      { id: 'u0cl2', title: 'd, đ, l', titleEn: 'd, đ, l', questionCount: 9 },
      { id: 'u0cl3', title: 'g, gh, h', titleEn: 'g, gh, h', questionCount: 9 },
      { id: 'u0cl4', title: 'm, n, nh', titleEn: 'm, n, nh', questionCount: 9 },
      { id: 'u0cl5', title: 'ng, ngh', titleEn: 'ng, ngh', questionCount: 7 },
      { id: 'u0cl6', title: 'p, ph, t, th', titleEn: 'p, ph, t, th', questionCount: 10 },
      { id: 'u0cl7', title: 'r, s, x', titleEn: 'r, s, x', questionCount: 9 },
      { id: 'u0cl8', title: 'v, gi, kh', titleEn: 'v, gi, kh', questionCount: 9 },
      { id: 'u0cl9', title: 'ch, tr', titleEn: 'ch, tr', questionCount: 7 },
      { id: 'u0cl10', title: 'q, qu', titleEn: 'q, qu', questionCount: 5 },
      { id: 'u0cl11', title: 'Tập tô b đến h', titleEn: 'Trace b to h', questionCount: 0 },
      { id: 'u0cl12', title: 'Tập tô m đến q', titleEn: 'Trace m to q', questionCount: 0 },
    ],
  },
  {
    id: 'u0d',
    level: 'A1',
    group: 'intro',
    title: 'Vần dễ',
    titleEn: 'Simple rhymes',
    hasTestOut: true,
    lessons: [
      { id: 'u0dl1', title: 'an, ăn, ân', titleEn: 'an, ăn, ân', questionCount: 7 },
      { id: 'u0dl2', title: 'on, ôn, ơn', titleEn: 'on, ôn, ơn', questionCount: 7 },
      { id: 'u0dl3', title: 'en, ên, in, un', titleEn: 'en, ên, in, un', questionCount: 9 },
      { id: 'u0dl4', title: 'am, ăm, âm', titleEn: 'am, ăm, âm', questionCount: 7 },
      { id: 'u0dl5', title: 'om, ôm, ơm', titleEn: 'om, ôm, ơm', questionCount: 7 },
      { id: 'u0dl6', title: 'em, êm, im, um', titleEn: 'em, êm, im, um', questionCount: 9 },
      { id: 'u0dl7', title: 'ai, ay, ây', titleEn: 'ai, ay, ây', questionCount: 7 },
      { id: 'u0dl8', title: 'oi, ôi, ơi', titleEn: 'oi, ôi, ơi', questionCount: 7 },
      { id: 'u0dl9', title: 'ui, ưi', titleEn: 'ui, ưi', questionCount: 5 },
      { id: 'u0dl10', title: 'ao, eo', titleEn: 'ao, eo', questionCount: 5 },
      { id: 'u0dl11', title: 'au, âu, êu', titleEn: 'au, âu, êu', questionCount: 7 },
      { id: 'u0dl12', title: 'iu, ưu', titleEn: 'iu, ưu', questionCount: 5 },
      { id: 'u0dl13', title: 'Đọc đoạn', titleEn: 'Reading', questionCount: 1 },
      { id: 'u0dl14', title: 'Chính tả', titleEn: 'Dictation', questionCount: 6 },
    ],
  },
  {
    id: 'u0e',
    level: 'A1',
    group: 'intro',
    title: 'Vần có c, t, p, nh, ch, ng',
    titleEn: 'Rhymes with final stops',
    hasTestOut: true,
    lessons: [
      { id: 'u0el1', title: 'ac, ăc, âc', titleEn: 'ac, ăc, âc', questionCount: 7 },
      { id: 'u0el2', title: 'oc, ôc', titleEn: 'oc, ôc', questionCount: 5 },
      { id: 'u0el3', title: 'uc, ưc', titleEn: 'uc, ưc', questionCount: 5 },
      { id: 'u0el4', title: 'at, ăt, ât', titleEn: 'at, ăt, ât', questionCount: 7 },
      { id: 'u0el5', title: 'ot, ôt, ơt', titleEn: 'ot, ôt, ơt', questionCount: 7 },
      { id: 'u0el6', title: 'et, êt, it', titleEn: 'et, êt, it', questionCount: 7 },
      { id: 'u0el7', title: 'ut, ưt', titleEn: 'ut, ưt', questionCount: 5 },
      { id: 'u0el8', title: 'ap, ăp, âp', titleEn: 'ap, ăp, âp', questionCount: 7 },
      { id: 'u0el9', title: 'op, ôp, ơp', titleEn: 'op, ôp, ơp', questionCount: 7 },
      { id: 'u0el10', title: 'ep, êp, ip, up', titleEn: 'ep, êp, ip, up', questionCount: 9 },
      { id: 'u0el11', title: 'anh, ênh, inh', titleEn: 'anh, ênh, inh', questionCount: 7 },
      { id: 'u0el12', title: 'ach, êch, ich', titleEn: 'ach, êch, ich', questionCount: 7 },
      { id: 'u0el13', title: 'ang, ăng, âng', titleEn: 'ang, ăng, âng', questionCount: 7 },
      { id: 'u0el14', title: 'ong, ông, ung, ưng', titleEn: 'ong, ông, ung, ưng', questionCount: 9 },
      { id: 'u0el15', title: 'Đọc đoạn', titleEn: 'Reading', questionCount: 1 },
      { id: 'u0el16', title: 'Chính tả', titleEn: 'Dictation', questionCount: 6 },
    ],
  },
  {
    id: 'u0f',
    level: 'A1',
    group: 'intro',
    title: 'Vần có nguyên âm đôi',
    titleEn: 'Double-vowel rhymes',
    hasTestOut: true,
    lessons: [
      { id: 'u0fl1', title: 'ia, ua, ưa', titleEn: 'ia, ua, ưa', questionCount: 7 },
      { id: 'u0fl2', title: 'iêc, iên, iêp', titleEn: 'iêc, iên, iêp', questionCount: 7 },
      { id: 'u0fl3', title: 'iêng, iêm, yên', titleEn: 'iêng, iêm, yên', questionCount: 7 },
      { id: 'u0fl4', title: 'iêt, iêu, yêu', titleEn: 'iêt, iêu, yêu', questionCount: 7 },
      { id: 'u0fl5', title: 'uôi, uôm', titleEn: 'uôi, uôm', questionCount: 5 },
      { id: 'u0fl6', title: 'uôc, uôt', titleEn: 'uôc, uôt', questionCount: 5 },
      { id: 'u0fl7', title: 'uôn, uông', titleEn: 'uôn, uông', questionCount: 5 },
      { id: 'u0fl8', title: 'ươi, ươu', titleEn: 'ươi, ươu', questionCount: 5 },
      { id: 'u0fl9', title: 'ươc, ươt', titleEn: 'ươc, ươt', questionCount: 5 },
      { id: 'u0fl10', title: 'ươm, ươp', titleEn: 'ươm, ươp', questionCount: 5 },
      { id: 'u0fl11', title: 'ươn, ương', titleEn: 'ươn, ương', questionCount: 5 },
      { id: 'u0fl12', title: 'Đọc đoạn', titleEn: 'Reading', questionCount: 1 },
      { id: 'u0fl13', title: 'Chính tả', titleEn: 'Dictation', questionCount: 6 },
    ],
  },
  {
    id: 'u0g',
    level: 'A1',
    group: 'intro',
    title: 'Vần có âm đệm',
    titleEn: 'Rhymes with a glide',
    hasTestOut: true,
    lessons: [
      { id: 'u0gl1', title: 'oa, oe', titleEn: 'oa, oe', questionCount: 5 },
      { id: 'u0gl2', title: 'oan, oăn', titleEn: 'oan, oăn', questionCount: 5 },
      { id: 'u0gl3', title: 'oat, oăt', titleEn: 'oat, oăt', questionCount: 5 },
      { id: 'u0gl4', title: 'oai, uê, uy', titleEn: 'oai, uê, uy', questionCount: 7 },
      { id: 'u0gl5', title: 'uân, uât', titleEn: 'uân, uât', questionCount: 5 },
      { id: 'u0gl6', title: 'uyên, uyêt', titleEn: 'uyên, uyêt', questionCount: 5 },
      { id: 'u0gl7', title: 'Đọc đoạn', titleEn: 'Reading', questionCount: 1 },
      { id: 'u0gl8', title: 'Chính tả', titleEn: 'Dictation', questionCount: 6 },
    ],
  },
  {
    id: 'u1',
    level: 'A1',
    title: 'Chào hỏi & xưng hô',
    titleEn: 'Greetings & forms of address',
    hasTestOut: true,
    lessons: [
      { id: 'u1l1', title: 'Xin chào!', titleEn: 'Hello!', questionCount: 8 },
      { id: 'u1l2', title: 'Anh, chị, em', titleEn: 'Older and younger', questionCount: 12 },
      { id: 'u1l3', title: 'Bạn tên là gì?', titleEn: "What's your name?", questionCount: 11 },
      { id: 'u1l4', title: 'Bạn có khỏe không?', titleEn: 'How are you?', questionCount: 12 },
      { id: 'u1l5', title: 'Nhập vai: Hàng xóm', titleEn: 'Role-play: Neighbour', questionCount: 0, roleplay: 'sc5' },
    ],
  },
  {
    id: 'u2',
    level: 'A1',
    title: 'Số đếm & mua bán',
    titleEn: 'Numbers & shopping',
    hasTestOut: true,
    lessons: [
      { id: 'u2l1', title: 'Số từ 1 đến 5', titleEn: 'Numbers 1 to 5', questionCount: 11 },
      { id: 'u2l2', title: 'Số từ 6 đến 10', titleEn: 'Numbers 6 to 10', questionCount: 10 },
      { id: 'u2l3', title: 'Bao nhiêu tiền?', titleEn: 'How much is it?', questionCount: 12 },
      { id: 'u2l4', title: 'Đi chợ', titleEn: 'At the market', questionCount: 12 },
      { id: 'u2l5', title: 'Nhập vai: Mua trái cây', titleEn: 'Role-play: Buying fruit', questionCount: 0, roleplay: 'sc6' },
    ],
  },
  {
    id: 'u3',
    level: 'A1',
    title: 'Gọi món & hỏi đường',
    titleEn: 'Ordering food & asking the way',
    hasTestOut: true,
    lessons: [
      { id: 'u3l1', title: 'Gọi món', titleEn: 'Ordering', questionCount: 12 },
      { id: 'u3l2', title: 'Ngon quá!', titleEn: 'So tasty!', questionCount: 11 },
      { id: 'u3l3', title: 'Ở đâu?', titleEn: 'Where is it?', questionCount: 12 },
      { id: 'u3l4', title: 'Rẽ trái, rẽ phải', titleEn: 'Left and right', questionCount: 12 },
      { id: 'u3l5', title: 'Nhập vai: Ăn trưa', titleEn: 'Role-play: Lunch', questionCount: 0, roleplay: 'sc7' },
    ],
  },
];
