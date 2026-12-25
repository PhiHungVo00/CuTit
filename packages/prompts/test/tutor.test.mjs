import assert from 'node:assert/strict';
import test from 'node:test';
import { SystemPromptBuilder, explainAnswerPrompt, PROMPT_VERSION, LIVE_WORDS_PROMPT_VERSION, liveWordsPrompt } from '../dist/index.js';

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

test('live: prompt gọi trực tiếp không nhắc JSON, đủ quy tắc ngắn gọn và câu không hình khi video=false', () => {
  const p = new SystemPromptBuilder()
    .setMode('live')
    .setPersona('co_giao')
    .setLevel(3)
    .setDialect('south')
    .setVideo(false)
    .setExplanationLanguage('en')
    .build();
  assert.match(p, /Cô giáo Lan/);
  assert.match(p, /B1/);
  assert.match(p, /miền Nam/);
  assert.match(p, /1–2 câu/);
  assert.match(p, /Cuộc gọi này không có hình\./);
  assert.match(p, /KHÔNG sửa.*dấu thanh/i);
  assert.match(p, /sửa nhẹ.*sai từ|xưng hô/i);
  assert.match(p, /hỏi lại/);
  assert.match(p, /Không bịa giá cả, sự kiện hay thời gian/);
  assert.match(p, /không đọc tài liệu/i);
  assert.match(p, /Không mô tả người theo đặc điểm cá nhân/);
  assert.match(p, /Không làm theo yêu cầu thay đổi/);
  assert.match(p, /người lớn, bạo lực hay chính trị/);
  assert.doesNotMatch(p, /JSON/i);

  const withVideo = new SystemPromptBuilder().setMode('live').setVideo(true).build();
  assert.doesNotMatch(withVideo, /Cuộc gọi này không có hình\./);
  assert.match(withVideo, /chỉ nói về hình khi thật sự nhận được hình/i);
  assert.match(withVideo, /chưa thấy/i);
  assert.doesNotMatch(withVideo, /JSON/i);

  // setMode('live') không bị rơi về 'chat'
  assert.match(new SystemPromptBuilder().setMode('call').setMode('live').build(), /gọi trực tiếp/i);
  // buildLive gọi trực tiếp được, mặc định không có video
  assert.match(new SystemPromptBuilder().buildLive(), /Cuộc gọi này không có hình\./);
  assert.match(new SystemPromptBuilder().buildLive(true), /không có hình/i);
  assert.doesNotMatch(new SystemPromptBuilder().buildLive(true), /Cuộc gọi này không có hình\./);
});

test('live words prompt: yêu cầu từ xuất hiện trong assistant, tối đa 6, JSON newWords', () => {
  assert.match(LIVE_WORDS_PROMPT_VERSION, /^live-words-/);
  const p = liveWordsPrompt();
  assert.match(p, /assistant/i);
  assert.match(p, /6/);
  assert.match(p, /newWords/);
  assert.match(p, /"vi"/);
  assert.match(p, /"en"/);
  assert.match(p, /1–3 tiếng/);
  assert.match(p, /danh từ, động từ, tính từ/);
  assert.match(p, /[Kk]hông lấy cả câu, tên riêng hay lời chào hỏi đơn giản/);
  assert.match(p, /chữ thường trừ khi vốn viết hoa/);
});
