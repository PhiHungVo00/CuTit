import { expect, type Locator, type Page } from '@playwright/test';

/** Giải một bài học như người học thật — dùng chung cho path.spec.ts và progress-sync.spec.ts */
export interface Strings {
  summary: RegExp;
  answer: RegExp;
  correctOrder: RegExp;
  next: string;
  teachNext: string;
  check: string;
  wordBank: string;
  choices: string;
  skip: RegExp;
  /** chỉ bỏ qua câu nói: câu nghe bỏ qua thì bài chưa tính xong (phải làm nốt), nên trả lời như câu chọn */
  skipSpeak: RegExp;
  storyStart: string;
  /** thẻ “còn câu … chưa làm” khi bài có câu bỏ qua được để dành */
  pending: RegExp;
  settingsLink: string;
  speakSwitch: string;
}
export const VI: Strings = {
  summary: /^Xong bài/,
  answer: /Đáp án: “([^”]+)”/,
  correctOrder: /Câu đúng: “([^”]+)”/,
  next: 'Tiếp →',
  teachNext: 'Tiếp tục',
  check: 'Kiểm tra',
  wordBank: 'Các từ để ghép',
  choices: 'Lựa chọn',
  skip: /Không (nghe|nói) được lúc này/,
  skipSpeak: /Không nói được lúc này/,
  storyStart: 'Trả lời câu hỏi →',
  pending: /^Còn \d+ câu (nghe và nói|nói|nghe) chưa làm/,
  settingsLink: 'Mở Cài đặt học',
  speakSwitch: 'Bài nói'
};
export const EN: Strings = {
  summary: /complete$/,
  answer: /Answer: “([^”]+)”/,
  correctOrder: /Correct sentence: “([^”]+)”/,
  next: 'Next →',
  teachNext: 'Continue',
  check: 'Check',
  wordBank: 'Words to use',
  choices: 'Choices',
  skip: /Can’t (listen|speak) now/,
  skipSpeak: /Can’t speak now/,
  storyStart: 'Answer the questions →',
  pending: /^\d+ (listening and speaking|speaking|listening) item\(s\) left/,
  settingsLink: 'Open learning settings',
  speakSwitch: 'Speaking exercises'
};

/**
 * Máy thử không có micro: bỏ qua câu nói thì bài để dành câu đó (như câu nghe). Làm như người học thật:
 * từ thẻ “còn câu nói chưa làm” mở Cài đặt học, tắt Bài nói (như Duolingo), quay lại bài thì phần còn lại tự xong.
 */
export async function turnOffSpeaking(page: Page, s: Strings) {
  await page.getByRole('link', { name: s.settingsLink }).click();
  const toggle = page.getByRole('switch', { name: s.speakSwitch });
  await expect(toggle).toBeVisible();
  if (await toggle.isChecked()) await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.goBack();
}

export async function skipIntroForRegularPath(page: Page) {
  await page.addInitScript(() => {
    if (localStorage.getItem('becutit.learner')) return;
    localStorage.setItem('becutit.learner', JSON.stringify({
      version: 1, state: { profile: { onboarded: true, skipIntro: true } }
    }));
  });
}

export async function traceIntroLetter(page: Page, glyph: string) {
  const board = page.getByRole('application', { name: new RegExp(`^Khung tô ${glyph},`) });
  await expect(board).toBeVisible();
  await board.scrollIntoViewIfNeeded();
  const strokes = Number(await board.getAttribute('data-stroke-count'));
  expect(strokes).toBeGreaterThan(0);
  for (let index = 0; index < strokes; index++) {
    const points = await board.locator('path.trace-ghost').nth(index).evaluate((element: SVGPathElement) => {
      const matrix = element.getScreenCTM()!;
      const length = element.getTotalLength();
      return Array.from({ length: 21 }, (_, point) => {
        const { x, y } = element.getPointAtLength(length * point / 20).matrixTransform(matrix);
        return { x, y };
      });
    });
    await page.mouse.move(points[0].x, points[0].y);
    await page.mouse.down();
    for (const { x, y } of points.slice(1)) await page.mouse.move(x, y);
    await page.mouse.up();
    await expect(board).toHaveAttribute('data-stroke-index', String(index + 1));
  }
  await page.getByRole('button', { name: VI.teachNext, exact: true }).click();
}

export async function assembleIntroWord(page: Page, vowel: string, word: string) {
  const [onset, tone] = word === 'cá' ? ['c', 'thanh sắc'] : ['b', 'thanh huyền'];
  for (const [group, piece] of [['Âm đầu', onset], ['Vần', vowel], ['Dấu thanh', tone]]) {
    await page.getByRole('radiogroup', { name: group, exact: true }).getByRole('radio', { name: piece, exact: true }).click();
  }
  await page.getByRole('button', { name: VI.check, exact: true }).click();
  await expect(page.locator('.assemble .feedback')).toContainText(word);
  await expect(page.locator('.assemble .feedback')).not.toHaveClass(/wrong/);
  await page.getByRole('button', { name: VI.next, exact: true }).click();
}

/** Bài a và o có cả nghe, tô và ghép; câu tranh có thể chuyển sang nghe khi thiếu tệp. */
export async function solveFirstIntroLesson(page: Page) {
  const summary = page.getByRole('heading', { level: 1, name: VI.summary });
  const pending = page.getByRole('heading', { level: 1, name: VI.pending });
  for (const [vowel, word] of [['a', 'cá'], ['o', 'bò']]) {
    for (const answer of [vowel, word]) {
      const option = page.getByRole('group', { name: VI.choices }).getByRole('button', { name: answer, exact: true });
      const teach = page.getByRole('button', { name: VI.teachNext, exact: true });
      // Vào lại bài đang làm dở thì làm tiếp đúng chỗ: thẻ dạy đã qua không hiện lại.
      await expect(teach.or(option)).toBeVisible();
      if (await teach.isVisible()) await teach.click();
      await option.click();
      await expect(option).toHaveAttribute('data-result', 'right');
      await page.getByRole('button', { name: VI.next, exact: true }).click();
      if (answer === vowel) await traceIntroLetter(page, vowel);
    }
    // Câu nói đầu tiên: bấm “không nói được”; câu nói sau đó tự để dành (hoặc tự bỏ khi đã tắt Bài nói).
    if (vowel === 'a') {
      const skip = page.getByRole('button', { name: VI.skipSpeak });
      const next = page.getByRole('radiogroup', { name: 'Âm đầu', exact: true });
      await expect(skip.or(next)).toBeVisible();
      if (await skip.isVisible()) await skip.click();
    }
    await assembleIntroWord(page, vowel, word);
  }
  await expect(summary.or(pending)).toBeVisible();
  if (await pending.isVisible()) await turnOffSpeaking(page, VI);
  await expect(summary).toBeVisible();
}

export async function continueTeaching(section: Locator, label: string, beforeClick?: () => Promise<void>) {
  const next = section.getByRole('button', { name: label, exact: true });
  if (!(await next.isVisible())) return false;
  if (beforeClick) await beforeClick();
  await next.click();
  return true;
}

/**
 * Làm hết một bài như người học “chăm nhưng chưa biết gì”: lần đầu chọn đại; sai thì nhớ đáp án hiện ra
 * trong phản hồi, câu đó quay lại cuối phiên thì chọn đúng. Bài nói bấm “không nói được lúc này” (bài để dành câu nói;
 * hết bài thì tắt Bài nói trong Cài đặt học rồi quay lại); bài nghe trả lời như câu chọn.
 * Trả về số câu đã trả lời. `onItem` để kiểm tra bố cục giữa bài.
 */
export async function solveLesson(page: Page, s: Strings, memory = new Map<string, string>(), onItem?: () => Promise<void>) {
  const summary = page.getByRole('heading', { level: 1, name: s.summary });
  // Bài học: tiêu đề thẻ; bài kiểm tra vượt: dòng đầu thẻ (tiêu đề trang vẫn là “Kiểm tra vượt”, khớp `summary`).
  const pending = page.getByText(s.pending).first();
  let answered = 0;
  for (let guard = 0; guard < 40; guard++) {
    const q = page.locator('#ct-ex-q');
    await expect(summary.or(q).or(pending).first()).toBeVisible();
    if (await pending.isVisible()) {
      await turnOffSpeaking(page, s);
      continue;
    }
    if (await summary.isVisible()) return answered;
    const section = page.locator('section[aria-labelledby="ct-ex-q"]');
    // Bài nói/thanh/truyện tải lười (Suspense, khung chờ aria-busy): chờ hiện xong rồi mới xem có nút nào —
    // isVisible() không chờ, trên CI chunk tải chậm thì lỡ nút đọc câu hoặc bấm nhầm “Không nói được” (xem nhật ký CI-CD)
    await expect(section.locator('[aria-busy="true"]')).toHaveCount(0);
    if (await continueTeaching(section, s.teachNext, onItem)) continue;
    const shown = (await section.locator('p[lang="vi"]').first().textContent({ timeout: 50 }).catch(() => '')) ?? '';
    // Câu nghe không có chữ đề riêng: thêm bộ lựa chọn vào khóa để đáp án nhớ được không lẫn sang câu nghe khác.
    // Chỉ câu nghe: câu khác giữ khóa theo đề để nhớ được qua các lượt (lượt mới đổi lựa chọn nhiễu).
    const listening = !shown && (await section.getByRole('button', { name: s.skip }).isVisible()) && !(await section.getByRole('button', { name: s.skipSpeak }).isVisible());
    const options = listening ? (await section.getByRole('group', { name: s.choices }).getByRole('button').allTextContents()).sort().join('/') : '';
    const key = (await section.locator('#ct-ex-q').textContent()) + '|' + shown + '|' + options;
    if (onItem) await onItem();

    const skip = section.getByRole('button', { name: s.skipSpeak });
    const storyStart = section.getByRole('button', { name: s.storyStart, exact: true });
    if (await skip.isVisible()) {
      await skip.click();
    } else if (await storyStart.isVisible()) {
      await storyStart.click();
      continue;
    } else if (await section.getByRole('group', { name: s.wordBank }).isVisible()) {
      const bank = section.getByRole('group', { name: s.wordBank });
      const known = memory.get(key);
      if (known) {
        // token có thể nhiều chữ (vd. "bao nhiêu tiền"): ghép tham lam theo nút có trong kho từ
        const labels = (await bank.getByRole('button').allTextContents()).map((x) => x.trim());
        let rest = known;
        while (rest.length) {
          const tok = labels.filter((l) => rest === l || rest.startsWith(l + ' ')).sort((a, b) => b.length - a.length)[0];
          await bank.getByRole('button', { name: tok, exact: true }).click();
          rest = rest.slice(tok.length).trim();
        }
      } else {
        const n = await bank.getByRole('button').count();
        for (let i = 0; i < n; i++) await bank.getByRole('button').nth(i).click();
      }
      await section.getByRole('button', { name: s.check }).click();
      const fb = (await section.getByRole('status').textContent()) ?? '';
      const m = fb.match(s.correctOrder);
      if (m) memory.set(key, m[1]);
      await section.getByRole('button', { name: s.next }).click();
    } else {
      const group = section.getByRole('group', { name: s.choices });
      const known = memory.get(key);
      if (known) await group.getByRole('button', { name: known, exact: true }).click();
      else await group.getByRole('button').first().click();
      const fb = (await section.getByRole('status').textContent()) ?? '';
      const m = fb.match(s.answer);
      if (m) memory.set(key, m[1]);
      await section.getByRole('button', { name: s.next }).click();
    }
    answered++;
  }
  throw new Error('bài học không kết thúc');
}

/** Tình huống unit 1: chọn lần lượt từng câu rồi bấm Tiếp (mọi lượt chọn đều hiện đúng/sai trước khi đi tiếp). */
export async function answerDialogue(page: Page, choices: readonly string[]) {
  for (const name of choices) {
    await page.getByRole('button', { name }).click();
    await page.getByRole('button', { name: 'Tiếp →' }).click();
  }
}

/** Đi hết tình huống unit 1 bằng các câu đúng. */
export async function finishUnit1Dialogue(page: Page) {
  await answerDialogue(page, ['Cháu chào bác ạ!', 'Cháu tên là Mai ạ.', 'Bác có khỏe không ạ?', 'Cháu chào bác, tạm biệt bác ạ!']);
  await expect(page.getByRole('heading', { name: 'Hoàn thành tình huống!' })).toBeVisible();
}
