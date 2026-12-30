import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import type { Dialogue } from '@vietlearning/content';
import { DialogueRunner } from './DialogueRunner';

const sfx = vi.hoisted(() => ({ playSfx: vi.fn(), haptic: vi.fn() }));
const audio = vi.hoisted(() => ({ playText: vi.fn(), stopPlayback: vi.fn() }));
vi.mock('@vietlearning/shared/audio', () => sfx);
vi.mock('../audio/coursePlayer', () => audio);

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi', dialect: 'north' });
  sfx.playSfx.mockClear();
  audio.playText.mockClear();
  audio.stopPlayback.mockClear();
});
afterEach(cleanup);

const d: Dialogue = {
  id: 't',
  unit: 'u1',
  aiScenarioId: 'sc5',
  title: 'Gặp hàng xóm',
  titleEn: 'Neighbour',
  reviewed: true,
  start: 'a',
  nodes: [
    {
      id: 'a',
      cutit: 'Bạn chào bác thế nào?',
      cutitEn: 'How do you greet?',
      context: { speakerAge: 20, listenerAge: 50, relation: 'social' },
      a6: { speaker: 'cháu', listener: 'bác' },
      options: [
        { text: 'Cháu chào bác ạ', textEn: 'Hello (polite)', next: 'b', a6: { speaker: 'cháu', listener: 'bác' } },
        { text: 'Tao chào mày', textEn: 'Hello (rude)', next: 'b', a6: { speaker: 'tao', listener: 'mày' } }
      ]
    },
    { id: 'b', cutit: 'Tạm biệt nhé', cutitEn: 'Bye', options: [{ text: 'Tạm biệt bác', textEn: 'Bye', next: 'end-ok' }, { text: 'Hừ', textEn: 'Hmph', next: 'end-retry' }] }
  ]
};

const pick = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const next = () => fireEvent.click(screen.getByRole('button', { name: 'Tiếp →' }));

describe('DialogueRunner', () => {
  it('chọn sai: tô xanh câu đúng, câu đã chọn đánh dấu sai', () => {
    render(<DialogueRunner dialogue={d} onDone={vi.fn()} />);
    pick('Tao chào mày');
    const right = screen.getByRole('button', { name: 'Cháu chào bác ạ' });
    expect(right.getAttribute('data-result')).toBe('right');
    expect(right.style.borderColor).toBe('var(--green)');
    const wrong = screen.getByRole('button', { name: 'Tao chào mày' });
    expect(wrong.getAttribute('data-result')).toBe('wrong');
    expect(wrong.getAttribute('style')).toBeNull();
  });

  it('đi hết đường tốt: báo xưng hô, tới end-ok => onDone({passed:true}) và âm hoàn thành', () => {
    const onDone = vi.fn();
    render(<DialogueRunner dialogue={d} onDone={onDone} />);
    expect(screen.getByText('Bạn chào bác thế nào?')).toBeTruthy();
    pick('Cháu chào bác ạ');
    expect(screen.getByRole('status').textContent).toContain('Xưng hô đúng');
    next();
    pick('Tạm biệt bác');
    next();
    expect(onDone).toHaveBeenCalledWith({ passed: true, honorificScore: 1 });
    expect(sfx.playSfx).toHaveBeenCalledWith('hoan-thanh');
    expect(sfx.playSfx).toHaveBeenCalledTimes(1);
  });

  it('xưng hô sai: gợi ý cặp đúng, điểm xưng hô giảm nhưng vẫn đi tiếp', () => {
    const onDone = vi.fn();
    render(<DialogueRunner dialogue={d} onDone={onDone} />);
    pick('Tao chào mày');
    expect(screen.getByRole('status').textContent).toContain('cháu – bác');
    next();
    pick('Tạm biệt bác');
    next();
    expect(onDone).toHaveBeenCalledWith({ passed: true, honorificScore: 0 });
  });

  it('end-retry: không gọi onDone, có nút Làm lại về nút đầu', () => {
    const onDone = vi.fn();
    render(<DialogueRunner dialogue={d} onDone={onDone} />);
    pick('Cháu chào bác ạ');
    next();
    pick('Hừ');
    next();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Làm lại' }));
    expect(screen.getByText('Bạn chào bác thế nào?')).toBeTruthy();
  });

  it('giao diện tiếng Anh: câu người học vẫn tiếng Việt kèm bản dịch; Luyện với Cu Tít gọi onPractice với aiScenarioId', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    const onPractice = vi.fn();
    render(<DialogueRunner dialogue={d} onDone={vi.fn()} onPractice={onPractice} />);
    expect(screen.getByText('Bạn chào bác thế nào?')).toBeTruthy();
    expect(screen.getByText('How do you greet?')).toBeTruthy();
    expect(screen.getByText('Hello (polite)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Cháu chào bác ạ/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    fireEvent.click(screen.getByRole('button', { name: /Tạm biệt bác/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next →' }));
    fireEvent.click(screen.getByRole('button', { name: 'Practise with Cu Tít' }));
    expect(onPractice).toHaveBeenCalledWith('sc5');
  });

  it('giao diện tiếng Việt không hiện bản dịch tiếng Anh', () => {
    render(<DialogueRunner dialogue={d} onDone={vi.fn()} />);
    expect(screen.queryByText('Hello (polite)')).toBeNull();
  });

  it('đánh dấu đáp án ở cả nút có và không chấm xưng hô trước khi chuyển sang màn làm lại', () => {
    render(<DialogueRunner dialogue={d} onDone={vi.fn()} />);
    expect(screen.getByRole('group').className).toBe('choices');
    pick('Tao chào mày');
    const right = screen.getByRole<HTMLButtonElement>('button', { name: 'Cháu chào bác ạ' });
    const wrong = screen.getByRole<HTMLButtonElement>('button', { name: 'Tao chào mày' });
    expect(right.classList.contains('choice')).toBe(true);
    expect(within(right).getByText('A').getAttribute('aria-hidden')).toBe('true');
    expect(right.dataset.result).toBe('right');
    expect(right.getAttribute('aria-pressed')).toBe('false');
    expect(right.disabled).toBe(true);
    expect(wrong.dataset.result).toBe('wrong');
    expect(wrong.getAttribute('aria-pressed')).toBe('true');
    expect(wrong.disabled).toBe(true);
    expect(screen.getByRole('status').classList.contains('wrong')).toBe(true);

    const advance = screen.getByRole<HTMLButtonElement>('button', { name: 'Tiếp →' });
    expect(advance.className).toBe('cta urgent');
    expect(advance.style.color).toBe('rgb(255, 255, 255)');
    fireEvent.click(advance);
    pick('Hừ');
    expect(screen.getByRole('button', { name: 'Hừ' }).dataset.result).toBe('wrong');
    expect(screen.getByRole('button', { name: 'Tạm biệt bác' }).dataset.result).toBe('right');
    expect(screen.getByRole('status').textContent).toContain('Đáp án: “Tạm biệt bác”');
    expect(screen.queryByRole('button', { name: 'Làm lại' })).toBeNull();
    next();
    const retry = screen.getByRole<HTMLButtonElement>('button', { name: 'Làm lại' });
    expect(retry.className).toBe('cta urgent');
    expect(retry.style.color).toBe('rgb(255, 255, 255)');
  });

  it('đúng xưng hô nhưng rẽ sang làm lại thì vẫn báo sai và hiện đáp án theo miền', () => {
    learnerStore.getState().setPreferences({ dialect: 'south' });
    const first = d.nodes[0]!;
    const dialogue = {
      ...d,
      nodes: [{ ...first, options: [
        { ...first.options[0]!, text: 'Cháu mời bác ăn quả dứa ạ' },
        { ...first.options[0]!, text: 'Cháu chào bác', next: 'end-retry' }
      ] }, d.nodes[1]!]
    };
    render(<DialogueRunner dialogue={dialogue} onDone={vi.fn()} />);
    pick('Cháu chào bác');
    expect(screen.getByRole('button', { name: 'Cháu chào bác' }).dataset.result).toBe('wrong');
    expect(screen.getByRole('status').textContent).toContain('Đáp án: “Cháu mời bác ăn trái thơm ạ”');
  });

  it.each([
    ['north', 'quả dứa'],
    ['south', 'trái thơm']
  ] as const)('hiện và đọc đúng lời thoại miền %s, giữ điểm xưng hô', (dialect, fruit) => {
    learnerStore.getState().setPreferences({ dialect });
    const first = d.nodes[0]!;
    const dialogue = {
      ...d,
      nodes: [{ ...first, cutit: 'Đây là quả dứa', options: [
        { ...first.options[0]!, text: 'Cháu mời bác ăn quả dứa ạ' }, first.options[1]!
      ] }, d.nodes[1]!]
    };
    const onDone = vi.fn();
    render(<DialogueRunner dialogue={dialogue} onDone={onDone} />);

    const sceneText = screen.getByText(`Đây là ${fruit}`);
    pick('Nghe câu');
    expect(audio.playText.mock.lastCall?.[0]).toBe(sceneText.textContent);
    const optionText = screen.getByText(`Cháu mời bác ăn ${fruit} ạ`);
    const option = screen.getByRole('button', { name: optionText.textContent! });
    const listen = screen.getByRole<HTMLButtonElement>('button', { name: 'Nghe câu A' });
    expect(listen.parentElement).toBe(option.parentElement);
    fireEvent.click(listen);
    expect(audio.playText.mock.lastCall?.[0]).toBe(optionText.textContent);
    expect(audio.stopPlayback).toHaveBeenCalledTimes(2);
    expect(audio.stopPlayback.mock.invocationCallOrder[0]).toBeLessThan(audio.playText.mock.invocationCallOrder[0]!);
    expect(audio.stopPlayback.mock.invocationCallOrder[1]).toBeLessThan(audio.playText.mock.invocationCallOrder[1]!);
    expect(option.getAttribute('aria-pressed')).toBe('false');
    expect(screen.queryByRole('status')).toBeNull();

    fireEvent.click(option);
    expect(listen.disabled).toBe(false);
    fireEvent.click(listen);
    expect(audio.playText.mock.lastCall?.[0]).toBe(optionText.textContent);
    next();
    pick('Tạm biệt bác');
    expect(screen.getByRole('status').textContent).toContain('Đúng rồi!');
    next();
    expect(onDone).toHaveBeenCalledWith({ passed: true, honorificScore: 1 });
  });

  it('dừng âm thanh khi chọn, đi tiếp, luyện thêm, làm lại và rời màn', () => {
    const onPractice = vi.fn();
    const { unmount } = render(<DialogueRunner dialogue={d} onDone={vi.fn()} onPractice={onPractice} />);
    pick('Cháu chào bác ạ');
    expect(audio.stopPlayback).toHaveBeenCalledTimes(1);
    next();
    expect(audio.stopPlayback).toHaveBeenCalledTimes(2);
    pick('Hừ');
    expect(audio.stopPlayback).toHaveBeenCalledTimes(3);
    next();
    expect(audio.stopPlayback).toHaveBeenCalledTimes(4);
    const practice = screen.getByRole('button', { name: 'Luyện với Cu Tít' });
    expect(practice.classList.contains('quiet')).toBe(true);
    fireEvent.click(practice);
    expect(audio.stopPlayback).toHaveBeenCalledTimes(5);
    expect(onPractice).toHaveBeenCalledWith('sc5');
    pick('Làm lại');
    expect(audio.stopPlayback).toHaveBeenCalledTimes(6);
    unmount();
    expect(audio.stopPlayback).toHaveBeenCalledTimes(7);
  });
});
