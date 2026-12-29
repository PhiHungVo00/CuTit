/**
 * Máy trạng thái của cuộc gọi theo lượt, giữ khớp từng nhánh với
 * `apps/mfe-conversation/src/call/callMachine.ts`:
 * listening = mở micro (tự dừng khi ngừng nói) · thinking = gửi lượt · speaking = đọc câu trả lời.
 * Micro chỉ mở lại sau SPOKEN để không thu nhầm giọng gia sư.
 */
export type CallPhase = 'idle' | 'listening' | 'thinking' | 'speaking' | 'typing' | 'paused' | 'ended';
export type EndReason = 'hangup' | 'quota' | 'max-turns';

/** Mỗi cuộc gọi tối đa số lượt này rồi tự sang tổng kết (giữ chi phí + buổi học ngắn gọn) */
export const MAX_CALL_TURNS = 12;

export interface CallState {
  phase: CallPhase;
  input: 'voice' | 'text';
  turns: number;
  /** câu người học vừa nói/gõ, đang chờ gia sư trả lời (giữ để thử lại khi lỗi mạng) */
  pendingText: string | null;
  error: string | null;
  micError: string | null;
  reason: EndReason | null;
  /** true = lượt đang gửi là gửi LẠI câu cũ sau lỗi (dùng session.retry, không thêm dòng mới) */
  retry: boolean;
  /** true = gọi video (camera đang bật, mỗi lượt nói kèm 1 ảnh); false = gọi thường */
  video: boolean;
  /** lý do camera đã tắt giữa cuộc gọi (để hiện thông báo), null = chưa tắt */
  cameraNote: CameraOffReason | null;
}

export type CameraOffReason = 'permission-denied' | 'user' | 'failed';

export type CallAction =
  | { type: 'START'; video?: boolean }
  /** camera bị từ chối / người dùng tắt / lỗi ⇒ sang gọi thường, cuộc gọi tiếp tục */
  | { type: 'CAMERA_OFF'; reason: CameraOffReason }
  /** người dùng bật lại camera trong cuộc gọi video */
  | { type: 'CAMERA_ON' }
  | { type: 'HEARD'; text: string }
  | { type: 'NO_SPEECH' }
  /** An uncommitted speech-derived turn lost its exact owner/consent proof. */
  | { type: 'DISCARD_SPEECH' }
  | { type: 'SEND_TYPED'; text: string }
  | { type: 'THOUGHT' }
  | { type: 'SPOKEN' }
  | { type: 'MIC_FAILED'; error: string }
  | { type: 'USE_TEXT' }
  | { type: 'USE_VOICE' }
  | { type: 'RESUME' }
  /** gửi lại câu đang chờ sau lỗi mạng */
  | { type: 'RETRY' }
  /** đọc lại câu trả lời cuối (nút “nói chậm lại”) */
  | { type: 'REPLAY' }
  | { type: 'TURN_FAILED'; quota: boolean; message: string }
  | { type: 'HANG_UP' };

export const initialCall: CallState = { phase: 'idle', input: 'voice', turns: 0, pendingText: null, error: null, micError: null, reason: null, retry: false, video: false, cameraNote: null };

const waitForLearner = (s: CallState): CallState => ({ ...s, phase: s.input === 'voice' ? 'listening' : 'typing' });

export function callReducer(s: CallState, a: CallAction): CallState {
  if (s.phase === 'ended') return s;
  if (a.type === 'HANG_UP') return { ...s, phase: 'ended', reason: 'hangup' };
  if (a.type === 'DISCARD_SPEECH') return s.phase === 'idle' || s.phase === 'speaking' ? s : { ...s, phase: 'paused', pendingText: null, error: null, retry: false };
  // Bật/tắt camera không phụ thuộc lượt nói
  if (a.type === 'CAMERA_ON') return s.phase === 'idle' ? s : { ...s, video: true, cameraNote: null };
  if (a.type === 'CAMERA_OFF') return s.video ? { ...s, video: false, cameraNote: a.reason } : s;
  // Đang đọc câu trả lời: chỉ đọc xong mới cho người học nói/gõ tiếp
  if (s.phase === 'speaking' && a.type !== 'SPOKEN') return s;

  switch (a.type) {
    case 'START':
      return s.phase === 'idle' ? waitForLearner({ ...s, error: null, video: a.video === true }) : s;
    case 'HEARD':
      return s.phase === 'listening' ? { ...s, phase: 'thinking', pendingText: a.text, error: null, retry: false } : s;
    case 'SEND_TYPED':
      return s.phase === 'typing' || s.phase === 'paused' || s.phase === 'listening' ? { ...s, phase: 'thinking', pendingText: a.text, error: null, retry: false } : s;
    case 'RETRY':
      return s.phase === 'paused' && s.pendingText ? { ...s, phase: 'thinking', error: null, retry: true } : s;
    case 'NO_SPEECH':
      return s.phase === 'listening' ? { ...s, phase: 'paused' } : s;
    case 'THOUGHT':
      return s.phase === 'thinking' ? { ...s, phase: 'speaking', turns: s.turns + 1, pendingText: null } : s;
    case 'SPOKEN':
      if (s.phase !== 'speaking') return s;
      return s.turns >= MAX_CALL_TURNS ? { ...s, phase: 'ended', reason: 'max-turns' } : waitForLearner(s);
    case 'MIC_FAILED':
      return { ...s, phase: s.phase === 'thinking' ? s.phase : 'typing', input: 'text', micError: a.error };
    case 'USE_TEXT':
      return s.phase === 'thinking' ? s : { ...s, phase: 'typing', input: 'text' };
    case 'USE_VOICE':
      return s.phase === 'thinking' ? s : { ...s, phase: 'listening', input: 'voice', micError: null, error: null };
    case 'REPLAY':
      return s.turns > 0 && (s.phase === 'listening' || s.phase === 'typing' || s.phase === 'paused') ? { ...s, phase: 'speaking', error: null } : s;
    case 'RESUME':
      return s.phase === 'paused' ? waitForLearner({ ...s, error: null }) : s;
    case 'TURN_FAILED':
      if (s.phase !== 'thinking') return s;
      return a.quota ? { ...s, phase: 'ended', reason: 'quota', error: a.message } : { ...s, phase: 'paused', error: a.message };
  }
}
