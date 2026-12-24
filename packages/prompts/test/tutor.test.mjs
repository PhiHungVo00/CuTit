import assert from 'node:assert/strict';
import test from 'node:test';
import { SystemPromptBuilder, explainAnswerPrompt, PROMPT_VERSION } from '../dist/index.js';

test('chat: câu đúng không bị sửa, hỏi cách nói thì có ngay câu mẫu', () => {
  const p = new SystemPromptBuilder().setCorrectionLevel('strict').build();
  assert.match(p, /không đổi "tôi" thành "mình"/);
  assert.match(p, /phải có NGAY câu tiếng Việt hoàn chỉnh/);
  assert.doesNotMatch(p, /chưa tự nhiên/);
});

test('interactive: phiên bản prompt tăng và đoạn thêm dưới 600 ký tự', () => {
  assert.notEqual(PROMPT_VERSION, 'tutor-2026.12.1');
  const base = new SystemPromptBuilder().build();
  const both = new SystemPromptBuilder().setInteractive({ quickReplies: true, quiz: true }).build();
  assert.ok(both.length - base.length < 600, `đoạn interactive dài ${both.length - base.length} ký tự`);
  assert.match(both, /"quickReplies": 2–3 câu NGẮN/);
  assert.match(both, /tối đa 60 ký tự/);
  assert.match(both, /NGƯỜI HỌC có thể nói để đáp lại câu hỏi trong "reply"/);
  assert.match(both, /không phải lời của gia sư/);
  assert.match(both, /"quiz": chỉ khi "reply" VỪA dạy một điểm rõ ràng/);
  assert.match(both, /thường là null/);
  assert.match(both, /2–4 "options" ngắn \(tối đa 40 ký tự\)/);
  assert.match(both, /đúng MỘT đáp án đúng/);
  assert.match(both, /"answerIndex" từ 0/);
  assert.match(both, /không nhắc vị trí\/thứ tự đáp án/);
  // lý do của quiz viết bằng ngôn ngữ giải thích
  assert.match(new SystemPromptBuilder().setExplanationLanguage('en').setInteractive({ quickReplies: false, quiz: true }).build(), /"reason" 1 câu bằng tiếng Anh/);
});

test('interactive: loại client không hỗ trợ thì không nhắc; không bật thì prompt nguyên vẹn', () => {
  const base = new SystemPromptBuilder().build();
  assert.equal(new SystemPromptBuilder().setInteractive({ quickReplies: false, quiz: false }).build(), base);
  const onlyQuick = new SystemPromptBuilder().setInteractive({ quickReplies: true, quiz: false }).build();
  assert.match(onlyQuick, /"quickReplies"/);
  assert.doesNotMatch(onlyQuick, /"quiz"/);
  const onlyQuiz = new SystemPromptBuilder().setInteractive({ quickReplies: false, quiz: true }).build();
  assert.match(onlyQuiz, /"quiz"/);
  assert.doesNotMatch(onlyQuiz, /"quickReplies"/);
});

test('interactive: không có tác dụng ở nhập vai và gọi thoại', () => {
  const scenario = { title: 'Gọi món', location: 'Quán phở', tasks: ['Chào chủ quán'] };
  const baseSc = new SystemPromptBuilder().setScenario(scenario).build();
  assert.equal(new SystemPromptBuilder().setScenario(scenario).setInteractive({ quickReplies: true, quiz: true }).build(), baseSc);
  const baseCall = new SystemPromptBuilder().setMode('call').build();
  assert.equal(new SystemPromptBuilder().setMode('call').setInteractive({ quickReplies: true, quiz: true }).build(), baseCall);
});

test('giải thích: số từ đứng trước, tính từ đứng sau danh từ', () => {
  for (const l of ['vi', 'en']) assert.match(explainAnswerPrompt(l), /số từ đứng TRƯỚC.*tính từ đứng SAU/);
});
