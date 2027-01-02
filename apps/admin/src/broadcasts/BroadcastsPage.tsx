import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@vietlearning/ui';
import type { AdminClient } from '@vietlearning/api-client/admin';
import {
  ANNOUNCEMENT_TARGET_PATHS,
  BROADCAST_LIMITS,
  type AnnouncementTargetPath,
  type BroadcastItem,
  type BroadcastLocaleFilter,
  type BroadcastPreviewResponse,
  type BroadcastStats
} from '@vietlearning/contracts/api/broadcasts';
import { useI18n } from '../i18n.js';
import { CaseDialog } from '../ops.js';
import { errorText } from '../session.js';
import { useUnsavedFlag } from '../unsaved.js';
import './broadcasts.css';

type Client = Pick<
  AdminClient,
  'broadcasts' | 'createBroadcast' | 'updateBroadcast' | 'previewBroadcast' | 'confirmBroadcast' | 'cancelBroadcast' | 'setBroadcastVisibility'
> & Partial<Pick<AdminClient, 'deleteBroadcast'>>;

const COPY = {
  vi: {
    statsTitle: 'Số liệu gộp',
    refresh: 'Làm mới',
    providerReady: 'Nhà cung cấp push sẵn sàng',
    providerOff: 'Chưa cấu hình nhà cung cấp push (hoặc đang dùng bản log)',
    pushOff: 'Công tắc Thông báo đẩy đang tạm tắt',
    broadcastOff: 'Công tắc Thông báo hàng loạt đang tạm tắt',
    optedIn: 'Thiết bị tự bật (VI / EN)',
    quota24h: 'Lần gửi 24 giờ qua',
    lastSent: 'Gửi gần nhất',
    never: 'Chưa có',
    composeTitle: 'Soạn thông báo mới',
    editTitle: 'Sửa bản nháp',
    titleVi: 'Tiêu đề tiếng Việt',
    bodyVi: 'Nội dung tiếng Việt',
    titleEn: 'Tiêu đề tiếng Anh',
    bodyEn: 'Nội dung tiếng Anh',
    targetPath: 'Màn mở khi chạm',
    localeFilter: 'Đối tượng ngôn ngữ',
    inboxAudience: 'Bản tin gửi thành công cho mọi ngôn ngữ sẽ xuất hiện trong màn Thông báo của người học.',
    localeAll: 'Tất cả (VI + EN)',
    localeVi: 'Chỉ Tiếng Việt',
    localeEn: 'Chỉ English',
    saveDraft: 'Lưu bản nháp',
    saveChanges: 'Lưu thay đổi',
    newDraft: 'Soạn mới',
    preview: 'Xem trước',
    previewTitle: 'Xem trước thông báo',
    estimated: 'Số thiết bị ước tính đủ điều kiện',
    confirmBtn: 'Xác nhận gửi / hẹn giờ…',
    dialogTitle: 'Xác nhận gửi thông báo hàng loạt',
    dialogWarn: 'Chỉ gửi tới thiết bị tự bật riêng và không thể hoàn tác sau khi bắt đầu gửi.',
    modeNow: 'Gửi ngay',
    modeSchedule: 'Hẹn giờ',
    scheduledAt: 'Thời điểm gửi (giờ địa phương)',
    totpLabel: 'Mã xác thực 6 số (TOTP)',
    totpHint: 'Nhập mã 6 số hiện tại từ ứng dụng xác thực của chủ app.',
    totpInvalid: 'Mã xác thực cần đúng 6 chữ số.',
    scheduleInvalid: 'Chọn thời điểm gửi cách hiện tại ít nhất 2 phút.',
    confirmSend: 'Xác nhận gửi ngay',
    confirmSchedule: 'Xác nhận hẹn giờ',
    cancel: 'Đóng',
    cancelCampaign: 'Hủy chiến dịch',
    cancelTitle: 'Hủy chiến dịch này?',
    cancelWarn: 'Chiến dịch sẽ dừng và không thể gửi lại sau khi hủy.',
    confirmCancelBtn: 'Xác nhận hủy',
    deleteDraft: 'Xóa bản nháp',
    deleteTitle: 'Xóa bản nháp thông báo?',
    deleteWarn: 'Bản nháp thông báo này sẽ bị xóa vĩnh viễn và không thể hoàn tác.',
    confirmDelete: 'Xóa bản nháp',
    deletedDone: 'Đã xóa bản nháp thông báo.',
    hideInbox: 'Ẩn khỏi hộp thư',
    showInbox: 'Hiện lại',
    hiddenTag: 'Đã ẩn khỏi hộp thư',
    hiddenDone: 'Đã ẩn bản tin khỏi hộp thư người học.',
    shownDone: 'Đã hiện lại bản tin trong hộp thư người học.',
    listTitle: 'Danh sách chiến dịch',
    empty: 'Chưa có thông báo hàng loạt nào.',
    colTitle: 'Tiêu đề',
    colStatus: 'Trạng thái',
    colTime: 'Lịch / gửi lúc',
    colCounts: 'Số liệu gộp (Dự kiến / Đã gửi / Lỗi / Token hỏng / Bỏ qua)',
    colActions: 'Thao tác',
    st_draft: 'Nháp',
    st_scheduled: 'Đã hẹn lịch',
    st_sending: 'Đang gửi',
    st_sent: 'Đã gửi',
    st_cancelled: 'Đã hủy',
    st_failed: 'Lỗi',
    saved: 'Đã lưu thay đổi.',
    confirmed: 'Đã xác nhận chiến dịch.',
    cancelledDone: 'Đã hủy chiến dịch.',
    path_: {
      '/': 'Trang chủ / Học',
      '/luyen-tap-chung': 'Luyện tập',
      '/hoi-thoai': 'Trò chuyện Cu Tít',
      '/ban-be': 'Bạn bè',
      '/ho-so': 'Hồ sơ',
      '/cai-dat/quyen-rieng-tu': 'Cài đặt quyền riêng tư',
      '/gop-y': 'Góp ý'
    } as Record<AnnouncementTargetPath, string>
  },
  en: {
    statsTitle: 'Aggregate summary',
    refresh: 'Refresh',
    providerReady: 'Push provider ready',
    providerOff: 'Push provider not configured (or using log fallback)',
    pushOff: 'Master push switch is currently paused',
    broadcastOff: 'Broadcast push switch is currently paused',
    optedIn: 'Opted-in devices (VI / EN)',
    quota24h: 'Sent in last 24h',
    lastSent: 'Last sent',
    never: 'Never',
    composeTitle: 'Compose broadcast',
    editTitle: 'Edit draft',
    titleVi: 'Title (Vietnamese)',
    bodyVi: 'Message (Vietnamese)',
    titleEn: 'Title (English)',
    bodyEn: 'Message (English)',
    targetPath: 'Open screen on tap',
    localeFilter: 'Audience language',
    inboxAudience: 'Announcements sent successfully to all languages appear in the learner’s Notifications screen.',
    localeAll: 'All (VI + EN)',
    localeVi: 'Vietnamese only',
    localeEn: 'English only',
    saveDraft: 'Save draft',
    saveChanges: 'Save changes',
    newDraft: 'New draft',
    preview: 'Preview',
    previewTitle: 'Notification preview',
    estimated: 'Estimated eligible devices',
    confirmBtn: 'Confirm send / schedule…',
    dialogTitle: 'Confirm broadcast notification',
    dialogWarn: 'Sent only to opted-in devices. Cannot be undone once delivery begins.',
    modeNow: 'Send now',
    modeSchedule: 'Schedule',
    scheduledAt: 'Scheduled time (local)',
    totpLabel: '6-digit authenticator code (TOTP)',
    totpHint: 'Enter the current 6-digit code from the owner authenticator app.',
    totpInvalid: 'Authenticator code must be 6 digits.',
    scheduleInvalid: 'Choose a time at least 2 minutes from now.',
    confirmSend: 'Confirm & send now',
    confirmSchedule: 'Confirm schedule',
    cancel: 'Close',
    cancelCampaign: 'Cancel broadcast',
    cancelTitle: 'Cancel this broadcast?',
    cancelWarn: 'This broadcast will stop and cannot be resumed once cancelled.',
    confirmCancelBtn: 'Confirm cancel',
    deleteDraft: 'Delete draft',
    deleteTitle: 'Delete broadcast draft?',
    deleteWarn: 'This broadcast draft will be permanently deleted and cannot be undone.',
    confirmDelete: 'Delete draft',
    deletedDone: 'Broadcast draft deleted.',
    hideInbox: 'Hide from inbox',
    showInbox: 'Show again',
    hiddenTag: 'Hidden from inbox',
    hiddenDone: 'Broadcast hidden from learner inbox.',
    shownDone: 'Broadcast restored to learner inbox.',
    listTitle: 'Broadcast history',
    empty: 'No broadcast notifications yet.',
    colTitle: 'Title',
    colStatus: 'Status',
    colTime: 'Scheduled / Sent',
    colCounts: 'Totals (Target / Sent / Failed / Invalid / Skipped)',
    colActions: 'Actions',
    st_draft: 'Draft',
    st_scheduled: 'Scheduled',
    st_sending: 'Sending',
    st_sent: 'Sent',
    st_cancelled: 'Cancelled',
    st_failed: 'Failed',
    saved: 'Changes saved.',
    confirmed: 'Broadcast confirmed.',
    cancelledDone: 'Broadcast cancelled.',
    path_: {
      '/': 'Home / Learn',
      '/luyen-tap-chung': 'Practice',
      '/hoi-thoai': 'Cu Tít chat',
      '/ban-be': 'Friends',
      '/ho-so': 'Profile',
      '/cai-dat/quyen-rieng-tu': 'Privacy settings',
      '/gop-y': 'Feedback'
    } as Record<AnnouncementTargetPath, string>
  }
} as const;

type DraftForm = {
  id: string | null;
  titleVi: string;
  bodyVi: string;
  titleEn: string;
  bodyEn: string;
  targetPath: AnnouncementTargetPath;
  localeFilter: BroadcastLocaleFilter;
};

const emptyForm = (): DraftForm => ({
  id: null,
  titleVi: '',
  bodyVi: '',
  titleEn: '',
  bodyEn: '',
  targetPath: '/',
  localeFilter: 'all'
});

function defaultScheduleInput(): string {
  const d = new Date(Date.now() + 15 * 60_000);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Màn quản trị thông báo đẩy hàng loạt (chỉ owner). Chỉ hiển thị số liệu gộp, không PII. */
export function BroadcastsPage({ client }: { client: Client }) {
  const { lang, t } = useI18n();
  const c = COPY[lang];
  const dialogTitleId = useId();
  const deleteDialogTitleId = useId();
  const cancelDialogTitleId = useId();
  const [items, setItems] = useState<BroadcastItem[]>([]);
  const [stats, setStats] = useState<BroadcastStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const titleInput = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState<DraftForm>(emptyForm);
  const [savedForm, setSavedForm] = useState<DraftForm>(emptyForm);
  const content = (value: DraftForm) => JSON.stringify([value.titleVi, value.bodyVi, value.titleEn, value.bodyEn, value.targetPath, value.localeFilter]);
  useUnsavedFlag(content(form) !== content(savedForm));
  const openForm = (next: DraftForm) => {
    setForm(next);
    setSavedForm(next);
  };
  const [preview, setPreview] = useState<BroadcastPreviewResponse | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deletingItem, setDeletingItem] = useState<BroadcastItem | null>(null);
  const [cancellingItem, setCancellingItem] = useState<BroadcastItem | null>(null);
  const [mode, setMode] = useState<'now' | 'schedule'>('now');
  const [scheduledAt, setScheduledAt] = useState(defaultScheduleInput);
  const [totpCode, setTotpCode] = useState('');
  const [dialogError, setDialogError] = useState('');
  const tRef = useRef(t);
  tRef.current = t;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await client.broadcasts();
      setItems(res.items);
      setStats(res.stats);
    } catch (e) {
      setError(errorText(tRef.current, e));
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void load();
  }, [load]);

  const fmtDate = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString(lang === 'vi' ? 'vi-VN' : 'en-US', { dateStyle: 'short', timeStyle: 'short' }) : '—';

  async function saveDraft(e: FormEvent) {
    e.preventDefault();
    if (working) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const payload = {
        titleVi: form.titleVi.trim(),
        bodyVi: form.bodyVi.trim(),
        titleEn: form.titleEn.trim(),
        bodyEn: form.bodyEn.trim(),
        targetPath: form.targetPath,
        localeFilter: form.localeFilter
      };
      const saved = form.id ? await client.updateBroadcast(form.id, payload) : await client.createBroadcast(payload);
      openForm({ ...form, id: saved.id });
      setPreview(null);
      setNotice(c.saved);
      await load();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setWorking(false);
    }
  }

  async function openPreview(id: string) {
    if (working) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      const res = await client.previewBroadcast(id);
      setPreview(res);
      await load();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setWorking(false);
    }
  }

  async function submitConfirm(e: FormEvent) {
    e.preventDefault();
    if (!preview || working) return;
    setDialogError('');
    const code = totpCode.trim();
    if (!/^\d{6}$/.test(code)) {
      setDialogError(c.totpInvalid);
      return;
    }
    let isoSchedule: string | undefined;
    if (mode === 'schedule') {
      const parsed = new Date(scheduledAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() - Date.now() < BROADCAST_LIMITS.minScheduleAheadMs) {
        setDialogError(c.scheduleInvalid);
        return;
      }
      isoSchedule = parsed.toISOString();
    }
    setWorking(true);
    try {
      await client.confirmBroadcast(preview.broadcast.id, {
        mode,
        ...(isoSchedule ? { scheduledAt: isoSchedule } : {}),
        expectedCount: preview.audienceEstimate,
        code
      });
      setConfirmOpen(false);
      setTotpCode('');
      setPreview(null);
      openForm(emptyForm());
      setNotice(c.confirmed);
      await load();
    } catch (err) {
      setDialogError(errorText(t, err));
    } finally {
      setWorking(false);
    }
  }

  async function cancelItem(id: string) {
    if (working) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      await client.cancelBroadcast(id);
      if (preview?.broadcast.id === id) setPreview(null);
      setCancellingItem(null);
      setNotice(c.cancelledDone);
      await load();
    } catch (err) {
      setCancellingItem(null);
      setError(errorText(t, err));
    } finally {
      setWorking(false);
    }
  }

  async function deleteItem(id: string) {
    if (!client.deleteBroadcast || working) return;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      await client.deleteBroadcast(id);
      if (preview?.broadcast.id === id) setPreview(null);
      if (form.id === id) openForm(emptyForm());
      setDeletingItem(null);
      setNotice(c.deletedDone);
      await load();
    } catch (err) {
      setDeletingItem(null);
      setError(errorText(t, err));
    } finally {
      setWorking(false);
    }
  }

  async function toggleVisibility(item: BroadcastItem) {
    if (working) return;
    const hide = !item.hiddenAt;
    setWorking(true);
    setError('');
    setNotice('');
    try {
      await client.setBroadcastVisibility(item.id, { hidden: hide });
      setNotice(hide ? c.hiddenDone : c.shownDone);
      await load();
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setWorking(false);
    }
  }

  const readyToSend = Boolean(stats && stats.providerReady && stats.pushEnabled && stats.broadcastEnabled);

  return (
    <div className="ops-panel broadcast-page">
      <div className="ops-panel-title">
        <h2>{c.statsTitle}</h2>
        <Button type="button" variant="secondary" disabled={loading || working} onClick={() => void load()}>
          {c.refresh}
        </Button>
      </div>

      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status">{notice}</p>}

      {stats && (
        <section className="ops-block" aria-label={c.statsTitle}>
          <div className="broadcast-block-body">
            <p className="muted">
              {!stats.providerReady
                ? c.providerOff
                : !stats.pushEnabled
                  ? c.pushOff
                  : !stats.broadcastEnabled
                    ? c.broadcastOff
                    : c.providerReady}
            </p>
            <p>
              <strong>{c.optedIn}:</strong> {stats.optedInDevices.total} ({stats.optedInDevices.vi} / {stats.optedInDevices.en}) ·{' '}
              <strong>{c.quota24h}:</strong> {stats.sentLast24h} / {stats.maxPerDay} ·{' '}
              <strong>{c.lastSent}:</strong> {stats.lastSentAt ? fmtDate(stats.lastSentAt) : c.never}
            </p>
          </div>
        </section>
      )}

      <div className="content-layout release-layout">
        <section className="ops-block">
          <div className="broadcast-block-head">
            <h3>{form.id ? c.editTitle : c.composeTitle}</h3>
          </div>
          <div className="broadcast-block-body">
            <form onSubmit={(e) => void saveDraft(e)}>
              <fieldset disabled={working} className="content-fieldset">
                <div className="content-fields" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }}>
                  <label>
                    {c.titleVi} ({form.titleVi.length}/{BROADCAST_LIMITS.titleMax})
                    <input
                      ref={titleInput}
                      name="titleVi"
                      required
                      maxLength={BROADCAST_LIMITS.titleMax}
                      value={form.titleVi}
                      onChange={(e) => setForm({ ...form, titleVi: e.target.value })}
                    />
                  </label>
                  <label>
                    {c.bodyVi} ({form.bodyVi.length}/{BROADCAST_LIMITS.bodyMax})
                    <textarea
                      name="bodyVi"
                      rows={2}
                      required
                      maxLength={BROADCAST_LIMITS.bodyMax}
                      value={form.bodyVi}
                      onChange={(e) => setForm({ ...form, bodyVi: e.target.value })}
                    />
                  </label>
                  <label>
                    {c.titleEn} ({form.titleEn.length}/{BROADCAST_LIMITS.titleMax})
                    <input
                      name="titleEn"
                      required
                      maxLength={BROADCAST_LIMITS.titleMax}
                      value={form.titleEn}
                      onChange={(e) => setForm({ ...form, titleEn: e.target.value })}
                    />
                  </label>
                  <label>
                    {c.bodyEn} ({form.bodyEn.length}/{BROADCAST_LIMITS.bodyMax})
                    <textarea
                      name="bodyEn"
                      rows={2}
                      required
                      maxLength={BROADCAST_LIMITS.bodyMax}
                      value={form.bodyEn}
                      onChange={(e) => setForm({ ...form, bodyEn: e.target.value })}
                    />
                  </label>
                  <label>
                    {c.targetPath}
                    <select
                      name="targetPath"
                      value={form.targetPath}
                      onChange={(e) => setForm({ ...form, targetPath: e.target.value as AnnouncementTargetPath })}
                    >
                      {ANNOUNCEMENT_TARGET_PATHS.map((p) => (
                        <option key={p} value={p}>{c.path_[p]}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {c.localeFilter}
                    <select
                      name="localeFilter"
                      value={form.localeFilter}
                      onChange={(e) => setForm({ ...form, localeFilter: e.target.value as BroadcastLocaleFilter })}
                    >
                      <option value="all">{c.localeAll}</option>
                      <option value="vi">{c.localeVi}</option>
                      <option value="en">{c.localeEn}</option>
                    </select>
                    <span className="small muted">{c.inboxAudience}</span>
                  </label>
                </div>
                <div className="row gap content-actions">
                  <Button type="submit" disabled={working}>{form.id ? c.saveChanges : c.saveDraft}</Button>
                  {form.id && (
                    <Button type="button" variant="secondary" disabled={working} onClick={() => void openPreview(form.id!)}>
                      {c.preview}
                    </Button>
                  )}
                </div>
              </fieldset>
            </form>
          </div>
        </section>

        <section className="ops-block" aria-live="polite">
          <h3>{c.previewTitle}</h3>
          <div className="broadcast-block-body">
            {preview ? (
              <>
                <p>
                  <strong>{c.estimated}:</strong> {preview.audienceEstimate} ({preview.byLocale.vi} VI / {preview.byLocale.en} EN)
                </p>
                <article className="broadcast-preview-card">
                  <small className="muted">VI · {c.path_[preview.preview.vi.path]}</small>
                  <strong>{preview.preview.vi.title}</strong>
                  <p>{preview.preview.vi.body}</p>
                </article>
                <article className="broadcast-preview-card">
                  <small className="muted">EN · {c.path_[preview.preview.en.path]}</small>
                  <strong>{preview.preview.en.title}</strong>
                  <p>{preview.preview.en.body}</p>
                </article>
                {preview.broadcast.status === 'draft' && (
                  <div className="row gap content-actions">
                    <Button
                      type="button"
                      disabled={working || !readyToSend}
                      onClick={() => { setDialogError(''); setTotpCode(''); setConfirmOpen(true); }}
                    >
                      {c.confirmBtn}
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <p className="muted">{c.preview}</p>
            )}
          </div>
        </section>
      </div>

      <section className="ops-block">
        <div className="broadcast-block-head">
          <h3>{c.listTitle}</h3>
          <Button type="button" variant="secondary" disabled={working} onClick={() => {
            if (form.id) {
              openForm(emptyForm());
              setPreview(null);
            }
            titleInput.current?.focus();
          }}>{c.newDraft}</Button>
        </div>
        {!items.length ? (
          <div className="broadcast-block-body">
            {loading && !items.length ? <p role="status">{t('loading')}</p> : null}
            {!loading && !items.length ? <p className="muted">{c.empty}</p> : null}
          </div>
        ) : null}
        <div className="broadcast-list">
          {items.map((item) => (
            <article key={item.id} className="broadcast-item">
              <strong>{lang === 'vi' ? item.titleVi : item.titleEn}</strong>
              <p className="muted">
                {c[`st_${item.status}`]}
                {item.hiddenAt ? ` · ${c.hiddenTag}` : ''} · {c.path_[item.targetPath]} · {item.localeFilter.toUpperCase()} ·{' '}
                {fmtDate(item.sentAt ?? item.scheduledAt ?? item.createdAt)}
              </p>
              <p className="small muted">
                {c.colCounts}: {item.targetCount} / {item.sentCount} / {item.failedCount} / {item.invalidTokenCount} / {item.skippedCount}
              </p>
              <div className="row gap content-actions">
                {item.status === 'draft' && (
                  <>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={working}
                      onClick={() => {
                        openForm({
                          id: item.id,
                          titleVi: item.titleVi,
                          bodyVi: item.bodyVi,
                          titleEn: item.titleEn,
                          bodyEn: item.bodyEn,
                          targetPath: item.targetPath,
                          localeFilter: item.localeFilter
                        });
                        setPreview(null);
                      }}
                    >
                      {c.editTitle}
                    </Button>
                    <Button type="button" variant="secondary" disabled={working} onClick={() => void openPreview(item.id)}>
                      {c.preview}
                    </Button>
                    {client.deleteBroadcast && (
                      <Button type="button" variant="secondary" disabled={working} onClick={() => setDeletingItem(item)}>
                        {c.deleteDraft}
                      </Button>
                    )}
                  </>
                )}
                {(item.status === 'draft' || item.status === 'scheduled' || item.status === 'sending') && (
                  <Button type="button" variant="secondary" disabled={working} onClick={() => setCancellingItem(item)}>
                    {c.cancelCampaign}
                  </Button>
                )}
                {item.status === 'sent' && ((item.localeFilter === 'all' && item.sentCount > 0) || Boolean(item.hiddenAt)) && (
                  <Button type="button" variant="secondary" disabled={working} onClick={() => void toggleVisibility(item)}>
                    {item.hiddenAt ? c.showInbox : c.hideInbox}
                  </Button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>

      {preview && (
        <CaseDialog open={confirmOpen} labelledBy={dialogTitleId} onClose={() => !working && setConfirmOpen(false)} className="release-confirm">
          <h3 id={dialogTitleId} className="broadcast-dialog-title">{c.dialogTitle}</h3>
          <p className="muted">{c.dialogWarn}</p>
          <p>
            <strong>{preview.preview.vi.title}</strong> / <strong>{preview.preview.en.title}</strong>
          </p>
          <p>
            {c.estimated}: <strong>{preview.audienceEstimate}</strong>
          </p>
          <form onSubmit={(e) => void submitConfirm(e)}>
            <fieldset disabled={working} className="content-fieldset broadcast-confirm-fieldset">
              <div className="broadcast-mode-group">
                <label className="broadcast-radio">
                  <input type="radio" name="mode" checked={mode === 'now'} onChange={() => setMode('now')} />
                  <span>{c.modeNow}</span>
                </label>
                <label className="broadcast-radio">
                  <input type="radio" name="mode" checked={mode === 'schedule'} onChange={() => setMode('schedule')} />
                  <span>{c.modeSchedule}</span>
                </label>
              </div>
              {mode === 'schedule' && (
                <label>
                  {c.scheduledAt}
                  <input type="datetime-local" required value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
                </label>
              )}
              <label>
                {c.totpLabel}
                <input
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </label>
              <p className="small muted">{c.totpHint}</p>
              {dialogError && <p role="alert" className="error">{dialogError}</p>}
              <div className="row gap content-actions">
                <Button type="submit" disabled={working}>
                  {mode === 'now' ? c.confirmSend : c.confirmSchedule}
                </Button>
                <Button type="button" variant="secondary" disabled={working} onClick={() => setConfirmOpen(false)}>
                  {c.cancel}
                </Button>
              </div>
            </fieldset>
          </form>
        </CaseDialog>
      )}

      <CaseDialog open={deletingItem !== null} labelledBy={deleteDialogTitleId} closeLabel={c.cancel} closeDisabled={working} onClose={() => setDeletingItem(null)} className="release-confirm">
        {deletingItem && (
          <>
            <h3 id={deleteDialogTitleId} className="broadcast-dialog-title">{c.deleteTitle}</h3>
            <p><strong>{lang === 'vi' ? deletingItem.titleVi : deletingItem.titleEn}</strong></p>
            <p className="muted">{c.deleteWarn}</p>
            <div className="row gap content-actions">
              <Button type="button" variant="secondary" disabled={working} onClick={() => setDeletingItem(null)}>
                {c.cancel}
              </Button>
              <Button type="button" variant="danger" busy={working} onClick={() => void deleteItem(deletingItem.id)}>
                {c.confirmDelete}
              </Button>
            </div>
          </>
        )}
      </CaseDialog>

      <CaseDialog open={cancellingItem !== null} labelledBy={cancelDialogTitleId} closeLabel={c.cancel} onClose={() => !working && setCancellingItem(null)} className="release-confirm">
        {cancellingItem && (
          <>
            <h3 id={cancelDialogTitleId} className="broadcast-dialog-title">{c.cancelTitle}</h3>
            <p><strong>{lang === 'vi' ? cancellingItem.titleVi : cancellingItem.titleEn}</strong></p>
            <p className="muted">{c.cancelWarn}</p>
            <div className="row gap content-actions">
              <Button type="button" disabled={working} onClick={() => void cancelItem(cancellingItem.id)}>
                {c.confirmCancelBtn}
              </Button>
              <Button type="button" variant="secondary" disabled={working} onClick={() => setCancellingItem(null)}>
                {c.cancel}
              </Button>
            </div>
          </>
        )}
      </CaseDialog>
    </div>
  );
}
