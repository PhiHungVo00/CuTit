import { useState } from 'react';
import type { ProfileReportField, ReportCreate } from '@vietlearning/contracts/api';
import type { SocialClient } from '../client/types';
import { errCode, errStatus } from '../client/errors';
import { defineMessages } from '@vietlearning/state';
import { useT } from '../i18n';
import { card, input, Notice, primaryBtn, secondaryBtn } from '../ui';

// Chữ chỉ biểu mẫu chặn/báo cáo dùng: để cùng chunk lười này, không nặng màn Tin nhắn
const { useT: useLocalT } = defineMessages(
  {
    'safety.reportProfile': 'Báo cáo hồ sơ',
    'safety.reportTitle': 'Báo cáo {name}',
    'safety.reportWho': 'Báo cáo ai?',
    'safety.wholeGroup': 'Cả nhóm',
    'safety.reportWhy': 'Lý do',
    'safety.profileField': 'Phần cần báo cáo',
    'safety.field.photo': 'Ảnh đại diện',
    'safety.field.display_name': 'Tên hiển thị',
    'safety.field.handle': 'Tên bạn bè',
    'safety.unsupported': 'Máy chủ chưa hỗ trợ loại báo cáo này. Bạn thử cập nhật hoặc báo qua mục Góp ý nhé.',
    'safety.reason.spam': 'Làm phiền, quảng cáo',
    'safety.reason.harassment': 'Quấy rối, xúc phạm',
    'safety.reason.sexual': 'Nội dung nhạy cảm',
    'safety.reason.minor_safety': 'Liên quan an toàn của trẻ em',
    'safety.reason.scam': 'Lừa đảo',
    'safety.reason.other': 'Lý do khác',
    'safety.note': 'Ghi chú thêm (không bắt buộc)',
    'safety.send': 'Gửi báo cáo',
    'safety.sent': 'Cảm ơn bạn. Chúng mình sẽ xem xét báo cáo này.',
    'safety.limit': 'Hôm nay bạn đã báo cáo khá nhiều. Hãy thử lại vào ngày mai.'
  },
  {
    'safety.reportProfile': 'Report profile',
    'safety.reportTitle': 'Report {name}',
    'safety.reportWho': 'Who to report?',
    'safety.wholeGroup': 'Whole group',
    'safety.reportWhy': 'Reason',
    'safety.profileField': 'What to report',
    'safety.field.photo': 'Profile photo',
    'safety.field.display_name': 'Display name',
    'safety.field.handle': 'Handle',
    'safety.unsupported': 'This server does not support this report type yet. Try updating or send feedback instead.',
    'safety.reason.spam': 'Spam or ads',
    'safety.reason.harassment': 'Harassment or insults',
    'safety.reason.sexual': 'Sensitive content',
    'safety.reason.minor_safety': 'Child safety concern',
    'safety.reason.scam': 'Scam',
    'safety.reason.other': 'Something else',
    'safety.note': 'More details (optional)',
    'safety.send': 'Send report',
    'safety.sent': 'Thank you. We will review this report.',
    'safety.limit': 'You have sent many reports today. Please try again tomorrow.'
  }
);

const LOCAL_KEYS: Record<string, true> = {
  'safety.reportProfile': true,
  'safety.reportTitle': true,
  'safety.reportWho': true,
  'safety.wholeGroup': true,
  'safety.reportWhy': true,
  'safety.profileField': true,
  'safety.field.photo': true,
  'safety.field.display_name': true,
  'safety.field.handle': true,
  'safety.unsupported': true,
  'safety.reason.spam': true,
  'safety.reason.harassment': true,
  'safety.reason.sexual': true,
  'safety.reason.minor_safety': true,
  'safety.reason.scam': true,
  'safety.reason.other': true,
  'safety.note': true,
  'safety.send': true,
  'safety.sent': true,
  'safety.limit': true
};

type Reason = ReportCreate['reason'];
const REASONS: Reason[] = ['spam', 'harassment', 'sexual', 'minor_safety', 'scam', 'other'];
const PROFILE_FIELDS: ProfileReportField[] = ['photo', 'display_name', 'handle'];

export type ReportTarget =
  | { type: 'message'; conversationId: string; reportedUserId: string; name: string }
  | { type: 'profile'; reportedUserId: string; conversationId?: string; name: string }
  | { type: 'group'; conversationId: string; name: string; members?: { id: string; displayName: string }[] }
  | { type: 'call'; callId: string; reportedUserId?: string; name: string };

function buildReportPayload(target: ReportTarget, reason: Reason, note: string, profileField?: ProfileReportField, reportedUserId?: string): ReportCreate {
  const trimmed = note.trim();
  const extra = trimmed ? { note: trimmed } : {};
  if (target.type === 'profile') {
    return {
      targetType: 'profile',
      reportedUserId: target.reportedUserId,
      ...(profileField ? { targetField: profileField } : {}),
      ...(target.conversationId ? { conversationId: target.conversationId } : {}),
      reason,
      ...extra
    };
  }
  if (target.type === 'group') {
    return {
      targetType: 'group',
      conversationId: target.conversationId,
      ...(reportedUserId ? { reportedUserId } : {}),
      reason,
      ...extra
    };
  }
  if (target.type === 'call') {
    return {
      targetType: 'call',
      callId: target.callId,
      ...(target.reportedUserId ? { reportedUserId: target.reportedUserId } : {}),
      reason,
      ...extra
    };
  }
  return { conversationId: target.conversationId, reportedUserId: target.reportedUserId, reason, ...extra };
}

/**
 * Biểu mẫu báo cáo dùng chung cho tin nhắn, hồ sơ (ảnh/tên/handle), nhóm chat và cuộc gọi.
 * Chỉ dùng lớp sẵn có của `../ui` (không thêm CSS mới). Nếu Gateway cũ (404/400) chưa hỗ trợ loại báo cáo mới thì báo lỗi nhẹ.
 */
export function ReportForm({ client, target, onClose }: { client: SocialClient; target: ReportTarget; onClose: () => void }) {
  const shared = useT();
  const local = useLocalT();
  const t = (k: string, vars?: Record<string, string | number>) =>
    (k in LOCAL_KEYS ? local(k as never, vars) : shared(k as never, vars));
  const [sent, setSent] = useState(false);
  const [reason, setReason] = useState<Reason | ''>('');
  const [profileField, setProfileField] = useState<ProfileReportField>('photo');
  const [reportedUserId, setReportedUserId] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const doReport = async () => {
    if (!reason) return;
    setBusy(true);
    setErr(null);
    try {
      await client.rest.report(
        buildReportPayload(
          target,
          reason,
          note,
          target.type === 'profile' ? profileField : undefined,
          target.type === 'group' ? reportedUserId : undefined
        )
      );
      setSent(true);
    } catch (e) {
      const code = errCode(e);
      const status = errStatus(e);
      if (code === 'report_limit') setErr(t('safety.limit'));
      else if (target.type !== 'message' && !(target.type === 'group' && reportedUserId) && (code === 'invalid_request' || (status === 404 && !code))) setErr(t('safety.unsupported'));
      else setErr(t('failed'));
    }
    setBusy(false);
  };

  if (sent) {
    return (
      <section role="dialog" aria-modal="false" aria-label={t('safety.report')} className={card}>
        <Notice>{t('safety.sent')}</Notice>
        <button type="button" className={secondaryBtn} onClick={onClose}>
          {t('back')}
        </button>
      </section>
    );
  }

  return (
    <section role="dialog" aria-modal="false" aria-label={t('safety.reportTitle', { name: target.name })} className={card}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void doReport();
        }}
      >
        {target.type === 'group' && target.members && target.members.length > 0 && (
          <label htmlFor="report-member" className="flex flex-col gap-1 text-[15px] font-bold text-ink-soft">
            {t('safety.reportWho')}
            <select id="report-member" className={input} value={reportedUserId} onChange={(e) => setReportedUserId(e.target.value)}>
              <option value="">{t('safety.wholeGroup')}</option>
              {target.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName}
                </option>
              ))}
            </select>
          </label>
        )}
        {target.type === 'profile' && (
          <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
            <legend className="mb-1 p-0 text-[15px] font-bold text-ink-soft">{t('safety.profileField')}</legend>
            {PROFILE_FIELDS.map((f) => (
              <label key={f} className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
                <input type="radio" name="profileField" value={f} checked={profileField === f} onChange={() => setProfileField(f)} className="size-5" />
                {t(`safety.field.${f}`)}
              </label>
            ))}
          </fieldset>
        )}
        <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
          <legend className="mb-1 p-0 text-[15px] font-bold text-ink-soft">{t('safety.reportTitle', { name: target.name })}</legend>
          {REASONS.map((r) => (
            <label key={r} className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
              <input type="radio" name="reason" value={r} checked={reason === r} onChange={() => setReason(r)} className="size-5" />
              {t(`safety.reason.${r}`)}
            </label>
          ))}
        </fieldset>
        <label htmlFor="report-note" className="text-sm text-ink-soft">
          {t('safety.note')}
        </label>
        <textarea id="report-note" className={input} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        {err && <Notice tone="error">{err}</Notice>}
        <button type="submit" className={primaryBtn} disabled={!reason || busy}>
          {t('safety.send')}
        </button>
        <button type="button" className="min-h-11 font-bold text-ink-soft" onClick={onClose}>
          {t('safety.cancel')}
        </button>
      </form>
    </section>
  );
}

/**
 * Bảng chặn / báo cáo của một cuộc trò chuyện 1-1. Chặn có xác nhận (xóa bạn, không nhắn riêng nữa);
 * báo cáo tin nhắn hoặc hồ sơ (ảnh, tên hiển thị, handle) và chỉ nói "đã gửi", không cho biết gì về xử lý.
 */
export function BlockReport({ client, cid, peer, onClose, onBlocked }: { client: SocialClient; cid: string; peer: { id: string; displayName: string }; onClose: () => void; onBlocked: () => void }) {
  const shared = useT();
  const local = useLocalT();
  const t = (k: string, vars?: Record<string, string | number>) =>
    (k in LOCAL_KEYS ? local(k as never, vars) : shared(k as never, vars));
  const [view, setView] = useState<'menu' | 'block' | 'report' | 'profile'>('menu');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const doBlock = async () => {
    setBusy(true);
    setErr(null);
    try {
      await client.rest.blockUser(peer.id);
      onBlocked();
    } catch {
      setBusy(false);
      setErr(t('failed'));
    }
  };

  if (view === 'report') {
    return <ReportForm client={client} target={{ type: 'message', conversationId: cid, reportedUserId: peer.id, name: peer.displayName }} onClose={onClose} />;
  }
  if (view === 'profile') {
    return <ReportForm client={client} target={{ type: 'profile', reportedUserId: peer.id, conversationId: cid, name: peer.displayName }} onClose={onClose} />;
  }

  return (
    <section role="dialog" aria-modal="false" aria-label={t('safety.menu')} className={card}>
      {view === 'menu' && (
        <>
          <button type="button" className={secondaryBtn} onClick={() => setView('report')}>
            {t('safety.report')}
          </button>
          <button type="button" className={secondaryBtn} onClick={() => setView('profile')}>
            {t('safety.reportProfile')}
          </button>
          <button type="button" className={secondaryBtn} onClick={() => setView('block')}>
            {t('safety.block')}
          </button>
          <button type="button" className="min-h-11 font-bold text-ink-soft" onClick={onClose}>
            {t('safety.cancel')}
          </button>
        </>
      )}
      {view === 'block' && (
        <>
          <p className="m-0 text-[15px] text-ink">{t('safety.blockConfirm', { name: peer.displayName })}</p>
          {err && <Notice tone="error">{err}</Notice>}
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => void doBlock()}>
            {t('safety.blockYes')}
          </button>
          <button type="button" className="min-h-11 font-bold text-ink-soft" onClick={onClose}>
            {t('safety.cancel')}
          </button>
        </>
      )}
    </section>
  );
}
