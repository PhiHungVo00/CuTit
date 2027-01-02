import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ProfileReportField, ReportCreate } from '@vietlearning/contracts/api';
import type { SocialClient } from '../client/types';
import { errCode, errStatus } from '../client/errors';
import { defineMessages } from '@vietlearning/state';
import { BanIcon, CloseIcon, FlagIcon, UserAlertIcon } from '../chat/icons';
import { useT } from '../i18n';
import { card, input, Notice, primaryBtn, secondaryBtn } from '../ui';

const scrimStyle: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 50,
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  background: 'rgba(38, 62, 50, 0.43)'
};
const sheetStyle: CSSProperties = {
  width: '100%',
  maxWidth: 480,
  maxHeight: '85dvh',
  display: 'flex',
  flexDirection: 'column',
  background: 'var(--ct-surface)',
  color: 'var(--ct-ink)',
  borderRadius: '24px 24px 0 0',
  padding: '8px 16px calc(12px + env(safe-area-inset-bottom))',
  boxShadow: '0 -8px 32px rgba(29, 58, 43, 0.12)',
  outline: 'none',
  overflowY: 'auto'
};
const grabStyle: CSSProperties = {
  width: 34,
  height: 4,
  borderRadius: 8,
  background: 'var(--ct-line-strong)',
  margin: '0 auto 5px',
  flex: '0 0 auto'
};
const sheetHeadStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 8,
  paddingBottom: 6
};
const closeBtnStyle: CSSProperties = {
  width: 44,
  height: 44,
  flex: '0 0 44px',
  borderRadius: '50%',
  border: 0,
  background: 'var(--ct-surface-2)',
  color: 'var(--ct-accent)',
  display: 'inline-grid',
  placeItems: 'center',
  padding: 0
};
const sheetRowStyle = (danger = false): CSSProperties => ({
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  textAlign: 'left',
  minHeight: 58,
  padding: '8px 0',
  fontWeight: 600,
  fontSize: 15,
  background: 'transparent',
  border: 0,
  borderTop: '1px solid var(--ct-line)',
  color: danger ? 'var(--ct-danger)' : 'var(--ct-ink)',
  cursor: 'pointer'
});
const tileStyle = (danger = false): CSSProperties => ({
  width: 36,
  height: 36,
  flex: '0 0 36px',
  borderRadius: 11,
  display: 'grid',
  placeItems: 'center',
  background: danger ? 'var(--ct-danger-soft)' : 'var(--ct-surface-2)',
  color: danger ? 'var(--ct-danger)' : 'var(--ct-accent)'
});
const dangerBtnStyle: CSSProperties = {
  width: '100%',
  minHeight: 48,
  borderRadius: 14,
  border: 0,
  background: 'var(--ct-danger)',
  color: 'var(--ct-accent-ink)',
  fontWeight: 800,
  fontSize: 15,
  padding: '0 16px'
};

function ActionSheet({ label, title, closeLabel, onClose, children }: {
  label: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    sheetRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus();
    };
  }, []);

  const node = (
    <div style={scrimStyle} onClick={() => onCloseRef.current()}>
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="cu cu-social"
        style={sheetStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <span aria-hidden="true" style={grabStyle} />
        <div style={sheetHeadStyle}>
          <h2 style={{ margin: 0, fontSize: 20, fontFamily: 'var(--display)', fontWeight: 800, color: 'var(--ct-heading)', minWidth: 0, overflowWrap: 'anywhere' }}>{title}</h2>
          <button type="button" aria-label={closeLabel} style={closeBtnStyle} onClick={() => onCloseRef.current()}>
            <CloseIcon />
          </button>
        </div>
        {children}
      </div>
    </div>
  );

  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}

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
export function ReportForm({ client, target, onClose, embedded = false }: { client: SocialClient; target: ReportTarget; onClose: () => void; embedded?: boolean }) {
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
    const done = (
      <>
        <Notice>{t('safety.sent')}</Notice>
        <button type="button" className={secondaryBtn} onClick={onClose}>
          {t('back')}
        </button>
      </>
    );
    return embedded ? (
      <div className="stack">{done}</div>
    ) : (
      <section role="dialog" aria-modal="false" aria-label={t('safety.report')} className={card}>
        {done}
      </section>
    );
  }

  const form = (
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
  );
  return embedded ? (
    <div>{form}</div>
  ) : (
    <section role="dialog" aria-modal="false" aria-label={t('safety.reportTitle', { name: target.name })} className={card}>
      {form}
    </section>
  );
}

/**
 * Bảng trượt từ dưới lên cho menu "..." của cuộc trò chuyện 1-1: báo cáo tin nhắn, báo cáo hồ sơ,
 * chặn (màu đỏ, luôn có bước xác nhận trước khi thực hiện).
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

  const title = view === 'report' || view === 'profile'
    ? t('safety.reportTitle', { name: peer.displayName })
    : view === 'block'
      ? t('safety.block')
      : peer.displayName;

  return (
    <ActionSheet label={view === 'report' || view === 'profile' ? title : t('safety.menu')} title={title} closeLabel={t('safety.close')} onClose={onClose}>
      {view === 'menu' && (
        <div>
          <button type="button" style={sheetRowStyle(false)} onClick={() => setView('report')}>
            <span aria-hidden="true" style={tileStyle(false)}>
              <FlagIcon />
            </span>
            <span>{t('safety.report')}</span>
          </button>
          <button type="button" style={sheetRowStyle(false)} onClick={() => setView('profile')}>
            <span aria-hidden="true" style={tileStyle(false)}>
              <UserAlertIcon />
            </span>
            <span>{t('safety.reportProfile')}</span>
          </button>
          <button type="button" style={sheetRowStyle(true)} onClick={() => setView('block')}>
            <span aria-hidden="true" style={tileStyle(true)}>
              <BanIcon />
            </span>
            <span>{t('safety.block')}</span>
          </button>
        </div>
      )}
      {view === 'block' && (
        <div className="stack" style={{ paddingTop: 8, borderTop: '1px solid var(--ct-line)' }}>
          <p className="m-0 text-[15px] text-ink">{t('safety.blockConfirm', { name: peer.displayName })}</p>
          {err && <Notice tone="error">{err}</Notice>}
          <button type="button" style={dangerBtnStyle} disabled={busy} onClick={() => void doBlock()}>
            {t('safety.blockYes')}
          </button>
          <button type="button" className={secondaryBtn} disabled={busy} onClick={onClose}>
            {t('safety.cancel')}
          </button>
        </div>
      )}
      {view === 'report' && (
        <div style={{ paddingTop: 8, borderTop: '1px solid var(--ct-line)' }}>
          <ReportForm embedded client={client} target={{ type: 'message', conversationId: cid, reportedUserId: peer.id, name: peer.displayName }} onClose={onClose} />
        </div>
      )}
      {view === 'profile' && (
        <div style={{ paddingTop: 8, borderTop: '1px solid var(--ct-line)' }}>
          <ReportForm embedded client={client} target={{ type: 'profile', reportedUserId: peer.id, conversationId: cid, name: peer.displayName }} onClose={onClose} />
        </div>
      )}
    </ActionSheet>
  );
}
