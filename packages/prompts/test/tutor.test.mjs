import assert from 'node:assert/strict';
import test from 'node:test';
import { SystemPromptBuilder, explainAnswerPrompt } from '../dist/index.js';

test('chat: câu đúng không bị sửa, hỏi cách nói thì có ngay câu mẫu', () => {
  const p = new SystemPromptBuilder().setCorrectionLevel('strict').build();
  assert.match(p, /không đổi "tôi" thành "mình"/);
  assert.match(p, /phải có NGAY câu tiếng Việt hoàn chỉnh/);
  assert.doesNotMatch(p, /chưa tự nhiên/);
});

test('giải thích: số từ đứng trước, tính từ đứng sau danh từ', () => {
  for (const l of ['vi', 'en']) assert.match(explainAnswerPrompt(l), /số từ đứng TRƯỚC.*tính từ đứng SAU/);
});
