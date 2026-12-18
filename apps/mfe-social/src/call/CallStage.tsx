import type { ReactNode } from 'react';
import { Avatar } from '../avatar';
import '@vietlearning/ui/cu-call.css';

const PATHS = {
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12z',
  video: 'M4 6h10a2 2 0 0 1 2 2v2.5l5-3v9l-5-3V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
  phone: 'M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.6 3.6a1 1 0 0 1-.25 1z',
  chat: 'M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm1 3v2h14V7zm0 4v2h9v-2z',
  back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
  bars: 'M4 20h3v-6H4zm6 0h3V9h-3zm6 0h3V4h-3z',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0z',
  flip: 'M19 8l-4 4h3a6 6 0 0 1-8.8 5.3l-1.46 1.46A8 8 0 0 0 20 12h3zM6 12a6 6 0 0 1 8.8-5.3l1.46-1.46A8 8 0 0 0 4 12H1l4 4 4-4z'
} as const;

/** Biểu tượng đặc (tô theo màu chữ); `hang` = tai nghe úp (kết thúc cuộc gọi) */
export function Ico({ n, hang }: { n: keyof typeof PATHS; hang?: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
      <path d={PATHS[n]} transform={hang ? 'rotate(135 12 12)' : undefined} />
    </svg>
  );
}

/** Cu Tít mới (cắt từ bộ ảnh của chủ dự án, nằm ở public/img; thay tệp là đổi hình, không cần sửa mã) */
export const CU_POSE = { chao: '/img/cu-tit-moi-chao.webp', nghi: '/img/cu-tit-moi-nghi.webp', vui: '/img/cu-tit-moi-vui.webp' } as const;

/**
 * Khung cuộc gọi toàn màn hình theo mẫu thiết kế: nền kem, nút quay lại tròn ở góc trên trái, tên lớn + chip/trạng thái,
 * avatar tròn lớn (ảnh thật của người gọi nếu có, không thì chữ cái đầu; `ring` = vòng sóng khi đổ chuông), thẻ gợi ý, nút ở đáy.
 */
export function CallStage({ title, status, pill, preparing, avatar, avatarId, blue, ring, onBack, backLabel, role, label, children, bar }: { title: string; status?: ReactNode; pill?: boolean; preparing?: boolean; avatar?: string; avatarId?: string; blue?: boolean; ring?: boolean; onBack?: () => void; backLabel?: string; role?: 'alertdialog'; label?: string; children?: ReactNode; bar?: ReactNode }) {
  return (
    <div className={preparing ? 'cu call-stage call-prep' : 'cu call-stage'} role={role} aria-label={label}>
      {onBack && (
        <button type="button" className="stage-back" aria-label={backLabel} onClick={onBack}>
          <Ico n="back" />
        </button>
      )}
      <header>
        <h1>{title}</h1>
        {status && <p className={pill ? 'chip' : undefined}>{status}</p>}
      </header>
      {avatar !== undefined && (
        <div className={ring ? 'av-wrap pulse' : 'av-wrap'}>
          <Avatar userId={avatarId} name={avatar} cls={blue ? 'av blue' : 'av'} fallback={preparing && !avatar ? <Ico n="person" /> : undefined} />
        </div>
      )}
      {children}
      {bar && <div className="stage-bar">{bar}</div>}
    </div>
  );
}

/** Nút tròn có nhãn chữ bên dưới (nhãn đọc đã nằm trong nút); `big` = nút lớn của cuộc gọi đến */
export function Ctl({ caption, big, children }: { caption: string; big?: boolean; children: ReactNode }) {
  return (
    <div className={big ? 'ctl big' : 'ctl'}>
      {children}
      <span aria-hidden="true">{caption}</span>
    </div>
  );
}

/** Thẻ gợi ý theo mẫu: Cu Tít bên trái, đường dọc, rồi câu ngắn (kèm biểu tượng `icon` nếu có) */
export function Hint({ pose, icon, text }: { pose: keyof typeof CU_POSE; icon?: ReactNode; text: string }) {
  return (
    <div className="hint">
      <img src={CU_POSE[pose]} alt="" width={96} height={96} />
      <p role="status">
        {icon}
        {text}
      </p>
    </div>
  );
}
