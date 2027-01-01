import { useEffect, useRef, useState } from 'react';
import type { AdminSessionInfo } from '@vietlearning/contracts/api';
import { canReviewContent } from './content/permissions.js';
import { useI18n } from './i18n.js';
import { AdminSpotlight, findAdminTarget, type AdminStep } from './AdminSpotlight.js';
import './admin-guide.css';

export type AdminGuideTopic =
  | 'overview'
  | 'metrics'
  | 'units'
  | 'content'
  | 'audio-coverage'
  | 'import'
  | 'content-review'
  | 'audio-queue'
  | 'release'
  | 'queue'
  | 'chat'
  | 'users'
  | 'broadcasts'
  | 'events'
  | 'settings-features'
  | 'settings-maintenance'
  | 'staff'
  | 'audit'
  | 'jobs';

export type AdminGuideEntry = { id: string; label: string; selector: string; topic: AdminGuideTopic };

const copy = {
  vi: {
    trigger: 'Hướng dẫn',
    title: 'Hướng dẫn quản trị',
    first: 'Lần đầu vào Quản trị? Xem nhanh các mục bạn có quyền sử dụng.',
    skip: 'Bỏ qua',
    back: 'Quay lại',
    next: 'Tiếp theo',
    done: 'Xong',
    progress: (i: number, n: number) => `Bước ${i}/${n}`,
    here: (name: string) => `Bạn đang ở: ${name}`,
    intro: 'Chỉ xem cách dùng ở đây, không thực hiện thao tác.',
    navCurrent: 'Bạn đang mở mục này trên thanh điều hướng.',
    topics: {
      overview: 'Xem nhanh các việc đang chờ theo quyền của bạn. Bấm vào một thẻ để mở thẳng danh sách tương ứng.',
      metrics: 'Xem số liệu tổng hợp toàn ứng dụng như người dùng, lượt AI, bạn bè, cuộc gọi, góp ý, thông báo và trạng thái tính năng.',
      units: 'Mở một chương để đưa chương vào lộ trình hoặc chọn “Ngừng dùng bài” cho bài cần ẩn. Trong bài học, chọn kịch bản nhập vai đã duyệt và dùng Xem trước để thử bài rồi gửi duyệt và phát hành.',
      content: 'Soạn hoặc sửa học liệu trong kho. Muốn dùng một câu ở Ghép câu, mở câu đó, bật “Hiện ở màn Ghép câu”, lưu bản nháp rồi gửi duyệt và phát hành.',
      'audio-coverage': 'Chọn chương để xem “Tiếng còn thiếu” theo loại nội dung và giọng vùng miền.',
      import: 'Dùng tệp mẫu hoặc chọn tệp của bạn để nhập hàng loạt, xem trước từng dòng và chọn mục lưu vào bản nháp. Cuối trang có mục xuất học liệu.',
      'content-review': 'Danh sách học liệu đang chờ duyệt. Người có quyền duyệt có thể mở từng mục để duyệt hoặc trả về.',
      'audio-queue': 'Nghe các bản ghi và tiếng tạo tự động đang chờ duyệt. Người có quyền duyệt có thể duyệt hoặc từ chối.',
      release: 'Xem mục đã duyệt và kiểm tra lỗi trước khi phát hành cho người học.',
      queue: 'Lọc góp ý theo trạng thái hoặc loại. Mở một phiếu để xem chi tiết, đổi trạng thái và gửi lời nhắn.',
      chat: 'Đọc báo cáo vi phạm và phần tin nhắn được lưu kèm. Xem kỹ bằng chứng trước khi cảnh báo hoặc khóa chat.',
      users: 'Tìm tài khoản người học theo tên, mã hoặc email, rồi mở xem thông tin tổng hợp. Chủ app có thể khóa hoặc mở khóa.',
      broadcasts: 'Soạn, xem trước, xác nhận bằng mã 6 số và theo dõi số liệu gộp của thông báo đẩy hàng loạt.',
      events: 'Đặt lịch thi từ vựng cho mọi nhóm chat có 2–20 người. Một người khác phải duyệt đề trước khi phát hành.',
      'settings-features': 'Tạm tắt từng tính năng đã bật trên máy chủ hoặc hạ hạn mức sử dụng. Thay đổi luôn cần bước xác nhận trước khi lưu.',
      'settings-maintenance': 'Đặt thông báo bảo trì, nâng bản tối thiểu bắt buộc cập nhật và xem trạng thái các dịch vụ đã cấu hình.',
      staff: 'Tạo tài khoản nhân viên, đổi vai trò và quản lý quyền truy cập.',
      audit: 'Xem nhật ký thao tác quản trị và thời điểm thực hiện. Dùng Tải thêm để xem các mục cũ.',
      jobs: 'Theo dõi các việc nền nhập học liệu và lịch sử tạo âm thanh; chạy lại việc nhập bị lỗi.',
    } satisfies Record<AdminGuideTopic, string>,
    review: 'Có thể duyệt hoặc trả lại nội dung chờ duyệt.',
    rollback: 'Chủ app có thể quay về bản phát hành trước.',
  },
  en: {
    trigger: 'Guide',
    title: 'Admin guide',
    first: 'New to Admin? See what you have permission to use.',
    skip: 'Skip',
    back: 'Back',
    next: 'Next',
    done: 'Done',
    progress: (i: number, n: number) => `Step ${i} of ${n}`,
    here: (name: string) => `You are here: ${name}`,
    intro: 'This is a walkthrough; it does not perform actions.',
    navCurrent: 'This is the section you are currently viewing in the navigation.',
    topics: {
      overview: 'Review pending tasks permitted for your role. Select any card to jump directly to its queue.',
      metrics: 'View app-wide aggregate metrics covering users, AI usage, friends, calls, feedback, push devices and feature flags.',
      units: 'Open a unit to add it to the learning path, or choose “Deactivate lesson” to hide a lesson. In the lesson, select an approved role-play scenario and use Preview to try it before submitting for review and publication.',
      content: 'Create or edit library content. To use a sentence in Sentence Builder, open it, select “Show in Sentence Builder”, save the draft, then submit it for review and publication.',
      'audio-coverage': 'Select a unit to check “Missing audio” by content type and dialect.',
      import: 'Use a template or choose your own file to import in bulk, preview each row and save selected items as drafts. Export tools sit at the bottom of the page.',
      'content-review': 'Content items currently awaiting review. Reviewers can open each item to approve or return it.',
      'audio-queue': 'Listen to recordings and generated speech awaiting review. Reviewers can approve or reject them.',
      release: 'Review approved material and check for errors before publishing it to learners.',
      queue: 'Filter feedback by status or type. Open an item to read it, update its status and send a message.',
      chat: 'Read a violation report and its saved message excerpt. Check the evidence before issuing a warning or restricting chat.',
      users: 'Search learner accounts by name, ID or email, then open their summary. The app owner can lock or unlock accounts.',
      broadcasts: 'Compose, preview, confirm with a 6-digit code and monitor aggregate stats for broadcast notifications.',
      events: 'Schedule a vocabulary quiz for every chat group with 2–20 people. Another person must review it before publication.',
      'settings-features': 'Temporarily pause server-enabled features or lower app-wide usage limits. Changes require confirmation before saving.',
      'settings-maintenance': 'Configure maintenance notices, raise minimum required app versions and inspect configured services.',
      staff: 'Create staff accounts, change roles and manage access.',
      audit: 'See which admin actions were recorded and when. Use Load more to view older entries.',
      jobs: 'Monitor content import jobs and audio generation history, and retry failed imports.',
    } satisfies Record<AdminGuideTopic, string>,
    review: 'You can also approve or return content awaiting review.',
    rollback: 'The app owner can roll back to a previous release.',
  },
};

// Chỉ trỏ vào điều khiển đã hiện trên trang hiện tại; không mở dữ liệu hoặc màn khác hộ người dùng.
const contextual: Record<AdminGuideTopic, { selector: string; vi: string; en: string; textVi: string; textEn: string }> = {
  overview: { selector: '.overview-grid', vi: 'Thẻ việc cần làm', en: 'Task cards',
    textVi: 'Mỗi thẻ hiện số lượng công việc đang chờ. Bấm thẻ để mở thẳng màn xử lý; bấm Làm mới để tải lại.',
    textEn: 'Each card shows pending work. Select a card to jump to its page, or Refresh to reload counts.' },
  metrics: { selector: '.ops-panel button', vi: 'Số liệu vận hành', en: 'Operational metrics',
    textVi: 'Bấm Làm mới để tải lại số liệu mới nhất từ máy chủ. Trang chỉ hiện số đếm gộp toàn ứng dụng.',
    textEn: 'Press Refresh to fetch the latest figures from the server. This page shows app-wide aggregate counts only.' },
  units: { selector: '.content-order .item', vi: 'Chọn chủ đề', en: 'Choose a unit',
    textVi: 'Chọn thẻ để mở các bài học của chủ đề. Tại đó có thể đổi thứ tự hoặc xem thử bài.',
    textEn: 'Select a card to see the unit’s lessons. You can reorder lessons or try a preview there.' },
  content: { selector: 'input[type="search"]', vi: 'Tìm học liệu', en: 'Search library',
    textVi: 'Nhập từ khóa để tìm mục cần xem hoặc sửa. Bộ lọc bên dưới giúp thu hẹp kết quả.',
    textEn: 'Enter a keyword to find an entry to view or edit. Narrow the results using the filters below.' },
  'audio-coverage': { selector: '.audio-overview-unit select', vi: 'Chọn chương để kiểm tra tiếng còn thiếu', en: 'Choose a unit to check missing audio',
    textVi: 'Bảng cho biết số mục có tiếng và số mục cần tiếng theo từng giọng. Danh sách Tiếng còn thiếu nằm bên dưới.',
    textEn: 'The table shows how many items have audio and how many need it for each dialect. See Missing audio below.' },
  import: { selector: 'input[type="file"]', vi: 'Chọn tệp để nhập', en: 'Choose a file to import',
    textVi: 'Chọn tệp ở đây, sau đó xem trước từng dòng. Nội dung chỉ được lưu khi bạn chọn và xác nhận trong trang nhập.',
    textEn: 'Choose a file here, then preview each row. Entries are saved only when you select and confirm them on the import page.' },
  'content-review': { selector: '.content-filters select', vi: 'Lọc trạng thái nội dung', en: 'Filter content status',
    textVi: 'Danh sách đã được lọc sẵn ở trạng thái Chờ duyệt. Mở từng mục để xem và duyệt.',
    textEn: 'This view starts filtered to Awaiting review. Open each item to inspect and approve it.' },
  'audio-queue': { selector: '.audio-overview', vi: 'Tiếng đọc chờ nghe', en: 'Audio awaiting review',
    textVi: 'Bấm Tải bản nghe để nghe thử trước khi duyệt hoặc từ chối từng bản ghi.',
    textEn: 'Select Load recording to listen before approving or rejecting each recording.' },
  release: { selector: '.ops-panel-title h2', vi: 'Kiểm tra trước khi phát hành', en: 'Check before publishing',
    textVi: 'Xem nội dung đã thay đổi và lỗi cần sửa ở đây, trước khi quyết định phát hành.',
    textEn: 'Check what changed and look for issues here before deciding whether to publish.' },
  queue: { selector: '.filters select', vi: 'Lọc theo trạng thái', en: 'Filter by status',
    textVi: 'Chọn trạng thái ở đây để chỉ xem những góp ý cần tìm. Có thể dùng thêm bộ lọc Loại ngay cạnh.',
    textEn: 'Choose a status here to narrow the feedback list. Use the Type filter beside it to narrow it further.' },
  chat: { selector: 'section > label select', vi: 'Lọc báo cáo vi phạm', en: 'Filter violation reports',
    textVi: 'Chọn trạng thái để xem những báo cáo mới, đang xử lý hoặc đã đóng.',
    textEn: 'Choose a status to find new reports, reports in progress or closed reports.' },
  users: { selector: 'input[type="search"]', vi: 'Tìm tài khoản người học', en: 'Search learner accounts',
    textVi: 'Nhập từ 2 ký tự trở lên (tên, mã người dùng hoặc email đầy đủ) rồi bấm Tìm. Có thể lọc thêm theo trạng thái và loại tài khoản.',
    textEn: 'Enter at least 2 characters (name, user ID or full email) and press Search. You can also filter by status and account type.' },
  broadcasts: { selector: '.ops-panel-title h2', vi: 'Thông báo hàng loạt', en: 'Broadcasts',
    textVi: 'Luôn xem trước số thiết bị đủ điều kiện rồi mới xác nhận gửi hoặc hẹn giờ kèm mã 6 số.',
    textEn: 'Always preview the estimated audience before confirming or scheduling with your 6-digit code.' },
  events: { selector: 'select[name="version"]', vi: 'Chọn bộ câu hỏi', en: 'Choose a question set',
    textVi: 'Chọn bộ từ đã phát hành, đặt giờ rồi lưu bản nháp để xem trước 5 câu hỏi.',
    textEn: 'Choose a published set, set the start and end times, then save a draft to preview all five questions.' },
  'settings-features': { selector: '.settings-panel', vi: 'Tính năng & giới hạn', en: 'Features & limits',
    textVi: 'Tính năng chưa bật trên máy chủ sẽ bị khóa công tắc. Với ô hạn mức, để trống nghĩa là dùng mức mặc định của máy chủ.',
    textEn: 'Features disabled on the server are locked. Leave a limit blank to use the server default.' },
  'settings-maintenance': { selector: '.settings-panel', vi: 'Bảo trì & cập nhật', en: 'Maintenance & updates',
    textVi: 'Xem các dịch vụ đã cấu hình, đặt thông báo bảo trì hoặc chỉnh bản tối thiểu bắt buộc cập nhật cho từng kênh.',
    textEn: 'Check configured services, schedule a maintenance notice or raise the minimum required version per channel.' },
  staff: { selector: '[data-admin-guide="staff-add"]', vi: 'Thêm nhân viên', en: 'Add staff',
    textVi: 'Xác nhận bằng mã 6 số. Mật khẩu tạm và mã mời chỉ hiện một lần.',
    textEn: 'Confirm with a six-digit code. The temporary password and invite code appear once.' },
  audit: { selector: '.audit-filters', vi: 'Nhật ký thao tác', en: 'Action history',
    textVi: 'Mỗi dòng bên dưới ghi thao tác và thời điểm. Nếu còn dữ liệu cũ, nút Tải thêm nằm bên dưới danh sách.',
    textEn: 'Each row below shows the action and time. If more history is available, Load more is below the list.' },
  jobs: { selector: '.filters', vi: 'Việc nền nội dung', en: 'Background jobs',
    textVi: 'Lọc theo loại và trạng thái để theo dõi việc nhập liệu hoặc lịch sử tạo âm thanh. Việc nhập bị lỗi có nút Chạy lại.',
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

/** Mục hướng dẫn nhận cùng danh sách mục menu đã lọc quyền; nút nhỏ nằm ngay thanh tiêu đề. */
export function AdminGuide({ info, entries, current, currentLabel, menuOpen = false, onMenuOpenChange, compact = false }: {
  info: AdminSessionInfo;
  entries: readonly AdminGuideEntry[];
  current: AdminGuideTopic;
  currentLabel?: string;
  menuOpen?: boolean;
  onMenuOpenChange?: (open: boolean) => void;
  compact?: boolean;
}) {
  const { lang } = useI18n();
  const labels = copy[lang];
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
        const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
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
    const textFor = (topic: AdminGuideTopic) => labels.topics[topic] +
      ((topic === 'content' || topic === 'content-review') && canReviewContent(info.roles) ? ` ${labels.review}` : '') +
      (topic === 'release' && info.roles.includes('owner') ? ` ${labels.rollback}` : '');
    const steps: AdminStep[] = [
      { id: 'workspace', target: '[data-admin-guide="view"]', title: labels.here(currentLabel ?? labels.title), text: `${textFor(current)} ${labels.intro}` },
      { id: `control-${current}`, target: `.ops-swap ${contextualStep.selector}`, title: contextualStep[lang],
        text: lang === 'vi' ? contextualStep.textVi : contextualStep.textEn },
      ...entries.map(({ id, label, selector, topic }) => ({
        id: `nav-${id}`,
        target: selector,
        title: label,
        text: topic === current ? labels.navCurrent : textFor(topic),
      })),
    ].filter((step) => findAdminTarget(step.target) || canRevealTarget(step.target));
    if (steps.length) {
      revealForStep(steps[0]!);
      setTour(steps);
    }
  }

  const triggerBtn = (
    <button
      type="button"
      ref={opener}
      className={compact ? 'ops-guide-btn' : 'ops-guide-trigger'}
      aria-haspopup="dialog"
      aria-label={labels.title}
      onClick={start}
    >
      {compact ? labels.trigger : labels.title}
    </button>
  );

  return (
    <div className={compact ? 'ops-guide ops-guide-inline' : 'ops-guide'} role={compact ? undefined : 'region'} aria-label={compact ? undefined : labels.title}>
      <div className="ops-guide-header">
        {triggerBtn}
        {first && (
          <div className="ops-guide-tip">
            <p className="ops-guide-first">{labels.first}</p>
            <button type="button" className="linklike ops-guide-skip" onClick={() => { acknowledge(); opener.current?.focus(); }}>
              {labels.skip}
            </button>
          </div>
        )}
      </div>
      {tour && <AdminSpotlight steps={tour} labels={labels} canTarget={canRevealTarget} onBeforeStep={revealForStep} onExit={() => {
        setTour(undefined);
        if (!menuWasOpen.current) onMenuOpenChange?.(false);
        requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
      }} />}
    </div>
  );
}
