import { ImportProposalSchema } from '@vietlearning/contracts/api/content-import';
import { proposalRows } from '../dist/services/content/import/ai.js';
import { previewContentRows } from '../dist/services/content/import/pipeline.js';
import { hasValidSentenceOrder } from '../dist/services/content/import/table.js';

const vocabulary = [['xin chào', 'hello'], ['cảm ơn', 'thank you'], ['tạm biệt', 'goodbye'], ['tên', 'name']];
const sentencePatterns = ['Tôi tên là Lan.', 'Bạn tên là gì?', 'Rất vui được gặp bạn.'];
export const importSmokeCases = {
  vocabulary: `Bài 3: Chào hỏi
Từ mới: ${vocabulary.map(([vi, en]) => `${vi} (${en})`).join(', ')}.
Mẫu câu: ${sentencePatterns.join(' ')}
Hội thoại: A: Xin chào! Tôi tên là Lan. B: Chào Lan, tôi là Nam. Rất vui được gặp bạn.`,
  lesson: `Mã unit: u1
Bài học: Giới thiệu bản thân (Introduce yourself)
Từ mới: tên (name).
Mẫu câu: Tôi tên là Lan. (My name is Lan.)
Bài tập: Chọn nghĩa tiếng Anh của từ “tên”; xếp lại câu “Tôi tên là Lan.”`,
};

// Kho thử có unit u1 và chưa có từ hoặc câu nào. Bài tập phải trỏ tới mục được nhập trong cùng ca.
const unit = {
  id: 'u1', level: 'A1', title: 'Chào hỏi', titleEn: 'Greetings', icon: '', reviewed: false, lessons: [], testOut: [],
};
const units = new Map([[unit.id, unit]]);
const existing = new Map([[unit.id, { id: unit.id, kind: 'unit', doc: unit, rev: 1, status: 'draft', editedAt: new Date(0) }]]);
const normalize = (value) => value.normalize('NFC').toLocaleLowerCase('vi').replace(/[\p{P}\s]+/gu, ' ').trim();

export function importSmokeErrorLabel(error) {
  switch (error?.code) {
    case 'ai_invalid_output': return 'KẾT QUẢ SAI (đầu ra AI không hợp lệ)';
    case 'ai_unavailable':
      if (error.cause?.code === 'llm_quota_exhausted') return 'CHƯA KIỂM ĐƯỢC (hết quota AI)';
      if (error.cause?.upstreamStatus === 503) return 'CHƯA KIỂM ĐƯỢC (nguồn AI trả HTTP 503)';
      if (error.cause?.upstreamStatus === 429) return 'CHƯA KIỂM ĐƯỢC (nguồn AI giới hạn lượt gọi, HTTP 429)';
      return 'CHƯA KIỂM ĐƯỢC (AI không khả dụng, xem mã lỗi nguồn trong log)';
    case 'tts_quota_exhausted': return 'CHƯA KIỂM ĐƯỢC (hết quota TTS)';
    case 'tts_unavailable': return 'CHƯA KIỂM ĐƯỢC (dịch vụ TTS không khả dụng)';
    case 'tts_bad_output':
    case 'invalid_wav': return 'KẾT QUẢ SAI (âm thanh TTS không hợp lệ)';
    default: return 'LỖI KIỂM THỬ';
  }
}

/** Kiểm nội dung bản xem trước bằng pipeline thật và trả danh sách thiếu/sai, không ghi dữ liệu. */
export function evaluateImportSmoke(proposal, fixture) {
  const parsed = ImportProposalSchema.safeParse(proposal);
  if (!parsed.success) return parsed.error.issues.map(({ path }) => `Đề xuất sai định dạng ở ${path.join('.')}.`);
  const { result } = previewContentRows(proposalRows(parsed.data, units), existing);
  const failures = result.errors.map(({ row, column, code }) => `Dòng ${row}${column ? ` (${column})` : ''}: ${code}.`);

  if (fixture === 'lesson') {
    const lessons = result.changed.find(({ kind, id }) => kind === 'unit' && id === unit.id)?.after.lessons ?? [];
    if (!lessons.some(({ exercises }) => exercises.length > 0)) failures.push('Thiếu bài học có bài tập hợp lệ trong u1.');
    return failures;
  }

  if (parsed.data.lessons?.length) failures.push('Tài liệu không ghi mã unit nhưng có đề xuất bài học.');
  const words = result.added.filter(({ kind }) => kind === 'word');
  for (const [vi, en] of vocabulary) {
    if (!words.some(({ doc }) => normalize(doc.vi) === normalize(vi) && normalize(doc.en) === normalize(en))) {
      failures.push(`Thiếu cặp từ và nghĩa tiếng Anh “${vi}” → “${en}”.`);
    }
  }
  const completeSentences = new Set();
  for (const { row, kind, doc } of result.added) {
    if (kind !== 'sentence') continue;
    if (!hasValidSentenceOrder(doc.tokens, doc.accepted) || !normalize(doc.translation)) {
      failures.push(`Dòng ${row}: tokens, accepted hoặc translation không hợp lệ.`);
      continue;
    }
    completeSentences.add(normalize(doc.accepted[0].map((index) => doc.tokens[index].text).join(' ')));
  }
  for (const sentence of sentencePatterns) {
    if (!completeSentences.has(normalize(sentence))) failures.push(`Thiếu câu mẫu hợp lệ “${sentence}”.`);
  }
  return failures;
}
