import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { expect, test, type WebSocket } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

test('hộp thư: tìm tên cục bộ, giữ đủ lối đi và cập nhật khi nhận tin', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'ca này tự đo 320, 390 và 1280');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần fixture Host bật chat');
  test.setTimeout(120_000);
  const users: Awaited<ReturnType<typeof socialLearner>>[] = [];
  const learner = async (name: string) => {
    const u = await socialLearner(browser, baseURL, name);
    users.push(u);
    return u;
  };
  try {
    const an = await learner('An');
    const mai = await learner('Đỗ Mai');
    const linh = await learner('Bảo Linh');
    const { page } = an;
    let live: WebSocket | undefined;
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname !== '/ws') return;
      socket.on('framereceived', ({ payload }) => {
        if (/"t"\s*:\s*"hello_ok"/.test(String(payload))) live = socket;
      });
    });
    await page.setViewportSize({ width: 320, height: 592 });
    await page.goto('/tin-nhan');
    await expect(page.getByText('Chưa có cuộc trò chuyện nào', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Tạo nhóm', exact: true })).toHaveAttribute('href', '/tin-nhan/moi');
    await expect(page.locator('.inbox-actions').getByRole('link', { name: 'Thêm bạn', exact: true })).toHaveAttribute('href', '/ban-be/tim');
    await expect(page.getByRole('status').filter({ hasText: 'Chưa có cuộc trò chuyện nào' }).getByRole('link', { name: 'Thêm bạn', exact: true })).toHaveAttribute('href', '/ban-be/tim');
    await expect(page.getByRole('searchbox')).toHaveCount(0);
    await expect(page.locator('.mock-hero')).toHaveCount(0);
    const f1 = await connectLearners(an, mai);
    const f2 = await connectLearners(an, linh);
    const dm1 = await socialRequest<{ id: string; peer: {id: string} }>('/v1/chat/conversations', 'POST', an.accessToken, { peerFriendshipId: f1.id });
    const dm2 = await socialRequest<{ id: string }>('/v1/chat/conversations', 'POST', an.accessToken, { peerFriendshipId: f2.id });
    const groupName = 'Nhóm học sáu thanh cùng các bạn mỗi ngày sau giờ học';
    const group = await socialRequest<{ id: string }>('/v1/chat/conversations', 'POST', an.accessToken, { title: groupName, memberIds: [dm1.peer.id] });
    const send = (id: string, token: string, body: string) => socialRequest('/v1/chat/conversations/' + id + '/messages', 'POST', token, { clientMsgId: randomUUID(), kind: 'text', body });
    const avatar = readFileSync(new URL('../../../packages/ui/assets/cast/mai.webp', import.meta.url), 'base64');
    await socialRequest('/v1/me/avatar', 'PUT', mai.accessToken, { image: avatar });
    await send(dm2.id, linh.accessToken, 'Cảm ơn An nha!');
    await send(group.id, mai.accessToken, 'Hôm nay cả nhóm ôn thanh ngã nhé.');
    await send(dm1.id, mai.accessToken, 'Chiều nay mình luyện thanh hỏi nha.');

    for (const lang of ['vi', 'en'] as const) {
      if (lang === 'en') {
        await page.goto('/cai-dat/ngon-ngu');
        await page.getByRole('radio', { name: 'English', exact: true }).check();
        await send(dm1.id, mai.accessToken, 'Mình đã sẵn sàng học tiếp.');
      }
      const [title, create, add, privacy, requests, scope, noMatch, clear, back] = lang === 'vi'
        ? ['Tin nhắn', 'Tạo nhóm', 'Thêm bạn', 'Quyền riêng tư', 'Lời mời kết bạn', 'Chỉ tìm trong danh sách đã tải.', 'Không thấy hội thoại.', 'Xóa tìm kiếm', 'Quay lại']
        : ['Messages', 'Create group', 'Add a friend', 'Privacy', 'Friend requests', 'Only searches loaded chats.', 'No matching chats.', 'Clear search', 'Back'];
      const entries = page.getByRole('list', { name: title, exact: true });
      for (const [width,height] of [[320,592], [390,844], [1280,800]] as const) {
        await page.setViewportSize({ width, height });
        await page.goto('/tin-nhan');
        const first = entries.getByRole('link', { name: /Đỗ Mai/ });
        await expect(first).toBeVisible();
        await expect(entries.getByRole('link')).toHaveCount(3);
        await expect(entries.getByRole('link', { name: new RegExp(groupName) })).toBeVisible();
        await expect(first).toContainText(lang === 'vi' ? 'Chiều nay mình luyện thanh hỏi nha.' : 'Mình đã sẵn sàng học tiếp.');
        await expect(first.locator('time')).toHaveAttribute('datetime', /T/);
        await expect(first.locator('.sr-only').filter({ hasText: lang === 'vi' ? '1 tin chưa đọc' : '1 unread' })).toHaveCount(1);
        await expect(first.locator('img')).toBeVisible();
        await page.locator('symbol#cu-add-friend').waitFor({ state: 'attached' });
        await page.evaluate(() => document.fonts.ready);

        const search = page.getByRole('searchbox');
        const heading = page.getByRole('heading', { name: title, exact: true, level: 1 });
        const actions = page.locator('.inbox-actions');
        const createLink = actions.getByRole('link', { name: create, exact: true });
        const addLink = actions.getByRole('link', { name: add, exact: true });
        const privacyLink = actions.getByRole('link', { name: privacy, exact: true });
        const backLink = actions.getByRole('link', { name: back, exact: true });
        await expect(createLink.locator('use')).toHaveAttribute('href', '#cu-people');
        await expect(addLink.locator('use')).toHaveAttribute('href', '#cu-add-friend');
        for (const [item, label] of [[createLink, create], [addLink, add], [privacyLink, privacy], [backLink, back]] as const) {
          await expect(item).toHaveAttribute('aria-label', label);
          await expect(item).toHaveAttribute('title', label);
        }
        await expect(search).toHaveCount(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
        const initial = await first.boundingBox();
        const navTop = await page.locator('nav[aria-label]').last().evaluate((e) => e.getBoundingClientRect().top);
        if (!initial) throw Error('Dòng đầu chưa thấy');
        if (navTop > height * 0.6) expect(initial.y + initial.height).toBeLessThan(navTop);
        await expect(page.getByRole('heading', { name: title, exact: true, level: 1 })).toBeVisible();
        await expect(page.getByRole('link', { name: create, exact: true })).toHaveAttribute('href', '/tin-nhan/moi');
        await expect(page.getByRole('link', { name: add, exact: true })).toHaveAttribute('href', '/ban-be/tim');
        await expect(page.getByRole('link', { name: privacy, exact: true })).toHaveAttribute('href', '/cai-dat/quyen-rieng-tu');
        const requestsLink = page.getByRole('link', { name: requests, exact: true });
        await expect(requestsLink).toHaveAttribute('href', '/ban-be/tim');
        await expect(requestsLink).toHaveText(requests);
        await expect(page.locator('[data-chat-push="ask"]')).toHaveCount(1);
        const boxes = await Promise.all([heading, createLink, addLink, privacyLink, backLink].map(async (item, i) => {
          const b = await item.boundingBox();
          if (!b) throw Error('Không thấy tiêu đề hoặc nút');
          if (i > 0) {
            expect(b.width).toBeGreaterThanOrEqual(44);
            expect(b.height).toBeGreaterThanOrEqual(44);
            expect(await item.evaluate((el) => {
              const box = el.getBoundingClientRect();
              const center = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
              return !!center && el.contains(center) && box.left >= 0 && box.right <= innerWidth + 1;
            })).toBe(true);
          }
          return b;
        }));
        for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
          expect(a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height).toBe(false);
        }
        await createLink.focus();
        await page.keyboard.press('Tab');
        await expect(addLink).toBeFocused();
        expect(await addLink.evaluate(el => getComputedStyle(el).outlineStyle)).toBe('solid');

        let calls = 0;
        const request = (r: { url(): string }) => { if (/\/v1\/(?:chat\/conversations|friends\/search)/.test(r.url())) calls++; };
        page.on('request', request);
        await search.fill('  DO   mai ');
        await expect(entries.getByRole('link')).toHaveCount(1);
        await expect(first).toBeVisible();
        const results = page.getByRole('status').filter({ hasText: scope });
        await expect(results).toBeVisible();
        await expect(results).toContainText(lang === 'vi' ? 'Tìm thấy 1 cuộc trò chuyện.' : 'Found 1 conversation.');
        await search.fill('a');
        await expect(entries.getByRole('link')).toHaveCount(3);
        await expect(results).toContainText(lang === 'vi' ? 'Tìm thấy 3 cuộc trò chuyện.' : 'Found 3 conversations.');
        await search.fill('sau thanh');
        await expect(entries.getByRole('link', { name: /Nhóm học sáu thanh/ })).toBeVisible();
        await search.fill('987654321');
        await expect(page.getByRole('status').filter({ hasText: noMatch })).toBeVisible();
        await expect(entries).toHaveCount(0);
        await search.press('Escape');
        await expect(search).toBeFocused();
        await expect(search).toHaveValue('');
        await expect(entries.getByRole('link')).toHaveCount(3);
        await search.fill('linh');
        await page.getByRole('button', { name: clear }).click();
        await expect(search).toBeFocused();
        await expect(entries.getByRole('link')).toHaveCount(3);
        page.off('request', request);
        // Hiển thị lại ảnh đã được phép có thể nạp từ loader sẵn có. Không có tìm kiếm máy chủ.
        expect(calls).toBe(0);
      }
      await page.getByRole('link', { name: create, exact: true }).click();
      await expect(page).toHaveURL(/\/tin-nhan\/moi$/);
      await page.goto('/tin-nhan');
      await page.getByRole('link', { name: add, exact: true }).click();
      await expect(page).toHaveURL(/\/ban-be\/tim$/);
      await page.goto('/tin-nhan');
      await page.getByRole('link', { name: privacy, exact: true }).click();
      await expect(page).toHaveURL(/\/cai-dat\/quyen-rieng-tu$/);
      await page.goto('/tin-nhan');
      await page.setViewportSize({ width: 320, height: 480 });
      await page.addStyleTag({ content: 'html{font-size:125%!important}' });
      const query = page.getByRole('searchbox');
      await query.fill('mai');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      const dm = entries.getByRole('link', { name: /Đỗ Mai/ });
      const message = 'Mình nhắn lại: ' + lang;
      await expect.poll(() => !!live && !live.isClosed(), { message: 'Realtime đã bắt tay trước khi gửi tin kiểm thử' }).toBe(true);
      await send(dm1.id, mai.accessToken, message);
      await expect(dm).toContainText(message);
      await an.context.setOffline(true);
      await expect(page.locator('p.msg[role="status"]').filter({ hasText: /ngoại tuyến|offline/i })).toBeVisible();
      await query.fill('sau thanh');
      await expect(entries.getByRole('link', { name: /Nhóm học sáu thanh/ })).toBeVisible();
      await an.context.setOffline(false);
      await query.fill('mai');
      await dm.click();
      await expect(page).toHaveURL(new RegExp('/tin-nhan/'+dm1.id+'$'));
      await expect(page.getByText(message, { exact: true })).toBeVisible();
      await expect.poll(async () => {
        const data = await socialRequest<{ conversations: Array<{ id: string; unread: number }> }>('/v1/chat/conversations', 'GET', an.accessToken);
        return data.conversations.find(c => c.id === dm1.id)?.unread;
      }).toBe(0);
      await page.goto('/tin-nhan');
      await expect(page.getByRole('searchbox')).toHaveValue('');
      await page.getByRole('link', { name: back, exact: true }).click();
      await expect(page).toHaveURL(/\/ban-be$/);
    }
  } finally {
    await Promise.all(users.map(({context}) => context.close()));
  }
});
