import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AuthoringContentEntry } from '@vietlearning/contracts/api';
import { I18nProvider } from '../i18n';
import type { ContentApi } from './api';
import { ItemEditor } from './ItemEditor';
import { validateDoc } from './ItemFields';

afterEach(cleanup);

const NOW = '2026-12-26T00:00:00.000Z';

function makeApi() {
  const unitSummary = {
    id: 'u1',
    kind: 'unit' as const,
    rev: 1,
    status: 'approved' as const,
    origin: 'seed' as const,
    label: 'Chủ đề 1',
    editedAt: NOW,
    deprecated: false,
    hasApproved: true,
  };
  return {
    list: vi.fn(async () => ({ items: [unitSummary], total: 1 })),
    detail: vi.fn(),
    create: vi.fn(async ({ kind, doc }: { kind: AuthoringContentEntry['kind']; doc: Record<string, unknown> }) => {
      const entry: AuthoringContentEntry = {
        id: kind === 'situation' ? 'hs99' : kind === 'story' ? 'st99' : 'd99',
        kind,
        rev: 1,
        status: 'draft',
        origin: 'manual',
        hash: 'a'.repeat(64),
        doc: { ...doc, id: kind === 'situation' ? 'hs99' : kind === 'story' ? 'st99' : 'd99', reviewed: false },
        editedByShort: 'editor01',
        editedAt: NOW,
        reviewedByShort: null,
        reviewedAt: null,
        rejectReason: null,
        deprecated: false,
      };
      return { current: entry, approved: null, revisions: [entry] };
    }),
    update: vi.fn(),
    transition: vi.fn(),
    deprecate: vi.fn(),
    searchFluent: vi.fn(),
    createFluent: vi.fn(),
    uploadImage: vi.fn(),
    previewMedia: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
    audio: { list: vi.fn(async () => ({ items: [] })), upload: vi.fn(), review: vi.fn(), synthesize: vi.fn(), preview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })) },
  } satisfies ContentApi;
}

describe('validateDoc cho situation, story và dialogue', () => {
  it('kiểm tra đủ trường bắt buộc và tuổi hợp lệ cho situation', () => {
    expect(validateDoc('situation', {
      scene: 'Gặp bác hàng xóm',
      sceneEn: 'Meeting a neighbor',
      context: { speakerAge: 20, listenerAge: 55, relation: 'social', formality: 'polite' },
      a6: {
        speaker: 'cháu',
        listener: 'bác',
        pairId: 'h5',
        explanation: 'Xưng cháu gọi bác.',
        explanationEn: 'Use cháu / bác.',
      },
    }, true)).toEqual({});

    expect(validateDoc('situation', {
      scene: '  ',
      sceneEn: 'Scene',
      context: { speakerAge: 200, listenerAge: '', relation: 'social' },
      a6: { speaker: '', listener: 'bác', pairId: '  ', explanation: 'Ok', explanationEn: '' },
    }, true)).toEqual({
      scene: 'contentRequired',
      'context.speakerAge': 'fieldAgeRange',
      'context.listenerAge': 'contentRequired',
      'a6.speaker': 'contentRequired',
      'a6.pairId': 'contentRequired',
      'a6.explanationEn': 'contentRequired',
    });
  });

  it('kiểm tra dòng thoại, câu hỏi và phương án nhiễu cho story', () => {
    expect(validateDoc('story', {
      unit: 'u1',
      title: 'Buổi sáng',
      titleEn: 'Morning',
      lines: [{ speaker: 'Cu Tít', text: 'Chào bạn!', en: 'Hi friend!' }],
      questions: [{ q: 'Ai chào?', qEn: 'Who greeted?', answer: 'Cu Tít', distractors: ['Bà'] }],
    }, true)).toEqual({});

    expect(validateDoc('story', {
      unit: '',
      title: 'Truyện',
      titleEn: '',
      lines: [],
      questions: [{ q: '', qEn: 'Q', answer: ' ', distractors: [''] }],
    }, true)).toEqual({
      unit: 'contentRequired',
      titleEn: 'contentRequired',
      lines: 'fieldLinesRequired',
      'questions.0.q': 'contentRequired',
      'questions.0.answer': 'contentRequired',
      'questions.0.distractors.0': 'contentRequired',
    });
  });

  it('kiểm tra trùng mã nút, nút bắt đầu và các ô tùy chọn cho dialogue', () => {
    expect(validateDoc('dialogue', {
      unit: 'u1',
      aiScenarioId: 'cafe-1',
      title: 'Ở quán cà phê',
      titleEn: 'At the cafe',
      start: 'n1',
      nodes: [{
        id: 'n1',
        cutit: 'Bạn uống gì?',
        cutitEn: 'What would you like?',
        context: { speakerAge: 20, listenerAge: 20, relation: 'social' },
        a6: { speaker: 'mình', listener: 'bạn' },
        options: [{ text: 'Cà phê sữa', textEn: 'Iced milk coffee', next: 'end-ok', a6: { speaker: 'mình', listener: 'bạn' } }],
      }],
    }, true)).toEqual({});

    expect(validateDoc('dialogue', {
      unit: 'u1',
      aiScenarioId: 'cafe-1',
      title: 'Ở quán cà phê',
      titleEn: 'At the cafe',
      start: 'n99',
      nodes: [
        { id: 'n1', cutit: 'A', cutitEn: 'A', options: [{ text: '', textEn: 'Opt', next: '' }] },
        { id: 'n1', cutit: '', cutitEn: 'B', context: { speakerAge: -1, listenerAge: 30, relation: 'social' }, a6: { speaker: '', listener: 'bạn' }, options: [] },
      ],
    }, true)).toEqual({
      'nodes.0.id': 'fieldNodeIdDuplicate',
      'nodes.1.id': 'fieldNodeIdDuplicate',
      'nodes.1.cutit': 'contentRequired',
      'nodes.1.context.speakerAge': 'fieldAgeRange',
      'nodes.1.a6.speaker': 'contentRequired',
      'nodes.0.options.0.text': 'contentRequired',
      'nodes.0.options.0.next': 'contentRequired',
      'nodes.1.options': 'contentRequired',
      start: 'fieldStartMissing',
    });
  });
});

describe('ItemEditor với situation, story và dialogue', () => {
  it('tạo situation qua form dễ hiểu, không hiện JSON thô', async () => {
    const api = makeApi();
    render(
      <I18nProvider initial="vi">
        <ItemEditor api={api} roles={['editor']} kind="situation" onSaved={vi.fn()} />
      </I18nProvider>,
    );

    expect(screen.queryByText(/chỉ có thể xem/i)).toBeNull();
    expect((screen.getByRole('button', { name: 'Tạo bản nháp' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Bối cảnh tiếng Việt'), { target: { value: 'Chào cô giáo' } });
    fireEvent.change(screen.getByLabelText('Bối cảnh tiếng Anh'), { target: { value: 'Greeting the teacher' } });
    fireEvent.change(screen.getByLabelText('Tuổi người nói'), { target: { value: '' } });
    expect(screen.getAllByText('Bạn hãy điền ô này.').length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText('Tuổi người nói'), { target: { value: '12' } });
    fireEvent.change(screen.getByLabelText('Tuổi người nghe'), { target: { value: '35' } });
    fireEvent.change(screen.getByLabelText('Loại quan hệ'), { target: { value: 'teacher_student' } });
    fireEvent.change(screen.getByLabelText('Mức độ trang trọng'), { target: { value: 'polite' } });
    fireEvent.change(screen.getByLabelText('Người nói xưng'), { target: { value: 'em' } });
    fireEvent.change(screen.getByLabelText('Gọi người nghe'), { target: { value: 'cô' } });
    fireEvent.change(screen.getByLabelText('Mã cặp xưng hô'), { target: { value: 'h9' } });
    fireEvent.change(screen.getByLabelText('Giải thích tiếng Việt'), { target: { value: 'Học sinh xưng em gọi cô.' } });
    fireEvent.change(screen.getByLabelText('Giải thích tiếng Anh'), { target: { value: 'Students use em / cô.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      kind: 'situation',
      doc: {
        scene: 'Chào cô giáo',
        sceneEn: 'Greeting the teacher',
        context: { speakerAge: 12, listenerAge: 35, relation: 'teacher_student', formality: 'polite' },
        a6: {
          speaker: 'em',
          listener: 'cô',
          pairId: 'h9',
          explanation: 'Học sinh xưng em gọi cô.',
          explanationEn: 'Students use em / cô.',
        },
      },
    }));
  });

  it('tạo story: thêm/xóa/đổi thứ tự câu thoại, câu hỏi và phương án nhiễu', async () => {
    const api = makeApi();
    render(
      <I18nProvider initial="vi">
        <ItemEditor api={api} roles={['editor']} kind="story" onSaved={vi.fn()} />
      </I18nProvider>,
    );

    fireEvent.change(screen.getByLabelText('Tiêu đề tiếng Việt'), { target: { value: 'Chợ sáng' } });
    fireEvent.change(screen.getByLabelText('Tiêu đề tiếng Anh'), { target: { value: 'Morning market' } });
    fireEvent.change(screen.getByLabelText('Tìm chủ đề'), { target: { value: 'u1' } });
    fireEvent.click(await screen.findByRole('button', { name: /Chủ đề 1/ }));

    expect((screen.getByRole('button', { name: 'Bỏ câu 1' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('1. Người nói'), { target: { value: 'Tít' } });
    fireEvent.change(screen.getByLabelText('1. Tiếng Việt'), { target: { value: 'Mua cam nhé!' } });
    fireEvent.change(screen.getByLabelText('1. Tiếng Anh'), { target: { value: 'Let us buy oranges!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm câu thoại' }));
    fireEvent.change(screen.getByLabelText('2. Người nói'), { target: { value: 'Cô bán hàng' } });
    fireEvent.change(screen.getByLabelText('2. Tiếng Việt'), { target: { value: 'Cam ngọt lắm!' } });
    fireEvent.change(screen.getByLabelText('2. Tiếng Anh'), { target: { value: 'The oranges are sweet!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đưa câu 2 lên' }));

    fireEvent.click(screen.getByRole('button', { name: 'Thêm câu hỏi' }));
    fireEvent.change(screen.getByLabelText('1. Câu hỏi tiếng Việt'), { target: { value: 'Họ mua gì?' } });
    fireEvent.change(screen.getByLabelText('1. Câu hỏi tiếng Anh'), { target: { value: 'What did they buy?' } });
    fireEvent.change(screen.getByLabelText('1. Đáp án đúng'), { target: { value: 'Cam' } });
    fireEvent.change(screen.getByLabelText('1.1. Phương án sai'), { target: { value: 'Táo' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm phương án sai' }));
    fireEvent.change(screen.getByLabelText('1.2. Phương án sai'), { target: { value: 'Lê' } });
    fireEvent.click(screen.getByRole('button', { name: 'Đưa nhiễu 2 của câu 1 lên' }));

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      kind: 'story',
      doc: {
        unit: 'u1',
        title: 'Chợ sáng',
        titleEn: 'Morning market',
        lines: [
          { speaker: 'Cô bán hàng', text: 'Cam ngọt lắm!', en: 'The oranges are sweet!' },
          { speaker: 'Tít', text: 'Mua cam nhé!', en: 'Let us buy oranges!' },
        ],
        questions: [
          { q: 'Họ mua gì?', qEn: 'What did they buy?', answer: 'Cam', distractors: ['Lê', 'Táo'] },
        ],
      },
    }));
  });

  it('tạo dialogue bằng tiếng Anh: thêm/đổi thứ tự nút, lựa chọn, bật context/a6 tùy chọn và bắt lỗi trùng mã nút', async () => {
    const api = makeApi();
    render(
      <I18nProvider initial="en">
        <ItemEditor api={api} roles={['editor']} kind="dialogue" onSaved={vi.fn()} />
      </I18nProvider>,
    );

    fireEvent.change(screen.getByLabelText('Vietnamese title'), { target: { value: 'Gọi món' } });
    fireEvent.change(screen.getByLabelText('English title'), { target: { value: 'Ordering food' } });
    fireEvent.change(screen.getByLabelText('Find unit'), { target: { value: 'u1' } });
    fireEvent.click(await screen.findByRole('button', { name: /Chủ đề 1/ }));
    fireEvent.change(screen.getByLabelText('AI scenario ID'), { target: { value: 'sc-pho' } });

    fireEvent.change(screen.getByLabelText('1. Cu Tít line (Vietnamese)'), { target: { value: 'Bạn ăn gì?' } });
    fireEvent.change(screen.getByLabelText('1. Cu Tít line (English)'), { target: { value: 'What are you eating?' } });
    fireEvent.click(screen.getByLabelText('Include pronoun pair'));
    fireEvent.change(screen.getByLabelText('node 1 · Speaker pronoun'), { target: { value: 'mình' } });
    fireEvent.change(screen.getByLabelText('node 1 · Listener pronoun'), { target: { value: 'bạn' } });

    fireEvent.click(screen.getByRole('button', { name: 'Add dialogue node' }));
    fireEvent.change(screen.getByLabelText('2. Node ID'), { target: { value: 'n1' } });
    expect(screen.getAllByText('Duplicate node ID. Choose a unique ID.').length).toBe(2);
    expect((screen.getByRole('button', { name: 'Create draft' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('2. Node ID'), { target: { value: 'n2' } });
    fireEvent.change(screen.getByLabelText('2. Cu Tít line (Vietnamese)'), { target: { value: 'Ngon lắm!' } });
    fireEvent.change(screen.getByLabelText('2. Cu Tít line (English)'), { target: { value: 'Delicious!' } });

    fireEvent.click(screen.getAllByRole('button', { name: 'Add option' })[0]!);
    fireEvent.change(screen.getByLabelText('1.1. Option (Vietnamese)'), { target: { value: 'Phở bò' } });
    fireEvent.change(screen.getByLabelText('1.1. Option (English)'), { target: { value: 'Beef pho' } });
    fireEvent.change(screen.getByLabelText('1.1. Go to node'), { target: { value: 'n2' } });

    fireEvent.click(screen.getAllByRole('button', { name: 'Add option' })[1]!);
    fireEvent.change(screen.getByLabelText('2.1. Option (Vietnamese)'), { target: { value: 'Cảm ơn' } });
    fireEvent.change(screen.getByLabelText('2.1. Option (English)'), { target: { value: 'Thanks' } });

    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      kind: 'dialogue',
      doc: {
        unit: 'u1',
        aiScenarioId: 'sc-pho',
        title: 'Gọi món',
        titleEn: 'Ordering food',
        start: 'n1',
        nodes: [
          {
            id: 'n1',
            cutit: 'Bạn ăn gì?',
            cutitEn: 'What are you eating?',
            a6: { speaker: 'mình', listener: 'bạn' },
            options: [{ text: 'Phở bò', textEn: 'Beef pho', next: 'n2' }],
          },
          {
            id: 'n2',
            cutit: 'Ngon lắm!',
            cutitEn: 'Delicious!',
            options: [{ text: 'Cảm ơn', textEn: 'Thanks', next: 'end-ok' }],
          },
        ],
      },
    }));
  });
});

describe('SentenceFields showInBuilder', () => {
  it('mặc định bỏ chọn với câu mới và cs*, chọn với s*, có nhãn vi/en và lưu boolean', async () => {
    const api = makeApi();
    const { rerender } = render(
      <I18nProvider initial="vi">
        <ItemEditor api={api} roles={['editor']} kind="sentence" onSaved={vi.fn()} />
      </I18nProvider>,
    );
    const newBox = screen.getByRole('checkbox', { name: 'Hiện ở màn Ghép câu' }) as HTMLInputElement;
    expect(newBox.checked).toBe(false);
    expect(screen.getByText(/câu kho cũ \(s\*\)/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Chủ đề'), { target: { value: 'Chào hỏi' } });
    fireEvent.change(screen.getByLabelText('Bản dịch'), { target: { value: 'Hello.' } });
    fireEvent.change(screen.getByLabelText('1. Mảnh câu'), { target: { value: 'Chào' } });
    fireEvent.change(screen.getByLabelText('1. Nhãn từ loại'), { target: { value: 'V' } });
    fireEvent.click(newBox);
    expect(newBox.checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
    await waitFor(() => expect(api.create).toHaveBeenCalledWith({
      kind: 'sentence',
      doc: expect.objectContaining({ showInBuilder: true }),
    }));

    const legacyEntry: AuthoringContentEntry = {
      id: 's1',
      kind: 'sentence',
      rev: 1,
      status: 'draft',
      origin: 'seed',
      hash: 'b'.repeat(64),
      doc: {
        id: 's1', level: 1, topic: 'Ăn uống',
        tokens: [{ text: 'Tôi', tag: 'S' }, { text: 'ăn', tag: 'V' }],
        accepted: [[0, 1]], translation: 'I eat.', reviewed: true,
      },
      editedByShort: 'editor01',
      editedAt: NOW,
      reviewedByShort: null,
      reviewedAt: null,
      rejectReason: null,
      deprecated: false,
    };
    rerender(
      <I18nProvider initial="en">
        <ItemEditor api={api} roles={['editor']} kind="sentence"
          detail={{ current: legacyEntry, approved: null, revisions: [legacyEntry] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    const legacyBox = screen.getByRole('checkbox', { name: 'Show in Sentence Builder' }) as HTMLInputElement;
    expect(legacyBox.checked).toBe(true);
    expect(screen.getByText(/legacy sentences \(s\*\)/)).toBeTruthy();

    const courseEntry: AuthoringContentEntry = {
      ...legacyEntry,
      id: 'cs1',
      doc: { ...legacyEntry.doc as object, id: 'cs1' },
    };
    cleanup();
    render(
      <I18nProvider initial="en">
        <ItemEditor api={api} roles={['editor']} kind="sentence"
          detail={{ current: courseEntry, approved: null, revisions: [courseEntry] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    const courseBox = screen.getByRole('checkbox', { name: 'Show in Sentence Builder' }) as HTMLInputElement;
    expect(courseBox.checked).toBe(false);
  });
});
