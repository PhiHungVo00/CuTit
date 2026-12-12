/**
 * Chuyển động phần đầu trang chủ (không khung giao diện, không cookie):
 *  - đổi bưu thiếp: chọn tab => đổi lớp cảnh + nhân vật + chú thích; bấm nhanh thì cảnh cuối cùng thắng
 *  - cảnh trôi nhẹ theo cuộn (chỉ khi màn rộng) và vệt đường ở "Nhịp chơi" chạy theo vị trí cuộn
 *  - nội dung vào nhẹ một lần khi lọt vào khung nhìn; observer lỗi/không có => hiện ngay
 *  - giảm chuyển động của hệ điều hành => đứng yên ở khung cuối (CSS đọc data-system-reduce)
 * Ngưỡng và thời lượng lấy từ bản bàn giao thiết kế mục 5.
 */
const landing = document.querySelector<HTMLElement>('#landing');
const hero = landing?.querySelector<HTMLElement>('.landing-hero');
const strip = landing?.querySelector<HTMLElement>('.howto');
const book = landing?.querySelector<HTMLElement>('.fieldbook');

if (landing && hero && strip && book) run(landing, hero, strip, book);

function run(landing: HTMLElement, hero: HTMLElement, strip: HTMLElement, book: HTMLElement): void {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const syncReduce = (): void => {
    landing.toggleAttribute('data-system-reduce', motion.matches);
    frame();
  };

  // --- đổi bưu thiếp
  const controls = landing.querySelector<HTMLElement>('[data-scene-controls]');
  const worlds = [...landing.querySelectorAll<HTMLElement>('[data-world]')];
  const actors = [...landing.querySelectorAll<HTMLImageElement>('.scene-cutit')];
  const buttons = [...landing.querySelectorAll<HTMLButtonElement>('[data-scene-select]')];
  const label = landing.querySelector<HTMLElement>('[data-scene-label]');
  const index = landing.querySelector<HTMLElement>('[data-scene-index]');
  let switchTimer = 0;
  const pick = (i: number): void => {
    worlds.forEach((w, k) => (w.dataset.active = String(k === i)));
    actors.forEach((a, k) => (a.hidden = k !== i));
    buttons.forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    if (index) index.textContent = `0${i + 1} / 03`;
    const name = label?.querySelector('b');
    const info = label?.querySelector('small');
    if (name) name.textContent = buttons[i]?.dataset.name ?? '';
    if (info) info.textContent = buttons[i]?.dataset.phrase ?? '';
    book.dataset.scenic = String(i);
    if (motion.matches) return;
    clearTimeout(switchTimer);
    book.classList.remove('scene-switch');
    void book.offsetWidth;
    book.classList.add('scene-switch');
    switchTimer = window.setTimeout(() => book.classList.remove('scene-switch'), 760);
  };
  if (controls && buttons.length === worlds.length) {
    controls.hidden = false;
    buttons.forEach((b, i) => b.addEventListener('click', () => b.getAttribute('aria-pressed') !== 'true' && pick(i)));
  }

  // --- cuộn: cảnh trôi + vệt đường
  let queued = 0;
  function frame(): void {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      const pause = motion.matches;
      const box = hero.getBoundingClientRect();
      const y = pause || innerWidth < 720 ? 0 : Math.round(Math.max(0, Math.min(1, -box.top / box.height)) * 26);
      hero.style.setProperty('--land-shift', `${y}px`);
      hero.style.setProperty('--sky-shift', `${Math.round(y * 0.36)}px`);
      const r = strip.getBoundingClientRect();
      const progress = pause ? 1 : Math.max(0, Math.min(1, (innerHeight * 0.91 - r.top) / (r.height * 0.79)));
      strip.style.setProperty('--road-progress', String(progress));
    });
  }
  addEventListener('scroll', frame, { passive: true });
  addEventListener('resize', frame, { passive: true });
  motion.addEventListener('change', syncReduce);

  // --- vào nhẹ khi lọt khung nhìn
  if ('IntersectionObserver' in window) {
    const seen = new IntersectionObserver(
      (items) => {
        for (const item of items) {
          if (!item.isIntersecting) continue;
          item.target.classList.add('shot-in');
          seen.unobserve(item.target);
        }
      },
      { threshold: 0.18 }
    );
    landing.querySelectorAll('.shot').forEach((el) => seen.observe(el));
    landing.dataset.reveal = 'true';
    const onScreen = new IntersectionObserver((items) => landing.toggleAttribute('data-hero-offscreen', !items[0]?.isIntersecting));
    onScreen.observe(hero);
  }
  syncReduce();
}
