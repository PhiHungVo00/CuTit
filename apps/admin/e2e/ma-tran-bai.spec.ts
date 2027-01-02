import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { BUNDLED, DIALECT_DICTIONARY, HONORIFIC_PAIRS_20 } from '@vietlearning/content';
import { ADMIN_ORIGIN, GW, checkTraceCss, createGatewayHarness, dismissGuide, enrollStaff, fixture, png } from './gateway';
import { openNav } from './helpers';

const ENABLED = process.env.E2E_MA_TRAN === '1';
const MATRIX_OUT = process.env.E2E_MATRIX_OUT?.trim() || join(tmpdir(), 'admin-ma-tran-bai.json');
const MATRIX_BASE = MATRIX_OUT.replace(/\.json$/i, '');
const unitReportPath = (unitId: string): string => `${MATRIX_BASE}-${unitId}.json`;
const UNIT_FILTER = new Set(
  (process.env.E2E_UNITS ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
);
const UNITS = UNIT_FILTER.size > 0
  ? BUNDLED.course.units.filter((unit) => UNIT_FILTER.has(unit.id))
  : BUNDLED.course.units;
const DO_NOT_SAVE_TITLE = 'a và o';

interface ExistingCell {
  unitId: string;
  unitTitle: string;
  lessonId: string;
  lessonTitle: string;
  index: number;
  type: string;
  status: 'pass' | 'fail';
  reason?: string;
}

interface MatrixCell {
  unitId: string;
  unitTitle: string;
  lessonId: string;
  lessonTitle: string;
  type: string;
  status: 'pass' | 'fail';
  added: boolean;
  reordered: 'pass' | 'skip-single' | 'fail';
  previewed: boolean;
  traceFillOk?: boolean;
  deleted: boolean;
  countBefore: number;
  countAfter: number;
  reason?: string;
}

interface PersistCell {
  unitId: string;
  unitTitle: string;
  lessonId: string;
  lessonTitle: string;
  phase: 'persist_add' | 'persist_delete';
  status: 'pass' | 'fail';
  reason?: string;
}

interface UnitMatrixReport {
  unitId: string;
  unitTitle: string;
  startedAt: string;
  updatedAt: string;
  finishedAt?: string;
  gatewayUrl: string;
  totalLessons: number;
  summary: {
    total: number;
    passed: number;
    failed: number;
    existingFailed: number;
    matrixFailed: number;
    persistFailed: number;
  };
  existing: ExistingCell[];
  matrix: MatrixCell[];
  persistence: PersistCell[];
}

interface ExerciseFixtures {
  guideId: string;
  pairId: string;
  dialectId: string;
  syllableId: string;
}

type ExerciseCase = { type: string; ref?: string; glyph?: string; toneWord?: string; targetKind?: 'syllable' };

function createUnitReport(unitId: string, unitTitle: string, totalLessons: number): UnitMatrixReport {
  const now = new Date().toISOString();
  return {
    unitId,
    unitTitle,
    startedAt: now,
    updatedAt: now,
    gatewayUrl: GW,
    totalLessons,
    summary: { total: 0, passed: 0, failed: 0, existingFailed: 0, matrixFailed: 0, persistFailed: 0 },
    existing: [],
    matrix: [],
    persistence: [],
  };
}

function writeUnitReport(report: UnitMatrixReport, finished = false): string {
  const existingFailed = report.existing.filter((c) => c.status === 'fail').length;
  const matrixFailed = report.matrix.filter((c) => c.status === 'fail').length;
  const persistFailed = report.persistence.filter((c) => c.status === 'fail').length;
  const total = report.existing.length + report.matrix.length + report.persistence.length;
  const failed = existingFailed + matrixFailed + persistFailed;
  report.summary = { total, passed: total - failed, failed, existingFailed, matrixFailed, persistFailed };
  report.updatedAt = new Date().toISOString();
  if (finished) report.finishedAt = report.updatedAt;
  const outPath = unitReportPath(report.unitId);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  return outPath;
}

function buildCases(fx: ExerciseFixtures): ExerciseCase[] {
  return [
    { type: 'meaning', ref: 'w1' },
    { type: 'listen', ref: 'w1' },
    { type: 'fill', ref: 's1' },
    { type: 'build', ref: 's1' },
    { type: 'speak', ref: 's1' },
    { type: 'tone', toneWord: 'ba' },
    { type: 'pronoun', ref: fx.pairId },
    { type: 'dialect', ref: fx.dialectId },
    { type: 'situation', ref: 'hs1' },
    { type: 'story', ref: 'st1' },
    { type: 'teach', ref: fx.syllableId, targetKind: 'syllable' },
    { type: 'pickImage', ref: fx.syllableId, targetKind: 'syllable' },
    { type: 'listenPick', ref: fx.syllableId },
    { type: 'assemble', ref: fx.syllableId },
    { type: 'trace', glyph: fx.guideId },
  ];
}

const errorMessage = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/\s+/g, ' ').trim().slice(0, 400);

const unitUsername = (unitId: string): string => `matran.${unitId.toLowerCase()}`;
const FIXTURE_USER = 'matran.dulieu';

const harness = createGatewayHarness('admin-ma-tran-', {
  // Ma trận 91 bài × 15 dạng gọi rất nhiều API liên tiếp.
  ADMIN_API_RATE_LIMIT_PER_MINUTE: '10000',
});

let sharedFixtures: ExerciseFixtures | undefined;

async function setupFixturesViaUi(page: Page): Promise<ExerciseFixtures> {
  const auth = page.waitForRequest(
    (request) => request.url() === `${GW}/admin/v1/session` && Boolean(request.headers().authorization),
  );
  await page.goto(ADMIN_ORIGIN);
  await enrollStaff(page, FIXTURE_USER, harness.password, harness.invites.get(FIXTURE_USER)!);
  await dismissGuide(page);
  await openNav(page, 'Bài học', 'Soạn', 'Kho học liệu');

  const create = page.getByRole('combobox', { name: 'Soạn mục mới' });
  await create.selectOption('letter');
  await page.getByLabel('Mặt chữ', { exact: true }).fill('f');
  await page.getByLabel('Cách đọc', { exact: true }).fill('ép');
  const grid = page.getByRole('img', { name: 'Lưới vẽ nét mẫu' });
  await grid.scrollIntoViewIfNeeded();
  const box = (await grid.boundingBox())!;
  const draw = async ([start, ...points]: [number, number][]) => {
    await page.mouse.move(box.x + box.width * start[0], box.y + box.height * start[1]);
    await page.mouse.down();
    for (const [x, y] of points) await page.mouse.move(box.x + box.width * x, box.y + box.height * y, { steps: 4 });
    await page.mouse.up();
  };
  await draw([[0.62, 0.29], [0.53, 0.265], [0.45, 0.275], [0.41, 0.31], [0.40, 0.625]]);
  await draw([[0.27, 0.43], [0.6, 0.43]]);
  await expect(grid.locator('path')).toHaveCount(2);
  const saveLetter = page.waitForResponse(
    (response) => response.url().endsWith('/content/items') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  const letterRes = await saveLetter;
  expect(letterRes.status()).toBe(200);
  const guideId = ((await letterRes.json()) as { current: { id: string } }).current.id;

  const token = (await auth).headers().authorization!.slice('Bearer '.length);
  const createApproved = async (kind: string, doc: object): Promise<string> => {
    const { current } = await fixture<{ current: { id: string; hash: string } }>(
      '/admin/v1/content/items',
      'POST',
      { kind, doc },
      token,
    );
    const path = `/admin/v1/content/items/${current.id}`;
    const submitted = await fixture<{ current: { hash: string } }>(
      `${path}/submit`,
      'POST',
      { baseHash: current.hash },
      token,
    );
    await fixture(`${path}/approve`, 'POST', { baseHash: submitted.current.hash }, token);
    return current.id;
  };
  const pairId = await createApproved('honorific_pair', HONORIFIC_PAIRS_20[0]);
  // ReferenceInput cho dialect mặc định chọn miền Trung và chỉ hiện mục có central khác north.
  const dialectSeed = DIALECT_DICTIONARY.find((d) => d.central && d.central !== d.north) ?? DIALECT_DICTIONARY[0];
  const dialectId = await createApproved('dialect_entry', dialectSeed);

  await create.selectOption('media');
  await page.getByRole('button', { name: 'Tải lên', exact: true }).click();
  await page.getByLabel('Tệp ảnh').setInputFiles({ name: 'tranh-thu.png', mimeType: 'image/png', buffer: png() });
  await page.getByLabel('Mô tả ảnh tiếng Việt').fill('Hình thử cho ma trận bài');
  await page.getByLabel('Mô tả ảnh tiếng Anh').fill('Matrix sample syllable image');
  const upload = page.waitForResponse((response) => response.url().endsWith('/media/upload'));
  await page.getByRole('button', { name: 'Lưu tranh' }).click();
  const uploadRes = await upload;
  expect(uploadRes.status()).toBe(200);
  const imageId = ((await uploadRes.json()) as { current: { id: string } }).current.id;

  await create.selectOption('syllable');
  await page.getByLabel('Tiếng Việt', { exact: true }).fill('á');
  await page.getByLabel('Tiếng Anh', { exact: true }).fill('sample sound');
  const pickRef = async (label: RegExp, id: string) => {
    await page.getByRole('searchbox', { name: label }).fill(id);
    await page.locator('.content-results').getByText(id, { exact: true }).click();
  };
  await pickRef(/^Tìm vần$/i, 'l1');
  await page.getByLabel('Thanh điệu', { exact: true }).selectOption('sac');
  await pickRef(/^Tìm tranh$/i, imageId);
  const saveSyllable = page.waitForResponse(
    (response) => response.url().endsWith('/content/items') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Tạo bản nháp' }).click();
  const syllableRes = await saveSyllable;
  expect(syllableRes.status()).toBe(200);
  const syllableId = ((await syllableRes.json()) as { current: { id: string } }).current.id;

  return { guideId, pairId, dialectId, syllableId };
}

async function openUnitPath(page: Page, unitId: string): Promise<void> {
  await openNav(page, 'Bài học', 'Soạn', 'Lộ trình');
  const unitsPanel = page.locator('.content-layout > section').first();
  const unitBtn = unitsPanel.locator('button.item').filter({ has: page.getByText(unitId, { exact: true }) });
  await expect(unitBtn).toBeVisible({ timeout: 20_000 });
  await unitBtn.click();
  await expect(page.locator('.content-detail .content-editor-head').getByText(new RegExp(`^${unitId}\\s*·`))).toBeVisible({
    timeout: 20_000,
  });
}

async function selectLessonByIndex(page: Page, lessonIndex: number, expectedTitle: string): Promise<Locator> {
  const lessonRows = page.locator('.content-detail .content-editor form > section.content-group > ol.content-order > li.content-order-row');
  await lessonRows.nth(lessonIndex).locator('button.item').click();
  const lesson = page.locator('.content-lesson');
  await expect(lesson.locator('.content-lesson-head h3')).toHaveText(expectedTitle, { timeout: 10_000 });
  return lesson;
}

async function closePreviewIfOpen(preview: Locator): Promise<void> {
  const closeBtn = preview.getByRole('button', { name: 'Đóng xem trước' });
  if (await closeBtn.isVisible().catch(() => false)) {
    await closeBtn.click();
    await expect(preview).toHaveCount(0, { timeout: 10_000 });
  }
}

async function waitForPreviewSettled(preview: Locator): Promise<{ kind: 'load-error'; reason: string } | { kind: 'ok' }> {
  const loadError = preview.locator('div.error[role="alert"]');
  const progress = preview.locator('.content-preview-progress');
  await expect(loadError.or(progress).first()).toBeVisible({ timeout: 25_000 });
  if (await loadError.isVisible()) {
    return { kind: 'load-error', reason: (await loadError.innerText()).replace(/\s+/g, ' ').trim() };
  }
  return { kind: 'ok' };
}

async function inspectCurrentPreviewStep(
  preview: Locator,
  type: string,
): Promise<{ ok: boolean; traceFillOk?: boolean; reason?: string }> {
  const unavailable = preview.locator('p.error[role="alert"]');
  const content = preview.locator('.content-preview.cu');
  await expect(content.or(unavailable).first()).toBeVisible({ timeout: 15_000 });
  if (await unavailable.isVisible()) {
    return { ok: false, reason: (await unavailable.innerText()).replace(/\s+/g, ' ').trim() };
  }
  // Chờ các dạng bài lazy (Suspense fallback .ex-wait) dựng xong.
  await expect(content.locator('.ex-wait')).toHaveCount(0, { timeout: 15_000 });
  if (type === 'trace') {
    const board = content.locator('.trace-board');
    try {
      await expect(board).toBeVisible({ timeout: 10_000 });
    } catch {
      const caption = (await content.innerText()).replace(/\s+/g, ' ').trim().slice(0, 200);
      return { ok: false, traceFillOk: false, reason: `Không thấy khung tô (.trace-board): ${caption}` };
    }
    const css = await checkTraceCss(board);
    if (!css.ok) return { ok: false, traceFillOk: false, reason: css.reason };
    return { ok: true, traceFillOk: true };
  }
  return { ok: true };
}

async function addExercise(lesson: Locator, ex: ExerciseCase): Promise<void> {
  await lesson.getByRole('combobox', { name: 'Chọn dạng bài' }).selectOption(ex.type);
  if (ex.targetKind) {
    await lesson.getByRole('combobox', { name: 'Nội dung bài tập' }).selectOption(ex.targetKind);
  }
  if (ex.ref) {
    const box = lesson.locator('.content-add').getByRole('searchbox');
    await box.fill(ex.ref);
    await lesson.locator('.content-add .content-results').getByText(ex.ref, { exact: true }).click();
  }
  if (ex.toneWord) {
    await lesson.getByLabel('Tiếng Việt', { exact: true }).fill(ex.toneWord);
  }
  if (ex.glyph) {
    const glyphSelect = lesson.getByRole('combobox', { name: 'Chữ hoặc dấu cần tô' });
    await expect(glyphSelect.locator(`option[value="${ex.glyph}"]`)).toBeAttached({ timeout: 20_000 });
    await glyphSelect.selectOption(ex.glyph);
  }
  await lesson.getByRole('button', { name: 'Thêm bài tập', exact: true }).click();
}

async function removeExerciseAt(lesson: Locator, index: number, expectedAfter: number): Promise<void> {
  const rows = lesson.locator('.content-order-row');
  await rows.nth(index).getByRole('button', { name: new RegExp(`^Bỏ ${index + 1}\\.`) }).click();
  await expect(rows).toHaveCount(expectedAfter, { timeout: 10_000 });
}

test.describe('ma trận soạn bài toàn khóa', () => {
  test.skip(!ENABLED, 'Đặt E2E_MA_TRAN=1 để chạy ma trận soạn bài.');

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    if (UNITS.length === 0) {
      throw new Error(`E2E_UNITS="${process.env.E2E_UNITS}" không khớp chương nào.`);
    }
    harness.init();
    await harness.start();
    await harness.waitForSeeded();
    // PGlite chỉ một tiến trình: dừng Gateway trước khi CLI cấp tài khoản.
    await harness.stop();
    harness.grant(FIXTURE_USER, 'owner');
    for (const unit of UNITS) {
      harness.grant(unitUsername(unit.id), 'owner');
    }
    await harness.start();
    const ctx = await browser.newContext({ locale: 'vi-VN' });
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(15_000);
      sharedFixtures = await setupFixturesViaUi(page);
    } finally {
      await ctx.close();
    }
  });

  test.afterAll(async () => {
    await harness.cleanup();
  });

  for (const unit of UNITS) {
    test(`chương ${unit.id}: ${unit.title} (${unit.lessons.length} bài)`, async ({ page }) => {
      test.setTimeout(15 * 60_000);
      page.setDefaultTimeout(15_000);
      const fx = sharedFixtures;
      if (!fx) throw new Error('Thiếu dữ liệu mẫu khởi tạo ở beforeAll.');
      const cases = buildCases(fx);
      const unitFailures: string[] = [];
      const report = createUnitReport(unit.id, unit.title, unit.lessons.length);

      await page.goto(ADMIN_ORIGIN);
      await enrollStaff(page, unitUsername(unit.id), harness.password, harness.invites.get(unitUsername(unit.id))!);
      await dismissGuide(page);
      await openUnitPath(page, unit.id);

      const preview = page.getByRole('dialog');

      for (const [lessonIndex, lessonMeta] of unit.lessons.entries()) {
        const lesson = await selectLessonByIndex(page, lessonIndex, lessonMeta.title);
        const rows = lesson.locator('.content-order-row');
        const initialCount = await rows.count();
        const isProtected = lessonMeta.title.trim().toLowerCase() === DO_NOT_SAVE_TITLE;

        // 1) Lướt qua mọi bài tập có sẵn trong xem trước một lần.
        if (lessonMeta.exercises.length > 0) {
          try {
            await lesson.getByRole('button', { name: 'Xem trước', exact: true }).click();
            const settled = await waitForPreviewSettled(preview);
            if (settled.kind === 'load-error') {
              for (const [i, ex] of lessonMeta.exercises.entries()) {
                report.existing.push({
                  unitId: unit.id,
                  unitTitle: unit.title,
                  lessonId: lessonMeta.id,
                  lessonTitle: lessonMeta.title,
                  index: i,
                  type: ex.type,
                  status: 'fail',
                  reason: `Không mở được xem trước bài: ${settled.reason}`,
                });
                unitFailures.push(`[existing] ${unit.id}/${lessonMeta.id}#${i} (${ex.type}): ${settled.reason}`);
              }
            } else {
              for (const [i, ex] of lessonMeta.exercises.entries()) {
                await expect(preview.getByText(`Bài tập ${i + 1}/${lessonMeta.exercises.length}`, { exact: true })).toBeVisible({
                  timeout: 15_000,
                });
                const check = await inspectCurrentPreviewStep(preview, ex.type);
                report.existing.push({
                  unitId: unit.id,
                  unitTitle: unit.title,
                  lessonId: lessonMeta.id,
                  lessonTitle: lessonMeta.title,
                  index: i,
                  type: ex.type,
                  status: check.ok ? 'pass' : 'fail',
                  ...(check.reason ? { reason: check.reason } : {}),
                });
                if (!check.ok) {
                  unitFailures.push(`[existing] ${unit.id}/${lessonMeta.id}#${i} (${ex.type}): ${check.reason}`);
                }
                if (i + 1 < lessonMeta.exercises.length) {
                  await preview.getByRole('button', { name: 'Bài tập sau' }).click();
                }
              }
            }
          } catch (err) {
            const reason = errorMessage(err);
            report.existing.push({
              unitId: unit.id,
              unitTitle: unit.title,
              lessonId: lessonMeta.id,
              lessonTitle: lessonMeta.title,
              index: -1,
              type: 'preview',
              status: 'fail',
              reason,
            });
            unitFailures.push(`[existing] ${unit.id}/${lessonMeta.id}: ${reason}`);
          } finally {
            await closePreviewIfOpen(preview);
          }
        }

        // 2) Ma trận 15 dạng bài: thêm -> đưa lên -> xem trước đúng bài vừa thêm -> xóa.
        for (const ex of cases) {
          const cell: MatrixCell = {
            unitId: unit.id,
            unitTitle: unit.title,
            lessonId: lessonMeta.id,
            lessonTitle: lessonMeta.title,
            type: ex.type,
            status: 'fail',
            added: false,
            reordered: 'fail',
            previewed: false,
            deleted: false,
            countBefore: initialCount,
            countAfter: await rows.count(),
          };
          let addedIndex = -1;
          try {
            await addExercise(lesson, ex);
            await expect(rows).toHaveCount(initialCount + 1, { timeout: 15_000 });
            cell.added = true;
            addedIndex = initialCount;

            if (initialCount >= 1) {
              const prevName = (await rows.nth(initialCount - 1).locator('strong').innerText()).replace(/^\d+\. /, '');
              const addedName = (await rows.nth(initialCount).locator('strong').innerText()).replace(/^\d+\. /, '');
              await lesson.getByRole('button', { name: new RegExp(`^Đưa ${initialCount + 1}\\..* lên$`) }).click();
              addedIndex = initialCount - 1;
              await expect(rows.nth(initialCount - 1).locator('strong')).toHaveText(`${initialCount}. ${addedName}`);
              await expect(rows.nth(initialCount).locator('strong')).toHaveText(`${initialCount + 1}. ${prevName}`);
              cell.reordered = 'pass';
            } else {
              // Bài chỉ có 1 bài tập (vd. bài nhập vai rỗng ban đầu): kiểm nút Đưa lên bị khóa.
              await expect(lesson.getByRole('button', { name: /^Đưa 1\..* lên$/ })).toBeDisabled();
              cell.reordered = 'skip-single';
              addedIndex = 0;
            }

            await lesson.getByRole('button', { name: 'Xem trước', exact: true }).click();
            const settled = await waitForPreviewSettled(preview);
            if (settled.kind === 'load-error') {
              cell.reason = `Không mở được xem trước bài: ${settled.reason}`;
            } else {
              const total = initialCount + 1;
              for (let step = 0; step < addedIndex; step++) {
                await preview.getByRole('button', { name: 'Bài tập sau' }).click();
              }
              await expect(preview.getByText(`Bài tập ${addedIndex + 1}/${total}`, { exact: true })).toBeVisible({
                timeout: 15_000,
              });
              const check = await inspectCurrentPreviewStep(preview, ex.type);
              if (check.traceFillOk !== undefined) cell.traceFillOk = check.traceFillOk;
              if (check.ok) cell.previewed = true;
              else cell.reason = check.reason;
            }
          } catch (err) {
            cell.reason = cell.reason ?? errorMessage(err);
          } finally {
            await closePreviewIfOpen(preview);
            if (cell.added && addedIndex >= 0) {
              try {
                await removeExerciseAt(lesson, addedIndex, initialCount);
                cell.deleted = true;
              } catch (err) {
                cell.reason = cell.reason ?? `Không xóa được bài tập tạm: ${errorMessage(err)}`;
              }
            } else {
              // Phòng hờ bị dừng giữa chừng khi số dòng lệch so với ban đầu.
              let current = await rows.count();
              while (current > initialCount) {
                try {
                  await removeExerciseAt(lesson, current - 1, current - 1);
                  current -= 1;
                } catch {
                  break;
                }
              }
            }
            cell.countAfter = await rows.count();
          }

          cell.status =
            cell.added &&
            (cell.reordered === 'pass' || cell.reordered === 'skip-single') &&
            cell.previewed &&
            cell.deleted &&
            cell.countAfter === cell.countBefore
              ? 'pass'
              : 'fail';

          report.matrix.push(cell);
          if (cell.status === 'fail') {
            unitFailures.push(`[matrix] ${unit.id}/${lessonMeta.id} (${ex.type}): ${cell.reason ?? 'Thao tác không trọn vẹn'}`);
          }
        }

        if (isProtected) {
          // Với bài "a và o": kiểm lại số bài tập còn nguyên và không lưu thay đổi nào.
          expect(await rows.count()).toBe(initialCount);
        }

        // Ghi dần sau mỗi bài vào tệp riêng của chương (tránh mất dữ liệu khi worker khởi động lại).
        writeUnitReport(report);
      }

      // 3) Lưu chương, tải lại, kiểm còn nguyên cho một lượt thêm và một lượt xóa (KHÔNG chọn "a và o").
      const saveTargetIdx = unit.lessons.findIndex((l) => l.title.trim().toLowerCase() !== DO_NOT_SAVE_TITLE);
      if (saveTargetIdx >= 0) {
        const targetMeta = unit.lessons[saveTargetIdx]!;
        const unitPut = () =>
          page.waitForResponse(
            (res) => res.url() === `${GW}/admin/v1/content/items/${unit.id}` && res.request().method() === 'PUT',
            { timeout: 20_000 },
          );
        let initialCount = 0;
        let addSavedOk = false;
        try {
          const lesson = await selectLessonByIndex(page, saveTargetIdx, targetMeta.title);
          const rows = lesson.locator('.content-order-row');
          initialCount = await rows.count();
          await addExercise(lesson, { type: 'meaning', ref: 'w1' });
          await expect(rows).toHaveCount(initialCount + 1);
          const putAdd = unitPut();
          await page.locator('.content-detail').getByRole('button', { name: 'Lưu', exact: true }).click();
          expect((await putAdd).status()).toBe(200);
          await expect(page.getByText('Đã lưu bản chỉnh sửa.')).toBeVisible();

          await page.reload();
          await openUnitPath(page, unit.id);
          const reloaded = await selectLessonByIndex(page, saveTargetIdx, targetMeta.title);
          await expect(reloaded.locator('.content-order-row')).toHaveCount(initialCount + 1);
          addSavedOk = true;
          report.persistence.push({
            unitId: unit.id,
            unitTitle: unit.title,
            lessonId: targetMeta.id,
            lessonTitle: targetMeta.title,
            phase: 'persist_add',
            status: 'pass',
          });
        } catch (err) {
          const reason = errorMessage(err);
          report.persistence.push({
            unitId: unit.id,
            unitTitle: unit.title,
            lessonId: targetMeta.id,
            lessonTitle: targetMeta.title,
            phase: 'persist_add',
            status: 'fail',
            reason,
          });
          unitFailures.push(`[persist_add] ${unit.id}/${targetMeta.id}: ${reason}`);
        }

        if (addSavedOk) {
          try {
            const lesson = await selectLessonByIndex(page, saveTargetIdx, targetMeta.title);
            const rows = lesson.locator('.content-order-row');
            await removeExerciseAt(lesson, initialCount, initialCount);
            const putDelete = unitPut();
            await page.locator('.content-detail').getByRole('button', { name: 'Lưu', exact: true }).click();
            expect((await putDelete).status()).toBe(200);
            await expect(page.getByText('Đã lưu bản chỉnh sửa.')).toBeVisible();

            await page.reload();
            await openUnitPath(page, unit.id);
            const reloaded = await selectLessonByIndex(page, saveTargetIdx, targetMeta.title);
            await expect(reloaded.locator('.content-order-row')).toHaveCount(initialCount);
            report.persistence.push({
              unitId: unit.id,
              unitTitle: unit.title,
              lessonId: targetMeta.id,
              lessonTitle: targetMeta.title,
              phase: 'persist_delete',
              status: 'pass',
            });
          } catch (err) {
            const reason = errorMessage(err);
            report.persistence.push({
              unitId: unit.id,
              unitTitle: unit.title,
              lessonId: targetMeta.id,
              lessonTitle: targetMeta.title,
              phase: 'persist_delete',
              status: 'fail',
              reason,
            });
            unitFailures.push(`[persist_delete] ${unit.id}/${targetMeta.id}: ${reason}`);
          }
        }
        writeUnitReport(report);
      }

      const outPath = writeUnitReport(report, true);
      expect(unitFailures, `Ô trượt ở chương ${unit.id} (xem ${outPath})`).toEqual([]);
    });
  }
});
