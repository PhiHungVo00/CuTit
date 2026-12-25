import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentUIBlockSchema, AgentUIBlockType, VoiceTurnRequestSchema } from '../dist/api/chat.js';

const legacyTypes = ['pitch_visualizer', 'honorific_card', 'adaptive_drill', 'culture_pill', 'dialect_switch'];
const turn = { sessionId: '7d444840-9dc0-11d1-b245-5ffdce74fad2', userText: 'Chào bạn' };
const block = (type, payload) => ({ id: 'b1', type, title: 'Cu Tít hỏi', payload });
const quizFields = { prompt: 'Từ nào viết hoa?', options: ['chào', 'Chào'], answerIndex: 1 };
const quiz = { ...quizFields, reason: 'Chữ đầu câu viết hoa.' };
const quickAction = { blockId: 'b1', blockType: 'quick_replies', action: 'answer' };
const quizAction = { ...quickAction, ...quizFields, blockType: 'quiz_choice', chosenIndex: 0 };

test('giữ hình dạng và thứ tự 5 loại block cũ', () => {
  assert.deepEqual(AgentUIBlockType.options.slice(0, 5), legacyTypes);
  for (const type of legacyTypes) {
    const legacy = { ...block(type, { note: '  ghi chú  ', nested: { value: null } }), id: '', title: '' };
    assert.deepEqual(AgentUIBlockSchema.parse({ ...legacy, extra: true }), legacy);
  }
});

test('quick_replies hợp lệ được trim', () => {
  assert.deepEqual(AgentUIBlockType.options, [...legacyTypes, 'quick_replies', 'quiz_choice']);
  const input = block('quick_replies', { replies: [' Chào ', 'Tạm biệt'] });
  const parsed = AgentUIBlockSchema.safeParse(input);
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data, block('quick_replies', { replies: ['Chào', 'Tạm biệt'] }));
});

test('quick_replies từ chối payload sai', () => {
  for (const payload of [
    {}, { replies: ['Chào'] }, { replies: ['a', 'b', 'c', 'd'] }, { replies: ['Chào', '  '] },
    { replies: [' Chào ', 'CHA\u0300O'] }, { replies: ['Chào', 'a'.repeat(61)] },
    { replies: ['Chào', 'Tạm biệt'], extra: true }
  ]) {
    assert.equal(AgentUIBlockSchema.safeParse(block('quick_replies', payload)).success, false, JSON.stringify(payload));
  }
});

test('quiz_choice trim lựa chọn và phân biệt chữ hoa thường', () => {
  const parsed = AgentUIBlockSchema.safeParse(block('quiz_choice', { ...quiz, options: [' chào ', ' Chào '] }));
  assert.equal(parsed.success, true);
  assert.deepEqual(parsed.data, block('quiz_choice', quiz));
});

test('quiz_choice từ chối payload sai', () => {
  for (const changes of [
    { reason: undefined }, { reason: 'a'.repeat(161) }, { prompt: 'a'.repeat(121) },
    { reason: 'a'.repeat(160) + ' ' }, { prompt: 'a'.repeat(120) + ' ' },
    { options: ['chào'] }, { options: ['a', 'b', 'c', 'd', 'e'] },
    { options: [' chào ', 'cha\u0300o'] }, { options: ['chào', 'a'.repeat(41)] },
    { answerIndex: -1 }, { answerIndex: 0.5 }, { answerIndex: 2 }, { extra: true }
  ]) {
    assert.equal(AgentUIBlockSchema.safeParse(block('quiz_choice', { ...quiz, ...changes })).success, false, JSON.stringify(changes));
  }
});

test('supportedBlocks lọc loại lạ, bỏ trùng và giữ thứ tự', () => {
  const supportedBlocks = ['quiz_choice', 'future', 'dialect_switch', 'quiz_choice', 'quick_replies'];
  assert.deepEqual(VoiceTurnRequestSchema.parse({ ...turn, supportedBlocks }).supportedBlocks, [
    'quiz_choice', 'dialect_switch', 'quick_replies'
  ]);
  assert.equal(VoiceTurnRequestSchema.parse(turn).supportedBlocks, undefined);
});

test('supportedBlocks giới hạn đầu vào trước khi lọc', () => {
  assert.equal(VoiceTurnRequestSchema.safeParse({ ...turn, supportedBlocks: Array(17).fill('future') }).success, false);
  assert.equal(VoiceTurnRequestSchema.safeParse({ ...turn, supportedBlocks: ['a'.repeat(33)] }).success, false);
});

test('uiAction giữ thao tác trả lời của hai loại block', () => {
  for (const uiAction of [quickAction, quizAction]) {
    assert.deepEqual(VoiceTurnRequestSchema.parse({ ...turn, uiAction }).uiAction, uiAction);
  }
  assert.equal(VoiceTurnRequestSchema.parse(turn).uiAction, undefined);
});

test('uiAction từ chối trường thừa và đáp án sai contract', () => {
  for (const uiAction of [
    { ...quickAction, correct: true }, { ...quickAction, blockId: '' }, { ...quickAction, blockId: 'b'.repeat(65) },
    { ...quickAction, action: 'skip' }, { ...quizAction, correct: false },
    { ...quizAction, chosenIndex: 2 }, { ...quizAction, chosenIndex: -1 }, { ...quizAction, chosenIndex: 0.5 },
    { ...quizAction, answerIndex: 2 }, { ...quizAction, options: [' chào ', 'cha\u0300o'] }
  ]) {
    assert.equal(VoiceTurnRequestSchema.safeParse({ ...turn, uiAction }).success, false, JSON.stringify(uiAction));
  }
});
