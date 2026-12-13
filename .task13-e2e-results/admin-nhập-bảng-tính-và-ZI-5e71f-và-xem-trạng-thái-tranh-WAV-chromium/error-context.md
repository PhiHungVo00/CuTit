# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: admin.spec.ts >> nhập bảng tính và ZIP, tải mẫu và xem trạng thái tranh, WAV
- Location: e2e\admin.spec.ts:527:1

# Error details

```
TimeoutError: page.waitForEvent: Timeout 15000ms exceeded while waiting for event "download"
=========================== logs ===========================
waiting for event "download"
============================================================
```

# Test source

```ts
  442 |     if (!response.ok()) return true;
  443 |     const { status } = await response.json();
  444 |     return status !== 'queued' && status !== 'running';
  445 |   });
  446 |   const [response] = await Promise.all([completed, page.getByRole('button', { name: 'Xem trước', exact: true }).click()]);
  447 |   expect(response.ok(), `HTTP ${response.status()} khi đọc job xem trước`).toBe(true);
  448 |   const { status, error, detail } = await response.json();
  449 |   expect(status, [error, detail].filter(Boolean).join(' · ') || 'Trạng thái job xem trước').toBe('ready');
  450 | }
  451 | 
  452 | test('nhập JSON xem trước từng dòng, lưu nháp đã chọn và xuất unit', async ({ page }) => {
  453 |   const shots = process.env.E2E_IMPORT_SHOTS;
  454 |   if (shots) mkdirSync(shots, { recursive: true });
  455 |   const capture = async (name: string) => {
  456 |     expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  457 |     if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  458 |   };
  459 |   const checkExportAlignment = async (version: string, action: string) => {
  460 |     const select = (await page.getByLabel(version).boundingBox())!;
  461 |     const button = (await page.getByRole('button', { name: action, exact: true }).boundingBox())!;
  462 |     expect(select.height).toBe(48);
  463 |     expect(button.height).toBe(select.height);
  464 |     expect(button.y).toBeCloseTo(select.y);
  465 |     expect(button.x).toBeGreaterThan(select.x + select.width);
  466 |     expect(button.x + button.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  467 |   };
  468 |   await page.setViewportSize({ width: 1120, height: 780 });
  469 |   await page.emulateMedia({ reducedMotion: 'reduce' });
  470 |   await page.goto(ADMIN_ORIGIN + '/');
  471 |   await enrollStaff(page, EDITOR);
  472 |   await page.getByRole('button', { name: 'Nhập hàng loạt', exact: true }).click();
  473 |   await expect(page.getByText('Chưa có nội dung xem trước')).toBeVisible();
  474 |   await checkExportAlignment('Phiên bản nội dung', 'Xuất JSON');
  475 |   await capture('01-chon-tep.png');
  476 | 
  477 |   const rows = JSON.parse(readFileSync(join(ROOT, 'apps/gateway/test/fixtures/import/words.json'), 'utf8'));
  478 |   rows.push({ kind: 'word', doc: { vi: 'quả mận', en: 'plum' } }, {
  479 |     kind: 'sentence', doc: {
  480 |       level: 1, topic: 'food', translation: 'I eat eggplant.',
  481 |       tokens: [{ text: 'cà tím.', tag: 'noun' }, { text: 'Em', tag: 'pronoun' }, { text: 'ăn', tag: 'verb' }],
  482 |       accepted: [[1, 2, 0]],
  483 |     },
  484 |   });
  485 |   await page.getByLabel('Tệp nội dung').setInputFiles({ name: 'tu-va-cau.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(rows)) });
  486 |   await requestImportPreview(page);
  487 |   const table = page.getByRole('table', { name: 'Kết quả xem trước' });
  488 |   await expect(table.getByText('Cột vi', { exact: true })).toBeVisible();
  489 |   await expect(table.getByText('OK · Mục mới', { exact: true })).toHaveCount(4);
  490 |   await expect(page.getByText('Sẽ lưu 4 mục: 3 từ, 1 câu', { exact: true })).toBeVisible();
  491 |   await table.getByRole('checkbox', { name: 'Chọn dòng 3' }).uncheck();
  492 |   await expect(page.getByText('Sẽ lưu 3 mục: 2 từ, 1 câu', { exact: true })).toBeVisible();
  493 |   await capture('02-xem-truoc.png');
  494 |   await page.getByRole('button', { name: 'Nhận vào nháp', exact: true }).click();
  495 |   const result = page.getByRole('region', { name: 'Đã lưu 3 mục vào bản nháp' });
  496 |   await expect(result.getByRole('listitem')).toHaveCount(3);
  497 |   for (const name of ['Từ: cà tím', 'Từ: quả mận', 'Câu: Em ăn cà tím.']) {
  498 |     await expect(result.getByRole('listitem').filter({ hasText: name }).getByText('Bản nháp')).toBeVisible();
  499 |   }
  500 |   await expect(result.getByText('Các mục này chưa hiện trong app. Vào Nội dung để xem và gửi duyệt.')).toBeVisible();
  501 |   await capture('03-da-luu-nhap.png');
  502 | 
  503 |   await page.setViewportSize({ width: 360, height: 800 });
  504 |   await checkExportAlignment('Phiên bản nội dung', 'Xuất JSON');
  505 |   await page.getByRole('button', { name: 'English', exact: true }).click();
  506 |   await expect(page.getByRole('heading', { name: 'Saved 3 items as drafts' })).toBeVisible();
  507 |   await checkExportAlignment('Content version', 'Export JSON');
  508 |   expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  509 |   expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  510 |   await page.getByRole('button', { name: 'Tiếng Việt', exact: true }).click();
  511 |   await page.getByRole('button', { name: 'Đi tới Kho nội dung', exact: true }).click();
  512 |   await expect(page.getByRole('button', { name: 'Nội dung', exact: true })).toHaveAttribute('aria-current', 'page');
  513 |   await page.setViewportSize({ width: 1120, height: 780 });
  514 |   await page.getByLabel('Tìm nội dung').fill('cà tím');
  515 |   await expect(page.getByRole('button', { name: /cà tím.*Nháp/i }).first()).toBeVisible();
  516 |   await page.getByRole('button', { name: 'Chủ đề và bài học', exact: true }).click();
  517 |   await page.getByRole('button', { name: /\bu1\b/ }).click();
  518 |   await checkExportAlignment('Phiên bản nội dung', 'Xuất JSON');
  519 |   await page.getByLabel('Phiên bản nội dung').selectOption('approved');
  520 |   const downloaded = page.waitForEvent('download');
  521 |   await page.getByRole('button', { name: 'Xuất JSON', exact: true }).click();
  522 |   const file = await downloaded;
  523 |   expect(file.suggestedFilename()).toBe('cutit-u1-approved.json');
  524 |   expect(JSON.parse(readFileSync((await file.path())!, 'utf8')).unit.id).toBe('u1');
  525 | });
  526 | 
  527 | test('nhập bảng tính và ZIP, tải mẫu và xem trạng thái tranh, WAV', async ({ page }) => {
  528 |   const shots = process.env.E2E_IMPORT_FORMAT_SHOTS;
  529 |   const capture = async (name: string) => {
  530 |     expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  531 |     if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  532 |   };
  533 |   if (shots) mkdirSync(shots, { recursive: true });
  534 |   await page.setViewportSize({ width: 1120, height: 780 });
  535 |   await page.emulateMedia({ reducedMotion: 'reduce' });
  536 |   await page.goto(ADMIN_ORIGIN + '/');
  537 |   await enrollStaff(page, IMPORT_EDITOR);
  538 |   await page.getByRole('button', { name: 'Nhập hàng loạt', exact: true }).click();
  539 |   await expect(page.getByText('Chưa có nội dung xem trước')).toBeVisible();
  540 |   await capture('01-chon-tep.png');
  541 |   await page.getByLabel('Loại nội dung của tệp mẫu').selectOption('sentence');
> 542 |   const [, download] = await Promise.all([
      |                         ^ TimeoutError: page.waitForEvent: Timeout 15000ms exceeded while waiting for event "download"
  543 |     page.waitForResponse(GW + '/admin/v1/content/import/template/sentence.csv').then((response) => {
  544 |       expect(response.status(), 'HTTP khi tải mẫu sentence.csv').toBe(200);
  545 |     }),
  546 |     page.waitForEvent('download', { timeout: 15_000 }),
  547 |     page.getByRole('button', { name: 'Tải mẫu CSV' }).click(),
  548 |   ]);
  549 |   expect(download.suggestedFilename()).toBe('sentence.csv');
  550 | 
  551 |   const fixtures = join(ROOT, 'apps/gateway/test/fixtures/import');
  552 |   const file = page.getByLabel('Tệp nội dung');
  553 |   const table = page.getByRole('table', { name: 'Kết quả xem trước' });
  554 |   await file.setInputFiles(join(fixtures, 'words.xlsx'));
  555 |   await requestImportPreview(page);
  556 |   const invalidRow = table.getByRole('row').filter({ has: page.getByRole('rowheader', { name: '3', exact: true }) });
  557 |   await expect(invalidRow.getByText('Cột vi', { exact: true })).toBeVisible();
  558 |   await expect(invalidRow.getByText('Giá trị bị thiếu hoặc sai định dạng.', { exact: false })).toBeVisible();
  559 |   await expect(table.getByText('Từ: ổi', { exact: true })).toBeVisible();
  560 |   await capture('02-xem-truoc-xlsx.png');
  561 | 
  562 |   await file.setInputFiles(join(fixtures, 'assets.zip'));
  563 |   await requestImportPreview(page);
  564 |   await expect(table.getByText('Tranh sẽ được duyệt khi nhận.')).toBeVisible();
  565 |   await expect(table.getByText('Âm thanh chờ duyệt')).toBeVisible();
  566 |   await page.getByRole('button', { name: 'Nhận vào nháp', exact: true }).click();
  567 |   const result = page.getByRole('region', { name: 'Đã nhận nội dung' });
  568 |   await expect(result.getByRole('listitem')).toHaveCount(3);
  569 |   await expect(result.getByRole('listitem').filter({ hasText: 'Âm thanh: cà' }).getByText('Chờ duyệt')).toBeVisible();
  570 |   await capture('03-da-nhan-zip.png');
  571 | });
  572 | 
```