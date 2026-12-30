/**
 * Chỉ các hợp đồng API (Zod), KHÔNG kèm schema Drizzle.
 * Client có thể dùng import tĩnh có tên từ '@vietlearning/contracts/api'.
 * Khi import động, dùng subpath theo tệp để Rollup không giữ toàn bộ các export quản trị.
 */
export * from './chat.js';
export * from './assessment.js';
export * from './endpoints.js';
export * from './account.js';
export * from './accountExport.js';
export { LEARNER_COMMON_PASSWORDS, passwordProblem, type PasswordProblem } from './passwordPolicy.js';
export * from './speech.js';
export * from './friends.js';
export * from './appVersion.js';
export * from './feedback.js';
export * from './profileNotice.js';
export * from './admin.js';
export * from './adminStaff.js';
export * from './adminStats.js';
export * from './chat-social.js';
export * from './calls.js';
export * from './content.js';
export * from './adminAudio.js';
