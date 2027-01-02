/**
 * Client trang quản trị (dự án 5a, Task 6) — `/admin/v1/*`. Subpath `@vietlearning/api-client/admin`.
 *
 * Khác client của app học:
 *  - KHÔNG dùng Bearer của app và KHÔNG đọc `gatewayConfig()`: access token quản trị (JWT `typ:'admin'`, 10 phút) chỉ nằm trong
 *    bộ nhớ của `createAdminClient` (không localStorage/sessionStorage/IndexedDB). Refresh là cookie HttpOnly do server cấp,
 *    trình duyệt tự gửi nhờ `credentials: 'include'` (JS không đọc được).
 *  - Mọi phản hồi qua Zod theo `@vietlearning/contracts/api`; lệch contract ⇒ lỗi `contract`, không đưa dữ liệu sai hình lên giao diện.
 *  - 401 trên đường cần phiên ⇒ gọi refresh ĐÚNG MỘT lần (gộp các request song song vào một lần refresh) rồi gửi lại ĐÚNG MỘT lần;
 *    hỏng ⇒ xóa access, gọi `onSessionExpired`, ném `AdminRequestError('session-expired')`.
 *  - Không có khóa bí mật nào ở đây (Nguyên tắc 2). Quyền thật luôn do server kiểm; vai trò ở client chỉ để ẩn/khóa nút.
 */
import type { ZodType, z } from 'zod';
import {
  AdminEventCancelResultSchema, AdminEventDeleteResultSchema, AdminEventSchema, AdminEventsSchema, AdminManagedEventsSchema, type AdminEvent,
  type AdminEventCancelResult, type AdminEventDeleteResult, type AdminManagedEvents, type EventCancel, type EventDraft, type EventDraftUpdate, type EventReject, type EventTransition
} from '@vietlearning/contracts/api/private-event';
import {
  BroadcastDeleteResultSchema, BroadcastItemSchema, BroadcastListResponseSchema, BroadcastPreviewResponseSchema, BroadcastStatsSchema,
  type BroadcastConfirm, type BroadcastDeleteResult, type BroadcastDraftCreate, type BroadcastDraftUpdate, type BroadcastItem,
  type BroadcastListResponse, type BroadcastPreviewResponse, type BroadcastStats, type BroadcastVisibility
} from '@vietlearning/contracts/api/broadcasts';
import { AdminStatsSchema, type AdminStats } from '@vietlearning/contracts/api/adminStats';
import { createAdminStaffClient, type AdminStaffClient } from './adminStaff.js';
import {
  ContentExportSchema, ContentImportAcceptedSchema, ContentImportJobIdSchema, ContentImportJobSchema,
  type ContentExportQuery, type ContentImportJob, type ContentImportTemplate, type ContentImportTableFormat,
} from '@vietlearning/contracts/api/content-import';
import {
  ContentDeleteResultSchema,
  ContentDeletionStatusSchema,
} from '@vietlearning/contracts/course';
import {
  AdminChatReportDetailSchema,
  AdminChatGroupsQuerySchema,
  AdminChatGroupsSchema,
  AdminChatGroupRenameSchema,
  AdminChatReportDeleteMessageResultSchema,
  AdminEnrollResponseSchema,
  ChatReportQueueResponseSchema,
  CONTENT_TTS_MAX_PROVIDER_MS,
  AuthoringContentItemDetailSchema,
  AuthoringContentItemsResponseSchema,
  AuthoringContentDeprecateResponseSchema,
  type AuthoringContentKindSchema,
  type LearnerContentKindSchema,
  ContentItemDetailSchema,
  ContentDeprecateResponseSchema,
  type ContentDeprecateResponse,
  ContentItemsResponseSchema,
  ContentAudioDeleteResultSchema,
  ContentAudioEntrySchema,
  ContentAudioListSchema,
  AdminAudioCoverageSchema,
  AdminAudioQueueSchema,
  type AdminAudioCoverage,
  type AdminAudioQueue,
  type ContentAudioDeleteResult,
  type ContentAudioEntry,
  type ContentAudioQuery,
  type ContentAudioSynthesize,
  type ContentAudioUpload,
  FluentSearchResponseSchema,
  type FluentMediaRequest,
  type UploadMediaFields,
  PublishResultSchema,
  ReleaseHistorySchema,
  ReleasePreviewSchema,
  RollbackResultSchema,
  type PublishResult,
  type ReleaseHistory,
  type ReleasePreview,
  type RollbackResult,
  type ContentCreateRequestSchema,
  type ContentItemsQuerySchema,
  type ContentUpdateRequestSchema,
  AdminLoginResponseSchema,
  AdminFeedbackDeleteResultSchema,
  AdminFeedbackDetailSchema,
  AdminSessionInfoSchema,
  AdminSessionSchema,
  AdminTotpConfirmResponseSchema,
  AdminMetricsSchema,
  AdminSettingsSchema,
  ChatLiftResponseSchema,
  AdminUserDetailSchema,
  AdminUserCreateResultSchema,
  AdminUsersResponseSchema,
  AdminContentJobCancelResultSchema,
  AdminContentJobsResponseSchema,
  AdminHealthProbeSchema,
  AuditListResponseSchema,
  QueueResponseSchema,
  SignedUrlSchema,
  type AdminAuditQuery,
  type AdminContentJobCancelResult,
  type AdminContentJobsQuery,
  type AdminContentJobsResponse,
  type AdminChatReportDetail,
  type AdminFeedbackDeleteResult,
  type AdminFeedbackDetail,
  type ChatReportQueueResponse,
  type ChatReportResolveRequest,
  type AdminLoginResponse,
  type AdminSessionInfo,
  type AdminStatusRequest,
  type AdminMetrics,
  type AdminSettings,
  type AdminSettingsUpdate,
  type AdminUserDetail,
  type AdminUsersQuery,
  type AdminUsersResponse,
  type AuditListResponse,
  type QueueQuery,
  type QueueResponse,
  type ProfileNoticeReason,
  type ProfileNoticeTarget,
  type SignedUrl
} from '@vietlearning/contracts/api';

export type AdminErrorKind =
  | 'offline' // mất mạng / không tới được máy chủ
  | 'timeout'
  | 'session-expired' // hết phiên (đã thử refresh một lần)
  | 'invalid-credentials' // 401 trên bước đăng nhập/mã (mã lỗi riêng trong `.code`)
  | 'forbidden' // 403: thiếu vai trò / sai bước
  | 'rate-limited' // 429
  | 'not-found' // 404
  | 'gone' // 410: tệp đã dọn
  | 'disabled' // 404/503 admin_disabled: Gateway chưa bật khối quản trị
  | 'invalid-request' // 400
  | 'contract' // phản hồi không khớp contract
  | 'server';

export class AdminRequestError extends Error {
  constructor(
    public readonly kind: AdminErrorKind,
    message: string,
    public readonly status?: number,
    /** Mã máy đọc được của `/admin/v1` (AdminErrorCode) hoặc mã lỗi khác của Gateway */
    public readonly code?: string
  ) {
    super(message);
    this.name = 'AdminRequestError';
  }
}

export interface AdminClientOptions {
  /** Thay `fetch` (test) */
  fetch?: typeof fetch;
  /** Mặc định 15 giây */
  timeoutMs?: number;
  /** Gọi đúng lúc phiên chấm dứt (refresh hỏng / đăng xuất) để giao diện về màn đăng nhập */
  onSessionExpired?: () => void;
}

type AuthoringContentKind = z.infer<typeof AuthoringContentKindSchema>;
type LearnerContentKind = z.infer<typeof LearnerContentKindSchema>;
type AuthoringDetail = z.infer<typeof AuthoringContentItemDetailSchema>;

export interface AdminLearnerContentClient {
  list(q?: Omit<Partial<z.input<typeof ContentItemsQuerySchema>>, 'kind'> & { kind?: AuthoringContentKind }): Promise<z.infer<typeof AuthoringContentItemsResponseSchema>>;
  detail(id: string): Promise<AuthoringDetail>;
  create(body: { kind: LearnerContentKind; doc: Record<string, unknown> }): Promise<AuthoringDetail>;
  update(id: string, body: z.infer<typeof ContentUpdateRequestSchema>): Promise<AuthoringDetail>;
  transition(id: string, action: 'submit' | 'approve' | 'reject', body: { baseHash: string; reason?: string }): Promise<AuthoringDetail>;
  deletionStatus(id: string): Promise<z.infer<typeof ContentDeletionStatusSchema>>;
  deleteItem(id: string, baseHash: string): Promise<z.infer<typeof ContentDeleteResultSchema>>;
  deleteLesson(unitId: string, lessonId: string, baseHash: string): Promise<z.infer<typeof ContentDeleteResultSchema>>;
  deprecate(id: string, baseHash: string): Promise<z.infer<typeof AuthoringContentDeprecateResponseSchema>>;
  restore(id: string, baseHash: string): Promise<AuthoringDetail>;
}

export interface AdminClient {
  contentImport(file: File): Promise<{ jobId: string }>;
  contentImportJob(jobId: string): Promise<ContentImportJob>;
  contentImportAccept(jobId: string, rows: number[]): Promise<z.infer<typeof ContentImportAcceptedSchema>>;
  contentImportTemplate(kind: ContentImportTemplate, format: ContentImportTableFormat): Promise<Blob>;
  contentExport(query: ContentExportQuery): Promise<z.infer<typeof ContentExportSchema>>;
  /** Bước 1: mật khẩu ⇒ vé + bước kế (`totp` | `enroll`) */
  login(username: string, password: string): Promise<AdminLoginResponse>;
  /** Bước 2 (đã có mã 6 số): đúng một trong `code` / `backupCode` */
  totp(ticket: string, proof: { code: string } | { backupCode: string }): Promise<void>;
  /** Bước 2' (lần đầu): mã mời ⇒ mã QR (otpauth) + bí mật nhập tay */
  enroll(ticket: string, inviteCode: string): Promise<{ otpauthUrl: string; secret: string }>;
  /** Bước 3' : mã 6 số đầu tiên ⇒ phiên + 10 mã dự phòng (chỉ hiện một lần) */
  confirmTotp(ticket: string, code: string): Promise<{ backupCodes: string[] }>;
  /** Khôi phục phiên từ cookie (tải lại trang): `true` nếu còn phiên */
  restore(): Promise<boolean>;
  session(): Promise<AdminSessionInfo>;
  logout(): Promise<void>;
  queue(q?: Partial<Omit<QueueQuery, 'type'>>): Promise<QueueResponse>;
  detail(id: string): Promise<AdminFeedbackDetail>;
  setStatus(id: string, body: AdminStatusRequest): Promise<AdminFeedbackDetail>;
  deleteFeedback(id: string): Promise<AdminFeedbackDeleteResult>;
  /** URL ký 5 phút cho một tệp; chỉ nhận http(s) (không bao giờ trả `javascript:`/`data:`) */
  fileUrl(id: string, fileId: string): Promise<SignedUrl>;
  /** Báo cáo chat (dự án 4, Task 17): chỉ snapshot, không duyệt hội thoại */
  chatQueue(q?: { status?: 'open' | 'reviewing' | 'actioned' | 'dismissed'; targetType?: 'message' | 'profile' | 'group' | 'call'; cursor?: string; limit?: number }): Promise<ChatReportQueueResponse>;
  chatReport(id: string): Promise<AdminChatReportDetail>;
  chatGroups(q?: z.input<typeof AdminChatGroupsQuerySchema>): Promise<z.infer<typeof AdminChatGroupsSchema>>;
  chatRenameGroup(id: string, body: z.input<typeof AdminChatGroupRenameSchema>): Promise<void>;
  chatDeleteGroup(id: string): Promise<void>;
  chatDeleteReportedMessage(id: string): Promise<z.infer<typeof AdminChatReportDeleteMessageResultSchema>>;
  chatResolve(id: string, body: ChatReportResolveRequest): Promise<AdminChatReportDetail>;
  chatFileUrl(id: string, fileId: string): Promise<SignedUrl>;
  metrics(): Promise<AdminMetrics>;
  stats(): Promise<AdminStats>;
  healthProbe(): Promise<z.infer<typeof AdminHealthProbeSchema>>;
  staff: AdminStaffClient;
  settings(): Promise<AdminSettings>;
  updateSettings(body: AdminSettingsUpdate): Promise<AdminSettings>;
  /** Gỡ khóa chat của một người học (chủ app); trả số khóa đã gỡ */
  chatLift(userId: string): Promise<{ lifted: number }>;
  users(query?: AdminUsersQuery): Promise<AdminUsersResponse>;
  user(id: string): Promise<AdminUserDetail>;
  createUser(username: string, password: string): Promise<{ id: string; backupCode: string }>;
  deleteUser(id: string, code: string): Promise<void>;
  lockUser(id: string, reason: string): Promise<AdminUserDetail>;
  unlockUser(id: string): Promise<AdminUserDetail>;
  userAvatarUrl(id: string): Promise<SignedUrl>;
  /** Nhắc người học tự đổi ảnh hoặc tên */
  sendProfileNotice(id: string, target: ProfileNoticeTarget, reason: ProfileNoticeReason): Promise<AdminUserDetail>;
  removeUserAvatar(id: string, reason: ProfileNoticeReason): Promise<AdminUserDetail>;
  resetUserName(id: string, reason: ProfileNoticeReason): Promise<AdminUserDetail>;
  resetUserHandle(id: string): Promise<AdminUserDetail>;
  audit(q?: AdminAuditQuery): Promise<AuditListResponse>;
  contentJobs(q?: AdminContentJobsQuery): Promise<AdminContentJobsResponse>;
  retryContentJob(jobId: string, file: File): Promise<{ jobId: string }>;
  cancelContentJob(jobId: string): Promise<AdminContentJobCancelResult>;
  contentItems(q?: Partial<z.input<typeof ContentItemsQuerySchema>>): Promise<z.infer<typeof ContentItemsResponseSchema>>;
  contentDetail(id: string): Promise<z.infer<typeof ContentItemDetailSchema>>;
  contentCreate(body: z.infer<typeof ContentCreateRequestSchema>): Promise<z.infer<typeof ContentItemDetailSchema>>;
  contentSearchFluent(q: string): Promise<z.infer<typeof FluentSearchResponseSchema>>;
  contentCreateFluent(body: FluentMediaRequest): Promise<z.infer<typeof ContentItemDetailSchema>>;
  contentUploadImage(file: File, fields: UploadMediaFields): Promise<z.infer<typeof ContentItemDetailSchema>>;
  contentUpdate(id: string, body: z.infer<typeof ContentUpdateRequestSchema>): Promise<z.infer<typeof ContentItemDetailSchema>>;
  contentTransition(id: string, action: 'submit' | 'approve' | 'reject', body: { baseHash: string; reason?: string }): Promise<z.infer<typeof ContentItemDetailSchema>>;
  /** Xem trước tranh (kể cả chưa phát hành) qua phiên quản trị, trả Blob để tạo object URL. */
  contentMediaPreview(file: string): Promise<Blob>;
  /** Xem trước WAV (kể cả bản chờ duyệt) qua phiên quản trị, trả Blob để tạo object URL. */
  contentAudioPreview(key: string): Promise<Blob>;
  contentDeprecate(id: string, baseHash: string): Promise<ContentDeprecateResponse>;
  contentAudio(query: ContentAudioQuery): Promise<{ items: ContentAudioEntry[] }>;
  contentAudioCoverage(): Promise<AdminAudioCoverage>;
  contentAudioQueue(offset?: number): Promise<AdminAudioQueue>;
  contentAudioUpload(input: ContentAudioUpload, wav: Blob): Promise<ContentAudioEntry>;
  contentAudioReview(id: string, decision: 'approve' | 'reject', body?: { reason: string }): Promise<ContentAudioEntry>;
  contentAudioDelete(id: string): Promise<ContentAudioDeleteResult>;
  /** Tạo âm thanh bằng TTS của Gateway, ra bản `in_review` (503 `tts_unavailable` khi chưa bật TTS). */
  contentAudioSynthesize(body: ContentAudioSynthesize): Promise<ContentAudioEntry>;
  privateEvents(): Promise<z.infer<typeof AdminEventsSchema>>;
  managedPrivateEvents(): Promise<AdminManagedEvents>;
  createPrivateEvent(body: EventDraft): Promise<AdminEvent>;
  reviewPrivateEvent(id: string, action: EventTransition): Promise<AdminEvent>;
  updatePrivateEventDraft(id: string, body: EventDraftUpdate): Promise<AdminEvent>;
  rejectPrivateEvent(id: string, body: EventReject): Promise<AdminEvent>;
  cancelPrivateEvent(id: string, body: EventCancel): Promise<AdminEventCancelResult>;
  deletePrivateEvent(id: string): Promise<AdminEventDeleteResult>;
  broadcasts(): Promise<BroadcastListResponse>;
  broadcastStats(): Promise<BroadcastStats>;
  createBroadcast(body: BroadcastDraftCreate): Promise<BroadcastItem>;
  updateBroadcast(id: string, body: BroadcastDraftUpdate): Promise<BroadcastItem>;
  previewBroadcast(id: string): Promise<BroadcastPreviewResponse>;
  confirmBroadcast(id: string, body: BroadcastConfirm): Promise<BroadcastItem>;
  cancelBroadcast(id: string): Promise<BroadcastItem>;
  deleteBroadcast(id: string): Promise<BroadcastDeleteResult>;
  setBroadcastVisibility(id: string, body: BroadcastVisibility): Promise<BroadcastItem>;
  contentReleasePreview(): Promise<ReleasePreview>;
  contentReleaseHistory(): Promise<ReleaseHistory>;
  contentPublish(): Promise<PublishResult>;
  contentRollback(version: number): Promise<RollbackResult>;
  hasAccess(): boolean;
}

const DEFAULT_TIMEOUT_MS = 15_000;
/** Chờ cả nguồn chậm nhất, cộng 30 giây cho Gateway lưu tệp, ghi DB và trả kết quả. */
const SYNTHESIZE_TIMEOUT_MS = CONTENT_TTS_MAX_PROVIDER_MS + 30_000;

/** URL ký chỉ nhận http(s) (không bao giờ trả `javascript:`/`data:`) */
function checkedUrl(r: SignedUrl): SignedUrl {
  let u: URL;
  try {
    u = new URL(r.url);
  } catch {
    throw new AdminRequestError('contract', 'URL tệp không hợp lệ');
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new AdminRequestError('contract', 'URL tệp phải là http(s)');
  return r;
}

function kindOf(status: number, code: string | undefined): AdminErrorKind {
  if (code === 'admin_disabled') return 'disabled';
  if (status === 401) return 'invalid-credentials';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not-found';
  if (status === 410) return 'gone';
  if (status === 429) return 'rate-limited';
  if (status === 400 || status === 413 || status === 415) return 'invalid-request';
  if (status === 503) return 'disabled';
  return 'server';
}

export function createAdminClient(baseUrl: string, opts: AdminClientOptions = {}): AdminClient & { learnerContent: AdminLearnerContentClient } {
  let rootEnd = baseUrl.length;
  while (rootEnd > 0 && baseUrl.charCodeAt(rootEnd - 1) === 47) rootEnd -= 1;
  const root = baseUrl.slice(0, rootEnd);
  const doFetch: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let access: string | null = null;
  let refreshing: Promise<boolean> | null = null;

  async function raw(path: string, method: string, body: unknown, token: string | null, wait = timeoutMs): Promise<Response> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload: string | FormData | undefined;
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      payload = body;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), wait);
    try {
      return await doFetch(root + path, { method, headers, body: payload, credentials: 'include', cache: 'no-store', signal: ctl.signal });
    } catch (e) {
      if (ctl.signal.aborted) throw new AdminRequestError('timeout', 'Hết thời gian chờ');
      throw new AdminRequestError('offline', e instanceof Error ? e.message : 'Lỗi mạng');
    } finally {
      clearTimeout(timer);
    }
  }

  async function errorFrom(res: Response): Promise<AdminRequestError> {
    let code: string | undefined;
    try {
      const j = (await res.json()) as { error?: unknown };
      if (typeof j.error === 'string') code = j.error;
    } catch {
      /* thân không phải JSON */
    }
    return new AdminRequestError(kindOf(res.status, code), `Gateway trả ${res.status}${code ? ` (${code})` : ''}`, res.status, code);
  }

  async function parse<S extends ZodType>(res: Response, schema: S): Promise<z.infer<S>> {
    let json: unknown;
    try {
      json = await res.json();
    } catch {
      throw new AdminRequestError('contract', 'Phản hồi không phải JSON', res.status);
    }
    const r = schema.safeParse(json);
    if (!r.success) throw new AdminRequestError('contract', 'Phản hồi không khớp contract', res.status);
    return r.data;
  }

  function expire(): never {
    access = null;
    opts.onSessionExpired?.();
    throw new AdminRequestError('session-expired', 'Phiên đã hết hạn', 401);
  }

  /** Làm mới access bằng cookie. Gộp các lần gọi đồng thời. `true` = có access mới. */
  function refresh(): Promise<boolean> {
    refreshing ??= (async () => {
      try {
        const res = await raw('/admin/v1/auth/refresh', 'POST', undefined, null);
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) return false;
          throw await errorFrom(res);
        }
        access = (await parse(res, AdminSessionSchema)).accessToken;
        return true;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  /** Request cần phiên: 401 ⇒ refresh một lần ⇒ gửi lại một lần. */
  async function authedResponse(path: string, method: string, body?: unknown, wait?: number): Promise<Response> {
    if (!access && !(await refresh())) expire();
    let res = await raw(path, method, body, access, wait);
    if (res.status === 401) {
      access = null;
      if (!(await refresh())) expire();
      res = await raw(path, method, body, access, wait);
      if (res.status === 401) expire();
    }
    if (!res.ok) throw await errorFrom(res);
    return res;
  }

  async function authed<S extends ZodType>(path: string, method: string, body: unknown, schema: S, wait?: number): Promise<z.infer<S>> {
    return parse(await authedResponse(path, method, body, wait), schema);
  }

  /** Request không cần phiên (các bước đăng nhập) */
  async function anon<S extends ZodType>(path: string, body: unknown, schema: S): Promise<z.infer<S>> {
    const res = await raw(path, 'POST', body, null);
    if (!res.ok) throw await errorFrom(res);
    return parse(res, schema);
  }

  const qs = (o: Record<string, string | number | undefined>): string => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') p.set(k, String(v));
    const s = p.toString();
    return s ? `?${s}` : '';
  };

  return {
    hasAccess: () => access !== null,
    login: (username, password) => anon('/admin/v1/auth/login', { username, password }, AdminLoginResponseSchema),
    async totp(ticket, proof) {
      access = (await anon('/admin/v1/auth/totp', { ticket, ...proof }, AdminSessionSchema)).accessToken;
    },
    enroll: (ticket, inviteCode) => anon('/admin/v1/auth/totp/enroll', { ticket, inviteCode }, AdminEnrollResponseSchema),
    async confirmTotp(ticket, code) {
      const r = await anon('/admin/v1/auth/totp/confirm', { ticket, code }, AdminTotpConfirmResponseSchema);
      access = r.accessToken;
      return { backupCodes: r.backupCodes };
    },
    async restore() {
      try {
        return await refresh();
      } catch (e) {
        if (e instanceof AdminRequestError && (e.kind === 'offline' || e.kind === 'timeout')) throw e;
        return false;
      }
    },
    session: () => authed('/admin/v1/session', 'GET', undefined, AdminSessionInfoSchema),
    async logout() {
      try {
        await raw('/admin/v1/auth/logout', 'POST', undefined, null);
      } finally {
        access = null;
      }
    },
    queue: (q = {}) => authed(`/admin/v1/queue${qs({ type: 'feedback', status: q.status, kind: q.kind, cursor: q.cursor, limit: q.limit })}`, 'GET', undefined, QueueResponseSchema),
    detail: (id) => authed(`/admin/v1/feedback/${encodeURIComponent(id)}`, 'GET', undefined, AdminFeedbackDetailSchema),
    setStatus: (id, body) => authed(`/admin/v1/feedback/${encodeURIComponent(id)}/status`, 'POST', body, AdminFeedbackDetailSchema),
    deleteFeedback: (id) => authed(`/admin/v1/feedback/${encodeURIComponent(id)}`, 'DELETE', undefined, AdminFeedbackDeleteResultSchema),
    fileUrl: async (id, fileId) => checkedUrl(await authed(`/admin/v1/feedback/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}/url`, 'GET', undefined, SignedUrlSchema)),
    chatQueue: (q = {}) => authed(`/admin/v1/queue${qs({ type: 'chat_report', status: q.status, targetType: q.targetType, cursor: q.cursor, limit: q.limit })}`, 'GET', undefined, ChatReportQueueResponseSchema),
    chatReport: (id) => authed(`/admin/v1/chat/reports/${encodeURIComponent(id)}`, 'GET', undefined, AdminChatReportDetailSchema),
    chatGroups: (q = {}) => authed(`/admin/v1/chat/groups${qs(AdminChatGroupsQuerySchema.parse(q))}`, 'GET', undefined, AdminChatGroupsSchema),
    chatRenameGroup: async (id, body) => { await authedResponse(`/admin/v1/chat/groups/${encodeURIComponent(id)}`, 'PATCH', AdminChatGroupRenameSchema.parse(body)); },
    chatDeleteGroup: async (id) => { await authedResponse(`/admin/v1/chat/groups/${encodeURIComponent(id)}`, 'DELETE'); },
    chatDeleteReportedMessage: (id) => authed(`/admin/v1/chat/reports/${encodeURIComponent(id)}/message`, 'DELETE', undefined, AdminChatReportDeleteMessageResultSchema),
    chatResolve: (id, body) => authed(`/admin/v1/chat/reports/${encodeURIComponent(id)}/resolve`, 'POST', body, AdminChatReportDetailSchema),
    chatFileUrl: async (id, fileId) => checkedUrl(await authed(`/admin/v1/chat/reports/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}/url`, 'GET', undefined, SignedUrlSchema)),
    metrics: () => authed('/admin/v1/metrics', 'GET', undefined, AdminMetricsSchema),
    stats: () => authed('/admin/v1/stats', 'GET', undefined, AdminStatsSchema),
    healthProbe: () => authed('/admin/v1/metrics/health', 'GET', undefined, AdminHealthProbeSchema),
    staff: createAdminStaffClient(authed),
    settings: () => authed('/admin/v1/settings', 'GET', undefined, AdminSettingsSchema),
    updateSettings: (body) => authed('/admin/v1/settings', 'PUT', body, AdminSettingsSchema),
    chatLift: (userId) => authed(`/admin/v1/chat/users/${encodeURIComponent(userId)}/lift`, 'POST', undefined, ChatLiftResponseSchema),
    users: (query = {}) => authed(`/admin/v1/users${qs(query)}`, 'GET', undefined, AdminUsersResponseSchema),
    user: (id) => authed(`/admin/v1/users/${encodeURIComponent(id)}`, 'GET', undefined, AdminUserDetailSchema),
    createUser: (username, password) => authed('/admin/v1/users', 'POST', { username, password }, AdminUserCreateResultSchema),
    async deleteUser(id, code) {
      await authedResponse(`/admin/v1/users/${encodeURIComponent(id)}`, 'DELETE', { code });
    },
    lockUser: (id, reason) => authed(`/admin/v1/users/${encodeURIComponent(id)}/lock`, 'POST', { reason }, AdminUserDetailSchema),
    unlockUser: (id) => authed(`/admin/v1/users/${encodeURIComponent(id)}/unlock`, 'POST', undefined, AdminUserDetailSchema),
    userAvatarUrl: async (id) => checkedUrl(await authed(`/admin/v1/users/${encodeURIComponent(id)}/avatar/url`, 'GET', undefined, SignedUrlSchema)),
    sendProfileNotice: (id, target, reason) => authed(`/admin/v1/users/${encodeURIComponent(id)}/profile-notice`, 'POST', { target, reason }, AdminUserDetailSchema),
    removeUserAvatar: (id, reason) => authed(`/admin/v1/users/${encodeURIComponent(id)}/avatar/remove`, 'POST', { reason }, AdminUserDetailSchema),
    resetUserName: (id, reason) => authed(`/admin/v1/users/${encodeURIComponent(id)}/name/reset`, 'POST', { reason }, AdminUserDetailSchema),
    resetUserHandle: (id) => authed(`/admin/v1/users/${encodeURIComponent(id)}/handle/reset`, 'POST', undefined, AdminUserDetailSchema),
    audit: (q = {}) => authed(`/admin/v1/audit${qs({ action: q.action, actor: q.actor, from: q.from, to: q.to, cursor: q.cursor, limit: q.limit })}`, 'GET', undefined, AuditListResponseSchema),
    contentJobs: (q = {}) => authed(`/admin/v1/jobs${qs({ kind: q.kind, status: q.status, cursor: q.cursor, limit: q.limit })}`, 'GET', undefined, AdminContentJobsResponseSchema),
    retryContentJob: (jobId, file) => {
      const body = new FormData();
      body.set('file', file);
      return authed(`/admin/v1/jobs/${encodeURIComponent(jobId)}/retry`, 'POST', body, ContentImportJobIdSchema);
    },
    cancelContentJob: (jobId) => authed(`/admin/v1/jobs/${encodeURIComponent(jobId)}/cancel`, 'POST', undefined, AdminContentJobCancelResultSchema),
    contentItems: (q = {}) => authed(`/admin/v1/content/items${qs(q)}`, 'GET', undefined, ContentItemsResponseSchema),
    contentDetail: (id) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}`, 'GET', undefined, ContentItemDetailSchema),
    contentCreate: (body) => authed('/admin/v1/content/items', 'POST', body, ContentItemDetailSchema),
    contentSearchFluent: (q) => authed(`/admin/v1/content/fluent${qs({ q })}`, 'GET', undefined, FluentSearchResponseSchema),
    contentCreateFluent: (body) => authed('/admin/v1/content/media/fluent', 'POST', body, ContentItemDetailSchema),
    contentUploadImage: (file, fields) => {
      const body = new FormData();
      body.set('altVi', fields.altVi);
      body.set('altEn', fields.altEn);
      body.set('file', file);
      return authed('/admin/v1/content/media/upload', 'POST', body, ContentItemDetailSchema);
    },
    contentUpdate: (id, body) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}`, 'PUT', body, ContentItemDetailSchema),
    contentTransition: (id, action, body) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}/${action}`, 'POST', body, ContentItemDetailSchema),
    contentMediaPreview: async (file) =>
      (await authedResponse(`/admin/v1/content/media/${encodeURIComponent(file)}`, 'GET')).blob(),
    contentAudioPreview: async (key) =>
      (await authedResponse(`/admin/v1/content/audio/${encodeURIComponent(key)}.wav`, 'GET')).blob(),
    contentDeprecate: (id, baseHash) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}/deprecate`, 'POST', { baseHash }, ContentDeprecateResponseSchema),
    learnerContent: {
      list: (q = {}) => authed(`/admin/v1/content/items${qs(q)}`, 'GET', undefined, AuthoringContentItemsResponseSchema),
      detail: (id) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}`, 'GET', undefined, AuthoringContentItemDetailSchema),
      create: (body) => authed('/admin/v1/content/items', 'POST', body, AuthoringContentItemDetailSchema),
      update: (id, body) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}`, 'PUT', body, AuthoringContentItemDetailSchema),
      transition: (id, action, body) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}/${action}`, 'POST', body, AuthoringContentItemDetailSchema),
      deletionStatus: (id) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}/deletion`, 'GET', undefined, ContentDeletionStatusSchema),
      deleteItem: (id, baseHash) =>
        authed(`/admin/v1/content/items/${encodeURIComponent(id)}`, 'DELETE', { baseHash }, ContentDeleteResultSchema),
      deleteLesson: (unitId, lessonId, baseHash) =>
        authed(`/admin/v1/content/items/${encodeURIComponent(unitId)}/lessons/${encodeURIComponent(lessonId)}`, 'DELETE', { baseHash }, ContentDeleteResultSchema),
      deprecate: (id, baseHash) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}/deprecate`, 'POST', { baseHash }, AuthoringContentDeprecateResponseSchema),
      restore: (id, baseHash) => authed(`/admin/v1/content/items/${encodeURIComponent(id)}/restore`, 'POST', { baseHash }, AuthoringContentItemDetailSchema),
    },
    contentAudio: (query) => authed(`/admin/v1/content/audio${qs(query)}`, 'GET', undefined, ContentAudioListSchema),
    contentAudioCoverage: () => authed('/admin/v1/content/audio-coverage', 'GET', undefined, AdminAudioCoverageSchema),
    contentAudioQueue: (offset = 0) => authed(`/admin/v1/content/audio-review${qs({ offset })}`, 'GET', undefined, AdminAudioQueueSchema),
    contentAudioUpload: (input, wav) => {
      const form = new FormData();
      form.set('text', input.text);
      form.set('dialect', input.dialect);
      form.set('origin', input.origin);
      form.set('file', wav, 'audio.wav');
      return authed('/admin/v1/content/audio', 'POST', form, ContentAudioEntrySchema);
    },
    contentAudioReview: (id, decision, body) =>
      authed(`/admin/v1/content/audio/${encodeURIComponent(id)}/${decision}`, 'POST', body, ContentAudioEntrySchema),
    contentAudioDelete: (id) =>
      authed(`/admin/v1/content/audio/${encodeURIComponent(id)}`, 'DELETE', undefined, ContentAudioDeleteResultSchema),
    contentAudioSynthesize: (body) =>
      authed('/admin/v1/content/audio/synthesize', 'POST', body, ContentAudioEntrySchema, Math.max(timeoutMs, SYNTHESIZE_TIMEOUT_MS)),
    privateEvents: () => authed('/admin/v1/private-events', 'GET', undefined, AdminEventsSchema),
    managedPrivateEvents: () => authed('/admin/v1/private-events/management', 'GET', undefined, AdminManagedEventsSchema),
    createPrivateEvent: (body) => authed('/admin/v1/private-events', 'POST', body, AdminEventSchema),
    reviewPrivateEvent: (id, action) =>
      authed(`/admin/v1/private-events/${encodeURIComponent(id)}`, 'POST', { action }, AdminEventSchema),
    updatePrivateEventDraft: (id, body) =>
      authed(`/admin/v1/private-events/${encodeURIComponent(id)}`, 'PUT', body, AdminEventSchema),
    rejectPrivateEvent: (id, body) =>
      authed(`/admin/v1/private-events/${encodeURIComponent(id)}/reject`, 'POST', body, AdminEventSchema),
    cancelPrivateEvent: (id, body) =>
      authed(`/admin/v1/private-events/${encodeURIComponent(id)}/cancel`, 'POST', body, AdminEventCancelResultSchema),
    deletePrivateEvent: (id) =>
      authed(`/admin/v1/private-events/${encodeURIComponent(id)}`, 'DELETE', undefined, AdminEventDeleteResultSchema),
    broadcasts: () => authed('/admin/v1/broadcasts', 'GET', undefined, BroadcastListResponseSchema),
    broadcastStats: () => authed('/admin/v1/broadcasts/stats', 'GET', undefined, BroadcastStatsSchema),
    createBroadcast: (body) => authed('/admin/v1/broadcasts', 'POST', body, BroadcastItemSchema),
    updateBroadcast: (id, body) => authed(`/admin/v1/broadcasts/${encodeURIComponent(id)}`, 'PATCH', body, BroadcastItemSchema),
    previewBroadcast: (id) => authed(`/admin/v1/broadcasts/${encodeURIComponent(id)}/preview`, 'POST', undefined, BroadcastPreviewResponseSchema),
    confirmBroadcast: (id, body) => authed(`/admin/v1/broadcasts/${encodeURIComponent(id)}/confirm`, 'POST', body, BroadcastItemSchema),
    cancelBroadcast: (id) => authed(`/admin/v1/broadcasts/${encodeURIComponent(id)}/cancel`, 'POST', undefined, BroadcastItemSchema),
    deleteBroadcast: (id) => authed(`/admin/v1/broadcasts/${encodeURIComponent(id)}`, 'DELETE', undefined, BroadcastDeleteResultSchema),
    setBroadcastVisibility: (id, body) =>
      authed(`/admin/v1/broadcasts/${encodeURIComponent(id)}/visibility`, 'POST', body, BroadcastItemSchema),
    contentReleasePreview: () => authed('/admin/v1/content/release/preview', 'GET', undefined, ReleasePreviewSchema),
    contentReleaseHistory: () => authed('/admin/v1/content/releases', 'GET', undefined, ReleaseHistorySchema),
    contentPublish: () => authed('/admin/v1/content/release', 'POST', undefined, PublishResultSchema),
    contentRollback: (version) => authed(`/admin/v1/content/releases/${encodeURIComponent(version)}/rollback`, 'POST', undefined, RollbackResultSchema),
    contentImport: (file) => {
      const body = new FormData();
      body.append('file', file);
      return authed('/admin/v1/content/import', 'POST', body, ContentImportJobIdSchema);
    },
    contentImportJob: (id) => authed(`/admin/v1/content/import/${encodeURIComponent(id)}`, 'GET', undefined, ContentImportJobSchema),
    contentImportAccept: (id, rows) => authed(`/admin/v1/content/import/${encodeURIComponent(id)}/accept`, 'POST', { rows }, ContentImportAcceptedSchema),
    contentImportTemplate: async (kind, format) =>
      (await authedResponse(`/admin/v1/content/import/template/${kind}.${format}`, 'GET')).blob(),
    contentExport: ({ unit, state }) => authed(`/admin/v1/content/export?${new URLSearchParams({ unit, state })}`, 'GET', undefined, ContentExportSchema),
  };
}
