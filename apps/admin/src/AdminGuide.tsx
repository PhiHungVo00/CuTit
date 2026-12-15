import { useEffect, useId, useRef, useState } from 'react';
import type { AdminSessionInfo } from '@vietlearning/contracts/api';
import { canReviewContent } from './content/permissions.js';
import { useI18n } from './i18n.js';
import './admin-guide.css';

type Topic = 'queue' | 'chat' | 'audit' | 'content' | 'units' | 'release' | 'import';
type Entry = { id: Topic; label: string };

const copy = {
  vi: {
    title: 'Hướng dẫn quản trị',
    first: 'Lần đầu vào Quản trị? Xem nhanh các mục bạn có quyền sử dụng.',
    skip: 'Bỏ qua',
    heading: 'Bạn có thể làm gì?',
    note: 'Chọn một mục để mở. Hướng dẫn không thay đổi nội dung hay dữ liệu. Nếu trình duyệt cho phép lưu, việc bỏ qua chỉ được ghi nhớ tại đây.',
    current: 'Đang mở',
    open: (name: string) => `Mở ${name}`,
    topics: {
      queue: 'Lọc góp ý theo trạng thái hoặc loại. Mở một phiếu để xem chi tiết, đổi trạng thái và gửi lời nhắn.',
      chat: 'Đọc báo cáo và phần tin nhắn được lưu kèm. Xem kỹ bằng chứng trước khi cảnh báo hoặc giới hạn chat.',
      content: 'Tìm từ, câu, chủ đề, hình và âm thanh. Soạn bản nháp, kiểm tra rồi gửi duyệt.',
      units: 'Xếp thứ tự chủ đề, bài học và bài tập. Dùng Xem trước để thử bài như người học.',
      import: 'Dùng tệp mẫu hoặc chọn tệp của bạn. Xem trước từng dòng và chọn mục lưu vào bản nháp.',
      release: 'Xem mục đã duyệt và kiểm tra lỗi trước khi phát hành cho người học.',
      audit: 'Xem ai đã thực hiện thao tác gì và vào lúc nào. Dùng Tải thêm để xem các mục cũ.',
    },
    review: 'Có thể duyệt hoặc trả lại nội dung chờ duyệt.',
    rollback: 'Chủ app có thể quay về bản phát hành trước.',
  },
  en: {
    title: 'Admin guide',
    first: 'New to Admin? See what you have permission to use.',
    skip: 'Skip',
    heading: 'What can you do?',
    note: 'Choose a section to open it. This guide does not change content or data. If storage is allowed, skipping is remembered only in this browser.',
    current: 'Open now',
    open: (name: string) => `Open ${name}`,
    topics: {
      queue: 'Filter feedback by status or type. Open an item to read it, update its status and send a message.',
      chat: 'Read a report and its saved message excerpt. Check the evidence before issuing a warning or restricting chat.',
      content: 'Find words, sentences, units, images and audio. Write a draft, check it and submit it for review.',
      units: 'Reorder units, lessons and exercises. Use Preview to try a lesson as a learner.',
      import: 'Use a template or choose your own file. Preview each row and select which items to save as drafts.',
      release: 'Review approved material and check for errors before publishing it to learners.',
      audit: 'See who did what and when. Use Load more to view older entries.',
    },
    review: 'You can also approve or return content awaiting review.',
    rollback: 'The app owner can roll back to a previous release.',
  },
};

export function guideScope(info: AdminSessionInfo) {
  return JSON.stringify([info.userIdShort, [...new Set(info.roles)].sort()]);
}

/** Mục hướng dẫn nhận cùng danh sách đã lọc quyền với menu, không tự suy đoán quyền từ cờ lần đầu. */
export function AdminGuide({ info, entries, current, onOpen }: {
  info: AdminSessionInfo;
  entries: readonly Entry[];
  current: Topic;
  onOpen: (id: Topic) => void;
}) {
  const { lang } = useI18n();
  const labels = copy[lang];
  // App đặt key theo tài khoản + vai trò để không mang trạng thái mở/đóng sang một phiên khác.
  const scope = guideScope(info);
  const [first, setFirst] = useState(false);
  const [open, setOpen] = useState(false);
  const guideId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const storageKey = useRef<string>();
  const acknowledged = useRef(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        // Chỉ lưu cờ UI dưới khóa băm cục bộ, không lưu mã tài khoản thô, vai trò hay phiên đăng nhập.
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(scope));
        if (!active) return;
        const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
        storageKey.current = `cutit:admin-guide:v1:${hash}`;
        if (acknowledged.current) localStorage.setItem(storageKey.current, '1');
        else setFirst(localStorage.getItem(storageKey.current) !== '1');
      } catch {
        if (active && !acknowledged.current) setFirst(true);
      }
    })();
    return () => { active = false; };
  }, [scope]);

  function acknowledge() {
    if (acknowledged.current) return;
    acknowledged.current = true;
    setFirst(false);
    try { if (storageKey.current) localStorage.setItem(storageKey.current, '1'); }
    catch { /* Chặn storage không cản trở việc dùng quản trị. */ }
  }
  return (
    <aside className="ops-guide" aria-label={labels.title} onKeyDown={(event) => {
      if (event.key === 'Escape' && open) {
        event.stopPropagation();
        setOpen(false);
        opener.current?.focus();
      }
    }}>
      <div className="ops-guide-header">
        <button type="button" ref={opener} className="ops-guide-trigger" aria-expanded={open} aria-controls={guideId}
          onClick={() => { acknowledge(); setOpen(!open); }}>
          {labels.title} <span aria-hidden="true">{open ? '▴' : '▾'}</span>
        </button>
        {first && <>
          <p className="ops-guide-first">{labels.first}</p>
          <button type="button" className="linklike ops-guide-skip" onClick={() => { acknowledge(); opener.current?.focus(); }}>
            {labels.skip}
          </button>
        </>}
      </div>
      <section id={guideId} hidden={!open} aria-labelledby={`${guideId}-title`} className="ops-guide-body">
        {open && <>
          <h2 id={`${guideId}-title`}>{labels.heading}</h2>
          <p>{labels.note}</p>
          <ul role="list" className="ops-guide-entries">
            {entries.map(({ id, label }) => (
              <li key={id} data-current={current === id || undefined}>
                <h3>{label}</h3>
                <p>{labels.topics[id]}{id === 'content' && canReviewContent(info.roles) ? ` ${labels.review}` : ''}
                  {id === 'release' && info.roles.includes('owner') ? ` ${labels.rollback}` : ''}</p>
                {current === id ? <span className="ops-guide-current">{labels.current}</span> :
                  <button type="button" className="linklike ops-guide-go"
                    onClick={() => { setOpen(false); onOpen(id); }}>
                    {labels.open(label)}
                  </button>}
              </li>
            ))}
          </ul>
        </>}
      </section>
    </aside>
  );
}
