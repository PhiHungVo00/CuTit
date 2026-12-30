import { useEffect, useRef, useState } from 'react';
import type { AdminSessionInfo } from '@vietlearning/contracts/api';
import { canReviewContent } from './content/permissions.js';
import { useI18n } from './i18n.js';
import { AdminSpotlight, findAdminTarget, type AdminStep } from './AdminSpotlight.js';
import './admin-guide.css';

type Topic = 'metrics' | 'settings' | 'queue' | 'users' | 'staff' | 'broadcasts' | 'chat' | 'audit' | 'jobs' | 'content' | 'units' | 'audio' | 'release' | 'import' | 'events';
type Entry = { id: Topic; label: string };

const copy = {
  vi: {
    title: 'Hướng dẫn quản trị',
    first: 'Lần đầu vào Quản trị? Xem nhanh các mục bạn có quyền sử dụng.',
    skip: 'Bỏ qua',
    back: 'Quay lại',
    next: 'Tiếp theo',
    done: 'Xong',
    progress: (i: number, n: number) => `Bước ${i}/${n}`,
    here: (name: string) => `Bạn đang ở: ${name}`,
    intro: 'Chỉ xem cách dùng ở đây, không thực hiện thao tác.',
    topics: {
      metrics: 'Xem số liệu tổng hợp toàn ứng dụng như người dùng, lượt AI, bạn bè, cuộc gọi, góp ý, thông báo và trạng thái tính năng.',
      settings: 'Tạm tắt từng tính năng đã bật trên máy chủ hoặc hạ hạn mức sử dụng toàn app. Thay đổi luôn cần bước xác nhận trước khi lưu.',
      queue: 'Lọc góp ý theo trạng thái hoặc loại. Mở một phiếu để xem chi tiết, đổi trạng thái và gửi lời nhắn.',
      users: 'Tìm tài khoản người học theo tên, mã hoặc email, rồi mở xem thông tin tổng hợp. Chủ app có thể khóa hoặc mở khóa.',
      staff: 'Tạo tài khoản nhân viên, đổi vai trò và quản lý quyền truy cập.',
      broadcasts: 'Soạn, xem trước, xác nhận kèm TOTP và theo dõi số liệu gộp của thông báo đẩy hàng loạt.',
      chat: 'Đọc báo cáo và phần tin nhắn được lưu kèm. Xem kỹ bằng chứng trước khi cảnh báo hoặc giới hạn chat.',
      content: 'Soạn hoặc sửa nội dung trong thư viện. Muốn dùng một câu ở Ghép câu, mở câu đó, bật “Hiện ở màn Ghép câu”, lưu bản nháp rồi gửi duyệt và phát hành.',
      units: 'Mở một chương để đưa chương vào lộ trình hoặc chọn “Ngừng dùng bài” cho bài cần ẩn. Trong bài học, chọn kịch bản nhập vai đã duyệt và kiểm tra chương có hội thoại đã duyệt khớp với kịch bản. Dùng Xem trước để thử bài rồi gửi thay đổi đi duyệt và phát hành.',
      audio: 'Mở Độ phủ và chọn chương để tìm tiếng đọc còn thiếu theo loại nội dung và giọng vùng miền. Mở Chờ nghe duyệt để nghe bản ghi. Người có quyền duyệt có thể duyệt hoặc từ chối.',
      import: 'Dùng tệp mẫu hoặc chọn tệp của bạn. Xem trước từng dòng và chọn mục lưu vào bản nháp.',
      events: 'Đặt lịch thi từ vựng cho mọi nhóm chat có 2–20 người. Một người khác phải duyệt đề trước khi phát hành.',
      release: 'Xem mục đã duyệt và kiểm tra lỗi trước khi phát hành cho người học.',
      audit: 'Xem nhật ký thao tác quản trị và thời điểm thực hiện. Dùng Tải thêm để xem các mục cũ.',
      jobs: 'Theo dõi các việc nền nhập nội dung và lịch sử sinh âm thanh; chạy lại việc nhập bị lỗi.',
    },
    review: 'Có thể duyệt hoặc trả lại nội dung chờ duyệt.',
    rollback: 'Chủ app có thể quay về bản phát hành trước.',
  },
  en: {
    title: 'Admin guide',
    first: 'New to Admin? See what you have permission to use.',
    skip: 'Skip',
    back: 'Back',
    next: 'Next',
    done: 'Done',
    progress: (i: number, n: number) => `Step ${i} of ${n}`,
    here: (name: string) => `You are here: ${name}`,
    intro: 'This is a walkthrough; it does not perform actions.',
    topics: {
      metrics: 'View app-wide aggregate metrics covering users, AI usage, friends, calls, feedback, push devices and feature flags.',
      settings: 'Temporarily pause server-enabled features or lower app-wide usage limits. Changes require confirmation before saving.',
      queue: 'Filter feedback by status or type. Open an item to read it, update its status and send a message.',
      users: 'Search learner accounts by name, ID or email, then open their summary. The app owner can lock or unlock accounts.',
      staff: 'Create staff accounts, change roles and manage access.',
      broadcasts: 'Compose, preview, confirm with TOTP and monitor aggregate stats for broadcast notifications.',
      chat: 'Read a report and its saved message excerpt. Check the evidence before issuing a warning or restricting chat.',
      content: 'Create or edit library content. To use a sentence in Sentence Builder, open it, select “Show in Sentence Builder”, save the draft, then submit it for review and publication.',
      units: 'Open a unit to add it to the learning path, or choose “Deactivate lesson” to hide a lesson. In the lesson, select an approved role-play scenario and check that the unit has a matching approved dialogue. Use Preview to try the lesson, then submit your changes for review and publication.',
      audio: 'Open Coverage and select a unit to find missing speech audio by content type and dialect. Open Review queue to listen to recordings. Reviewers can approve or reject recordings.',
      import: 'Use a template or choose your own file. Preview each row and select which items to save as drafts.',
      events: 'Schedule a vocabulary quiz for every chat group with 2–20 people. Another person must review it before publication.',
      release: 'Review approved material and check for errors before publishing it to learners.',
      audit: 'See which admin actions were recorded and when. Use Load more to view older entries.',
      jobs: 'Monitor content import jobs and audio generation history, and retry failed imports.',
    },
    review: 'You can also approve or return content awaiting review.',
    rollback: 'The app owner can roll back to a previous release.',
  },
};

// Chỉ trỏ vào điều khiển đã hiện trên trang hiện tại; không mở dữ liệu hoặc màn khác hộ người dùng.
const contextual: Record<Topic, { selector: string; vi: string; en: string; textVi: string; textEn: string }> = {
  metrics: { selector: '#metrics-h', vi: 'Số liệu vận hành', en: 'Operational metrics',
    textVi: 'Bấm Làm mới để tải lại số liệu mới nhất từ máy chủ. Trang chỉ hiện số đếm gộp toàn ứng dụng.',
    textEn: 'Press Refresh to fetch the latest figures from the server. This page shows app-wide aggregate counts only.' },
  settings: { selector: '#settings-h', vi: 'Bật/tắt và giới hạn', en: 'Features & limits',
    textVi: 'Tính năng chưa bật trên máy chủ sẽ bị khóa công tắc. Với ô hạn mức, để trống nghĩa là dùng mức mặc định của máy chủ.',
    textEn: 'Features disabled on the server are locked. Leave a limit blank to use the server default.' },
  queue: { selector: '.filters select', vi: 'Lọc theo trạng thái', en: 'Filter by status',
    textVi: 'Chọn trạng thái ở đây để chỉ xem những góp ý cần tìm. Có thể dùng thêm bộ lọc Loại ngay cạnh.',
    textEn: 'Choose a status here to narrow the feedback list. Use the Type filter beside it to narrow it further.' },
  users: { selector: 'input[type="search"]', vi: 'Tìm tài khoản người học', en: 'Search learner accounts',
    textVi: 'Nhập từ 2 ký tự trở lên (tên, mã người dùng hoặc email đầy đủ) rồi bấm Tìm. Có thể lọc thêm theo trạng thái và loại tài khoản.',
    textEn: 'Enter at least 2 characters (name, user ID or full email) and press Search. You can also filter by status and account type.' },
  staff: { selector: '[data-admin-guide="staff-add"]', vi: 'Thêm nhân viên', en: 'Add staff',
    textVi: 'Xác nhận bằng mã 6 số. Mật khẩu tạm và mã mời chỉ hiện một lần.',
    textEn: 'Confirm with a six-digit code. The temporary password and invite code appear once.' },
  broadcasts: { selector: '[data-admin-guide="view"]', vi: 'Thông báo hàng loạt', en: 'Broadcasts',
    textVi: 'Luôn xem trước số thiết bị đủ điều kiện rồi mới xác nhận gửi hoặc hẹn giờ kèm mã 6 số.',
    textEn: 'Always preview the estimated audience before confirming or scheduling with your 6-digit code.' },
  chat: { selector: 'section > label select', vi: 'Lọc báo cáo chat', en: 'Filter chat reports',
    textVi: 'Chọn trạng thái để xem những báo cáo mới, đang xử lý hoặc đã đóng.',
    textEn: 'Choose a status to find new reports, reports in progress or closed reports.' },
  content: { selector: 'input[type="search"]', vi: 'Tìm nội dung', en: 'Search content',
    textVi: 'Nhập từ khóa để tìm mục cần xem hoặc sửa. Bộ lọc bên dưới giúp thu hẹp kết quả.',
    textEn: 'Enter a keyword to find an entry to view or edit. Narrow the results using the filters below.' },
  units: { selector: '.content-order .item', vi: 'Chọn chủ đề', en: 'Choose a unit',
    textVi: 'Chọn thẻ để mở các bài học của chủ đề. Tại đó có thể đổi thứ tự hoặc xem thử bài.',
    textEn: 'Select a card to see the unit’s lessons. You can reorder lessons or try a preview there.' },
  audio: { selector: '.audio-overview-unit select', vi: 'Chọn chương để kiểm tra tiếng đọc', en: 'Choose a unit to check its speech audio',
    textVi: 'Bảng cho biết số mục có tiếng và số mục cần tiếng theo từng giọng. Xem danh sách Tiếng còn thiếu bên dưới.',
    textEn: 'The table shows how many items have audio and how many need it for each dialect. See Missing audio below for the list.' },
  import: { selector: 'input[type="file"]', vi: 'Chọn tệp để nhập', en: 'Choose a file to import',
    textVi: 'Chọn tệp ở đây, sau đó xem trước từng dòng. Nội dung chỉ được lưu khi bạn chọn và xác nhận trong trang nhập.',
    textEn: 'Choose a file here, then preview each row. Entries are saved only when you select and confirm them on the import page.' },
  events: { selector: 'select[name="version"]', vi: 'Chọn bộ câu hỏi', en: 'Choose a question set',
    textVi: 'Chọn bộ từ đã phát hành, đặt giờ rồi lưu bản nháp để xem trước 5 câu hỏi.',
    textEn: 'Choose a published set, set the start and end times, then save a draft to preview all five questions.' },
  release: { selector: '.ops-panel-title h2', vi: 'Kiểm tra trước khi phát hành', en: 'Check before publishing',
    textVi: 'Xem nội dung đã thay đổi và lỗi cần sửa ở đây, trước khi quyết định phát hành.',
    textEn: 'Check what changed and look for issues here before deciding whether to publish.' },
  audit: { selector: '#audit-h', vi: 'Nhật ký thao tác', en: 'Action history',
    textVi: 'Mỗi dòng bên dưới ghi thao tác và thời điểm. Nếu còn dữ liệu cũ, nút Tải thêm nằm bên dưới danh sách.',
    textEn: 'Each row below shows the action and time. If more history is available, Load more is below the list.' },
  jobs: { selector: '#jobs-h', vi: 'Việc nền nội dung', en: 'Background jobs',
    textVi: 'Lọc theo loại và trạng thái để theo dõi việc nhập liệu hoặc lịch sử sinh âm thanh. Việc nhập bị lỗi có nút Chạy lại.',
    textEn: 'Filter by type and status to inspect import jobs and audio generation history. Failed imports have a Retry button.' },
};

export function guideScope(info: AdminSessionInfo) {
  return JSON.stringify([info.userIdShort, [...new Set(info.roles)].sort()]);
}

function isInsideMenu(selector: string) {
  const drawer = document.querySelector<HTMLElement>('#ops-rail-drawer');
  const target = document.querySelector<HTMLElement>(selector);
  return Boolean(drawer && target && drawer.contains(target));
}

function isHiddenInMenu(selector: string) {
  const drawer = document.querySelector<HTMLElement>('#ops-rail-drawer');
  if (!drawer || drawer.getClientRects().length > 0) return false;
  const target = document.querySelector<HTMLElement>(selector);
  return Boolean(target && drawer.contains(target));
}

/** Mục hướng dẫn nhận cùng danh sách đã lọc quyền với menu, không tự suy đoán quyền từ cờ lần đầu. */
export function AdminGuide({ info, entries, current, menuOpen = false, onMenuOpenChange }: {
  info: AdminSessionInfo;
  entries: readonly Entry[];
  current: Topic;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
}) {
  const { lang } = useI18n();
  const labels = copy[lang];
  // App đặt key theo tài khoản + vai trò để không mang trạng thái mở/đóng sang một phiên khác.
  const scope = guideScope(info);
  const [first, setFirst] = useState(false);
  const [tour, setTour] = useState<AdminStep[]>();
  const opener = useRef<HTMLButtonElement>(null);
  const storageKey = useRef<string>();
  const acknowledged = useRef(false);
  const menuWasOpen = useRef(false);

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
  const canRevealTarget = (selector: string) => Boolean(onMenuOpenChange) && isHiddenInMenu(selector);
  const revealForStep = (step: AdminStep) => {
    if (!onMenuOpenChange) return;
    if (isHiddenInMenu(step.target)) onMenuOpenChange(true);
    else if (!menuWasOpen.current && !isInsideMenu(step.target)) onMenuOpenChange(false);
  };
  function start() {
    acknowledge();
    menuWasOpen.current = menuOpen;
    const contextualStep = contextual[current];
    const textFor = (id: Topic) => labels.topics[id] +
      (id === 'content' && canReviewContent(info.roles) ? ` ${labels.review}` : '') +
      (id === 'release' && info.roles.includes('owner') ? ` ${labels.rollback}` : '');
    const entry = entries.find(({ id }) => id === current);
    const steps: AdminStep[] = [
      { id: 'workspace', target: '[data-admin-guide="view"]', title: labels.here(entry?.label ?? labels.title), text: `${textFor(current)} ${labels.intro}` },
      { id: `control-${current}`, target: `.ops-swap ${contextualStep.selector}`, title: contextualStep[lang],
        text: lang === 'vi' ? contextualStep.textVi : contextualStep.textEn },
      ...entries.map(({ id, label }) => ({
        id: `nav-${id}`, target: `[data-admin-guide="nav-${id}"]`, title: label, text: textFor(id),
      })),
    ].filter(step => findAdminTarget(step.target) || canRevealTarget(step.target));
    if (steps.length) {
      revealForStep(steps[0]!);
      setTour(steps);
    }
  }

  return (
    <aside className="ops-guide" aria-label={labels.title}>
      <div className="ops-guide-header">
        <button type="button" ref={opener} className="ops-guide-trigger" aria-haspopup="dialog" onClick={start}>
          {labels.title}
        </button>
        {first && <>
          <p className="ops-guide-first">{labels.first}</p>
          <button type="button" className="linklike ops-guide-skip" onClick={() => { acknowledge(); opener.current?.focus(); }}>
            {labels.skip}
          </button>
        </>}
      </div>
      {tour && <AdminSpotlight steps={tour} labels={labels} canTarget={canRevealTarget} onBeforeStep={revealForStep} onExit={() => {
        setTour(undefined);
        if (!menuWasOpen.current) onMenuOpenChange?.(false);
        requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
      }} />}
    </aside>
  );
}
