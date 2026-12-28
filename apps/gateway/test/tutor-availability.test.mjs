import test from 'node:test';
import assert from 'node:assert/strict';
import { createTutor } from '../dist/services/chat/tutor.js';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';
import { fixtureAiProvider, tutorFixtureReply } from './fixtures/ai.mjs';

const text = {
  userText: 'Bức ảnh này nói về gì?', history: [], correctionLevel: 'gentle', persona: 'be_cu_tit',
  dialect: 'north', level: 1, explanationLanguage: 'vi', mode: 'chat'
};
const image = { mimeType: 'image/jpeg', base64: '/9j/' };
const photo = { ...text, image };
const isUnavailable = (err) => err instanceof GatewayError && err.statusCode === 503 &&
  err.code === 'llm_busy' && err.providerCalls === 0;

test('không có provider: cả lượt chữ và ảnh đều lỗi 503; không sinh lời mẫu', async () => {
  const tutor = createTutor(null, undefined, null);
  assert.equal(tutor.live, false);
  assert.equal(tutor.available(false), false);
  assert.equal(tutor.available(true), false);
  await assert.rejects(tutor.turn(text), isUnavailable);
  await assert.rejects(tutor.turn(photo), isUnavailable);
});

test('chỉ cấu hình Vision: lượt ảnh thật đi adapter Vision đã tiêm, lượt chữ không thay bằng mẫu/ảnh', async () => {
  const vision = fixtureAiProvider(tutorFixtureReply('Kết quả do adapter Vision test cung cấp'), 'test-vision');
  const tutor = createTutor(null, undefined, vision.provider);
  assert.equal(tutor.live, true);
  assert.equal(tutor.available(false), false);
  assert.equal(tutor.available(true), true);
  await assert.rejects(tutor.turn(text), isUnavailable);
  assert.equal(vision.calls.length, 0);
  const turn = await tutor.turn(photo);
  assert.equal(turn.reply, 'Kết quả do adapter Vision test cung cấp');
  assert.equal(turn.mock, false);
  assert.equal(turn.provider, 'test-vision');
  assert.equal(vision.calls.length, 1);
  assert.deepEqual(vision.calls[0].turns.at(-1).parts[0], { inline: image });
});

test('chỉ cấu hình LLM: lượt chữ dùng LLM, lượt ảnh không âm thầm chuyển qua LLM', async () => {
  const llm = fixtureAiProvider(tutorFixtureReply('Kết quả do adapter LLM test cung cấp'), 'test-llm');
  const tutor = createTutor(llm.provider, undefined, null);
  assert.equal(tutor.available(false), true);
  assert.equal(tutor.available(true), false);
  assert.equal((await tutor.turn(text)).provider, 'test-llm');
  await assert.rejects(tutor.turn(photo), isUnavailable);
  assert.equal(llm.calls.length, 1);
  assert.deepEqual(llm.calls[0].turns.at(-1).parts, [{ text: text.userText }]);
});

test('đủ hai provider: mỗi lượt đến đúng adapter, lỗi chuỗi đã cấu hình giữ nguyên thông tin hoàn hạn mức', async () => {
  const busy = Object.assign(new GatewayError(503, 'llm_busy', 'Hết chuỗi'), { providerCalls: 2 });
  const llm = fixtureAiProvider(tutorFixtureReply('Chữ'), 'test-llm');
  const vision = fixtureAiProvider(busy, 'test-vision');
  const tutor = createTutor(llm.provider, undefined, vision.provider);
  assert.equal(tutor.available(false), true);
  assert.equal(tutor.available(true), true);
  assert.equal((await tutor.turn(text)).reply, 'Chữ');
  await assert.rejects(tutor.turn(photo), (err) => err === busy && err.providerCalls === 2);
  assert.equal(llm.calls.length, 1, 'không đổi chuỗi khi Vision lỗi');
  assert.equal(vision.calls.length, 1);
});
