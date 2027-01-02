import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AdminClient } from '@vietlearning/api-client/admin';
import type { AuthoringContentEntry } from '@vietlearning/contracts/api';
import { I18nProvider, makeT } from '../i18n';
import { targetLabel } from '../friendly';
import { contentApi, type ItemListResponse } from './api';
import { ContentListPage } from './ContentListPage';
import { ItemEditor } from './ItemEditor';
import { validateDoc } from './ItemFields';

const NOW = '2026-12-25T10:00:00.000Z';

const HASH = 'a'.repeat(64);

function makeEntry(over: Partial<AuthoringContentEntry> & Pick<AuthoringContentEntry, 'id' | 'kind' | 'doc'>): AuthoringContentEntry {
  return {
    rev: 1,
    status: 'draft',
    origin: 'manual',
    hash: HASH,
    editedByShort: 'editor01',
    editedAt: NOW,
    reviewedByShort: null,
    reviewedAt: null,
    rejectReason: null,
    deprecated: false,
    ...over,
  };
}

type CourseListResponse = Awaited<ReturnType<AdminClient['contentItems']>>;

function makeMockClient() {
  const client = {
    contentItems: vi.fn(async (): Promise<CourseListResponse> => ({ items: [], total: 0 })),
    contentDetail: vi.fn(),
    contentCreate: vi.fn(),
    contentUpdate: vi.fn(),
    contentTransition: vi.fn(),
    contentDeprecate: vi.fn(),
    contentSearchFluent: vi.fn(),
    contentCreateFluent: vi.fn(),
    contentUploadImage: vi.fn(),
    contentMediaPreview: vi.fn(async () => new Blob(['img'], { type: 'image/webp' })),
    contentAudio: vi.fn(async () => ({ items: [] })),
    contentAudioUpload: vi.fn(),
    contentAudioReview: vi.fn(),
    contentAudioSynthesize: vi.fn(),
    contentAudioPreview: vi.fn(async () => new Blob(['wav'], { type: 'audio/wav' })),
    learnerContent: {
      list: vi.fn(async (): Promise<ItemListResponse> => ({ items: [], total: 0 })),
      detail: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      transition: vi.fn(),
      deprecate: vi.fn(),
    },
  };
  return client;
}

const asClient = (client: ReturnType<typeof makeMockClient>) => client as unknown as Parameters<typeof contentApi>[0];

describe('placement and tone authoring', () => {
  it('keeps the correct option selected when an earlier option is removed', () => {
    const client = makeMockClient();
    render(<I18nProvider initial="en"><ContentListPage api={contentApi(asClient(client))} roles={['editor']} /></I18nProvider>);
    fireEvent.change(screen.getByRole('combobox', { name: 'New item' }), { target: { value: 'placement_question' } });
    const answer = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Correct option number' });
    fireEvent.change(answer, { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove 1' }));
    expect(answer.value).toBe('2');
    fireEvent.click(screen.getByRole('button', { name: 'Remove 2' }));
    expect(answer.value).toBe('');
  });

  it('validates the answer and requires at least two distinct tone forms', () => {
    const placement = { level: 2, prompt: 'Chọn từ đúng', promptEn: 'Choose the correct word', options: ['mà', 'má'] };
    expect(validateDoc('placement_question', { ...placement, answer: 1 }, true)).toEqual({});
    expect(validateDoc('placement_question', { ...placement, answer: 2 }, true)).toHaveProperty('answer');
    expect(validateDoc('tone_set', { base: 'ma', forms: { ngang: { vi: 'ma', en: 'ghost' } } }, true)).toHaveProperty('forms');
    expect(makeT('vi')('kindToneSet')).toBe('Bộ thanh điệu');
    expect(makeT('en')('fieldToneAudioHint')).toContain('device voice');
  });

  it('validates pitch_reference contour point count and semitone range, and forbids create/deprecate', () => {
    const base = {
      id: 'ngang', name: 'Thanh ngang', nameEn: 'Level tone', mark: 'không dấu', markEn: 'no mark',
      syllable: 'ma', meaning: 'con ma', meaningEn: 'ghost',
      description: 'Giữ đều', descriptionEn: 'Hold steady', reviewed: false,
    };
    expect(validateDoc('pitch_reference', { ...base, contour: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, false)).toEqual({});
    expect(validateDoc('pitch_reference', { ...base, contour: [0, 0, 0] }, false).contour).toBe('fieldPitchContourCount');
    expect(validateDoc('pitch_reference', { ...base, contour: Array(41).fill(0) }, false).contour).toBe('fieldPitchContourCount');
    expect(validateDoc('pitch_reference', { ...base, contour: [0, 0, 0, 0, 0, 25] }, false)['contour.5']).toBe('fieldPitchContourRange');
    expect(validateDoc('pitch_reference', { ...base, contour: [0, 0, 0, 0, 0, NaN] }, false)['contour.5']).toBe('fieldPitchContourNumber');
    expect(makeT('vi')('kindPitchReference')).toBe('Đường cao độ mẫu');
    expect(targetLabel(makeT('en'), 'pitch_reference')).toBe('Pitch reference');
    const client = makeMockClient();
    const { unmount } = render(<I18nProvider initial="en"><ContentListPage api={contentApi(asClient(client))} roles={['editor']} /></I18nProvider>);
    expect(within(screen.getByRole('combobox', { name: 'New item' })).queryByRole('option', { name: 'Pitch reference' })).toBeNull();
    unmount();
    const entry = makeEntry({ id: 'ngang', kind: 'pitch_reference', status: 'approved', doc: { ...base, contour: Array(10).fill(0), reviewed: true } });
    render(
      <I18nProvider initial="vi">
        <ItemEditor api={contentApi(asClient(client))} roles={['reviewer']} kind="pitch_reference"
          detail={{ current: entry, approved: entry, revisions: [entry] }} onSaved={vi.fn()} />
      </I18nProvider>
    );
    expect(screen.queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();
  });
});

describe('contentApi và nhãn cho roleplay_scenario / culture_card', () => {
  it('định tuyến đúng sang client.learnerContent cho hai loại mới và giữ route cũ cho loại khóa học', async () => {
    const client = makeMockClient();
    const api = contentApi(asClient(client));
    const scenarioDoc = {
      title: 'Mua trái cây',
      titleEn: 'Buying fruit',
      location: 'Chợ Bến Thành',
      locationEn: 'Ben Thanh Market',
      targetDialect: 'south',
      tasks: ['Hỏi giá'],
      tasksEn: ['Ask the price'],
    };
    const scenarioEntry = makeEntry({ id: 'sc-1', kind: 'roleplay_scenario', doc: { ...scenarioDoc, id: 'sc-1', reviewed: false } });
    const scenarioDetail = { current: scenarioEntry, approved: null, revisions: [scenarioEntry] };

    client.learnerContent.list.mockResolvedValueOnce({
      items: [{
        id: 'sc-1', kind: 'roleplay_scenario', rev: 1, status: 'draft', origin: 'manual',
        label: 'Mua trái cây', editedAt: NOW, deprecated: false, hasApproved: false,
      }],
      total: 1,
    });
    client.learnerContent.create.mockResolvedValueOnce(scenarioDetail);
    client.learnerContent.detail.mockResolvedValueOnce(scenarioDetail);
    client.learnerContent.update.mockResolvedValueOnce(scenarioDetail);
    client.learnerContent.transition.mockResolvedValueOnce(scenarioDetail);
    client.learnerContent.deprecate.mockResolvedValueOnce({ removed: false, entry: { ...scenarioEntry, deprecated: true } });

    await api.list({ kind: 'roleplay_scenario', status: 'draft', offset: 0, limit: 20 });
    expect(client.learnerContent.list).toHaveBeenCalledWith({ kind: 'roleplay_scenario', status: 'draft', offset: 0, limit: 20 });
    expect(client.contentItems).not.toHaveBeenCalled();

    await api.list({ kind: 'culture_card', offset: 0, limit: 20 });
    expect(client.learnerContent.list).toHaveBeenCalledWith({ kind: 'culture_card', offset: 0, limit: 20 });

    await api.list({ kind: 'honorific_pair', offset: 0, limit: 20 });
    await api.list({ kind: 'dialect_entry', offset: 0, limit: 20 });
    await api.list({ kind: 'app_page', offset: 0, limit: 20 });
    expect(client.learnerContent.list).toHaveBeenCalledWith({ kind: 'honorific_pair', offset: 0, limit: 20 });
    expect(client.learnerContent.list).toHaveBeenCalledWith({ kind: 'dialect_entry', offset: 0, limit: 20 });
    expect(client.learnerContent.list).toHaveBeenCalledWith({ kind: 'app_page', offset: 0, limit: 20 });

    await api.list({ kind: 'word', offset: 0, limit: 20 });
    await api.list({});
    expect(client.contentItems).toHaveBeenCalledTimes(1);
    expect(client.learnerContent.list).toHaveBeenCalledTimes(6);
    expect(client.learnerContent.list).toHaveBeenLastCalledWith({ kind: undefined });

    await api.create({ kind: 'roleplay_scenario', doc: scenarioDoc });
    expect(client.learnerContent.create).toHaveBeenCalledWith({ kind: 'roleplay_scenario', doc: scenarioDoc });
    expect(client.contentCreate).not.toHaveBeenCalled();

    await api.create({ kind: 'word', doc: { vi: 'táo', en: 'apple' } });
    expect(client.contentCreate).toHaveBeenCalledWith({ kind: 'word', doc: { vi: 'táo', en: 'apple' } });

    await api.detail('sc-1');
    await api.update('sc-1', scenarioDoc, 1, HASH);
    await api.transition('sc-1', 'submit', { baseHash: HASH });
    await api.deprecate('sc-1', HASH);
    expect(client.learnerContent.detail).toHaveBeenCalledWith('sc-1');
    expect(client.learnerContent.update).toHaveBeenCalledWith('sc-1', { doc: scenarioDoc, baseRev: 1, baseHash: HASH });
    expect(client.learnerContent.transition).toHaveBeenCalledWith('sc-1', 'submit', { baseHash: HASH });
    expect(client.learnerContent.deprecate).toHaveBeenCalledWith('sc-1', HASH);
  });

  it('nhãn đích trong nhật ký quản trị hỗ trợ cả vi và en', () => {
    const tVi = makeT('vi');
    const tEn = makeT('en');
    expect(targetLabel(tVi, 'roleplay_scenario')).toBe('Kịch bản nhập vai');
    expect(targetLabel(tVi, 'culture_card')).toBe('Thẻ văn hóa');
    expect(targetLabel(tVi, 'honorific_pair')).toBe('Cặp xưng hô');
    expect(targetLabel(tVi, 'dialect_entry')).toBe('Từ phương ngữ');
    expect(targetLabel(tVi, 'app_page')).toBe('Trang ứng dụng');
    expect(targetLabel(tEn, 'roleplay_scenario')).toBe('Roleplay scenario');
    expect(targetLabel(tEn, 'culture_card')).toBe('Culture card');
    expect(targetLabel(tEn, 'honorific_pair')).toBe('Honorific pair');
    expect(targetLabel(tEn, 'dialect_entry')).toBe('Dialect entry');
    expect(targetLabel(tEn, 'app_page')).toBe('App page');
  });
});

describe('validateDoc', () => {
  it('kiểm tra đủ lỗi từng ô cho roleplay_scenario', () => {
    expect(validateDoc('roleplay_scenario', {
      title: 'Gọi món',
      titleEn: 'Ordering food',
      location: 'Quán ăn',
      locationEn: 'Eatery',
      targetDialect: 'north',
      tasks: ['Chào nhân viên'],
      tasksEn: ['Greet the staff'],
      unit: 'u1',
    }, true)).toEqual({});

    expect(validateDoc('roleplay_scenario', {
      title: '   ',
      titleEn: 'a'.repeat(161),
      location: 'Quán',
      locationEn: '',
      targetDialect: 'all',
      tasks: ['a'.repeat(301), 'Hỏi giá'],
      tasksEn: ['  '],
      unit: 'bad id!',
    }, true)).toEqual({
      title: 'contentRequired',
      titleEn: 'fieldLabelTooLong',
      locationEn: 'contentRequired',
      tasksEn: 'fieldTasksMismatch',
      'tasks.0': 'fieldTaskTooLong',
      'tasksEn.0': 'contentRequired',
      'tasksEn.1': 'contentRequired',
      unit: 'contentBadField',
    });

    expect(validateDoc('roleplay_scenario', {
      title: 'T', titleEn: 'T', location: 'L', locationEn: 'L', targetDialect: 'all',
      tasks: [], tasksEn: [],
    }, true).tasks).toBe('fieldTasksCount');
  });

  it('kiểm tra đủ lỗi từng ô cho culture_card', () => {
    expect(validateDoc('culture_card', {
      title: 'Lễ Tết',
      titleEn: 'Tet holiday',
      category: 'Phong tục',
      categoryEn: 'Customs',
      content: 'Tết là dịp sum họp.',
      contentEn: 'Tet is a time for family reunions.',
    }, true)).toEqual({});

    expect(validateDoc('culture_card', {
      title: '',
      titleEn: 'a'.repeat(161),
      category: '   ',
      categoryEn: 'Customs',
      content: 'a'.repeat(3001),
      contentEn: '',
    }, true)).toEqual({
      title: 'contentRequired',
      titleEn: 'fieldLabelTooLong',
      category: 'contentRequired',
      content: 'fieldContentTooLong',
      contentEn: 'contentRequired',
    });
  });
});

describe('ContentListPage với kịch bản nhập vai và thẻ văn hóa', () => {
  it('lọc theo loại, thêm/xóa/đổi thứ tự cặp nhiệm vụ vi-en cùng nhau và tạo kịch bản mới không gửi id/reviewed', async () => {
    const client = makeMockClient();
    const scenarioSummary = {
      id: 'sc-1', kind: 'roleplay_scenario' as const, rev: 1, status: 'draft' as const, origin: 'manual' as const,
      label: 'Mua cà phê', editedAt: NOW, deprecated: false, hasApproved: false,
    };
    const createdDoc = {
      id: 'sc-2',
      title: 'Mua trái cây',
      titleEn: 'Buying fruit',
      location: 'Chợ Bến Thành',
      locationEn: 'Ben Thanh Market',
      targetDialect: 'south',
      tasks: ['Trả tiền', 'Hỏi giá'],
      tasksEn: ['Pay', 'Ask the price'],
      unit: 'u1',
      reviewed: false,
    };
    const createdEntry = makeEntry({ id: 'sc-2', kind: 'roleplay_scenario', doc: createdDoc });
    const createdDetail = { current: createdEntry, approved: null, revisions: [createdEntry] };

    client.learnerContent.list.mockResolvedValue({ items: [scenarioSummary], total: 1 });
    client.contentItems.mockResolvedValue({
      items: [{
        id: 'u1', kind: 'unit', rev: 1, status: 'approved', origin: 'seed',
        label: 'Chủ đề 1', editedAt: NOW, deprecated: false, hasApproved: true,
      }],
      total: 1,
    });
    client.learnerContent.create.mockResolvedValue(createdDetail);
    client.learnerContent.detail.mockResolvedValue(createdDetail);

    render(<I18nProvider initial="vi"><ContentListPage api={contentApi(asClient(client))} roles={['editor']} /></I18nProvider>);

    fireEvent.change(screen.getByRole('combobox', { name: 'Loại nội dung' }), { target: { value: 'roleplay_scenario' } });
    expect(await screen.findByRole('button', { name: /Mua cà phê.*sc-1/ })).toBeTruthy();
    expect(client.learnerContent.list).toHaveBeenCalledWith({
      kind: 'roleplay_scenario', status: undefined, origin: undefined, q: '', offset: 0, limit: 20,
    });

    fireEvent.change(screen.getByRole('combobox', { name: 'Soạn mục mới' }), { target: { value: 'roleplay_scenario' } });
    expect((screen.getByRole('button', { name: 'Tạo bản nháp' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Bỏ nhiệm vụ 1' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Tiêu đề tiếng Việt'), { target: { value: 'Mua trái cây' } });
    fireEvent.change(screen.getByLabelText('Tiêu đề tiếng Anh'), { target: { value: 'Buying fruit' } });
    fireEvent.change(screen.getByLabelText('Địa điểm tiếng Việt'), { target: { value: 'Chợ Bến Thành' } });
    fireEvent.change(screen.getByLabelText('Địa điểm tiếng Anh'), { target: { value: 'Ben Thanh Market' } });
    fireEvent.change(screen.getByLabelText('Giọng mục tiêu'), { target: { value: 'south' } });

    fireEvent.change(screen.getByLabelText('1. Nhiệm vụ tiếng Việt'), { target: { value: 'Hỏi giá' } });
    fireEvent.change(screen.getByLabelText('1. Nhiệm vụ tiếng Anh'), { target: { value: 'Ask the price' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhiệm vụ' }));
    fireEvent.change(screen.getByLabelText('2. Nhiệm vụ tiếng Việt'), { target: { value: 'Trả tiền' } });
    fireEvent.change(screen.getByLabelText('2. Nhiệm vụ tiếng Anh'), { target: { value: 'Pay' } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm nhiệm vụ' }));
    fireEvent.change(screen.getByLabelText('3. Nhiệm vụ tiếng Việt'), { target: { value: 'Tạm biệt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Bỏ nhiệm vụ 3' }));

    fireEvent.click(screen.getByRole('button', { name: 'Đưa nhiệm vụ 2 lên' }));
    expect((screen.getByLabelText('1. Nhiệm vụ tiếng Việt') as HTMLInputElement).value).toBe('Trả tiền');
    expect((screen.getByLabelText('1. Nhiệm vụ tiếng Anh') as HTMLInputElement).value).toBe('Pay');
    expect((screen.getByLabelText('2. Nhiệm vụ tiếng Việt') as HTMLInputElement).value).toBe('Hỏi giá');
    expect((screen.getByLabelText('2. Nhiệm vụ tiếng Anh') as HTMLInputElement).value).toBe('Ask the price');

    fireEvent.change(screen.getByLabelText('Tìm chủ đề liên kết'), { target: { value: 'u1' } });
    fireEvent.click(await screen.findByRole('button', { name: /Chủ đề 1/ }));

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
    await waitFor(() => expect(client.learnerContent.create).toHaveBeenCalledWith({
      kind: 'roleplay_scenario',
      doc: {
        title: 'Mua trái cây',
        titleEn: 'Buying fruit',
        location: 'Chợ Bến Thành',
        locationEn: 'Ben Thanh Market',
        targetDialect: 'south',
        tasks: ['Trả tiền', 'Hỏi giá'],
        tasksEn: ['Pay', 'Ask the price'],
        unit: 'u1',
      },
    }));
    expect(await screen.findByText('sc-2 · Bản 1')).toBeTruthy();
  });

  it('báo lỗi khi kịch bản đang sửa lệch số nhiệm vụ và mở khóa lưu sau khi sửa đủ cặp', () => {
    const client = makeMockClient();
    const broken = makeEntry({
      id: 'sc-9',
      kind: 'roleplay_scenario',
      doc: {
        id: 'sc-9', title: 'Hỏi đường', titleEn: 'Asking directions',
        location: 'Phố cổ', locationEn: 'Old Quarter', targetDialect: 'north',
        tasks: ['Hỏi rẽ trái', 'Cảm ơn'], tasksEn: ['Ask where to turn left'],
        reviewed: false,
      },
    });
    render(
      <I18nProvider initial="vi">
        <ItemEditor api={contentApi(asClient(client))} roles={['editor']} kind="roleplay_scenario"
          detail={{ current: broken, approved: null, revisions: [broken] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.getByText('Số nhiệm vụ tiếng Việt và tiếng Anh phải bằng nhau.')).toBeTruthy();
    expect(screen.getByText('Bạn hãy điền ô này.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('2. Nhiệm vụ tiếng Anh'), { target: { value: 'Say thank you' } });
    expect(screen.queryByText('Số nhiệm vụ tiếng Việt và tiếng Anh phải bằng nhau.')).toBeNull();
    expect((screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('khóa nút Thêm nhiệm vụ khi đạt tối đa 10 cặp', () => {
    const client = makeMockClient();
    const full = makeEntry({
      id: 'sc-10',
      kind: 'roleplay_scenario',
      doc: {
        id: 'sc-10', title: 'Đầy đủ', titleEn: 'Full',
        location: 'Hà Nội', locationEn: 'Hanoi', targetDialect: 'all',
        tasks: Array.from({ length: 10 }, (_, i) => `Việc ${i + 1}`),
        tasksEn: Array.from({ length: 10 }, (_, i) => `Task ${i + 1}`),
        reviewed: false,
      },
    });
    render(
      <I18nProvider initial="en">
        <ItemEditor api={contentApi(asClient(client))} roles={['editor']} kind="roleplay_scenario"
          detail={{ current: full, approved: null, revisions: [full] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    expect((screen.getByRole('button', { name: 'Add task' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('tạo và hiển thị thẻ văn hóa bằng tiếng Anh, báo lỗi khi quá 3000 ký tự', async () => {
    const client = makeMockClient();
    const cardDoc = {
      id: 'cc-1',
      title: 'Uống trà',
      titleEn: 'Drinking tea',
      category: 'Ẩm thực',
      categoryEn: 'Food',
      content: 'Mời trà là phép lịch sự.',
      contentEn: 'Offering tea is a polite gesture.',
      reviewed: false,
    };
    const cardEntry = makeEntry({ id: 'cc-1', kind: 'culture_card', doc: cardDoc });
    const cardDetail = { current: cardEntry, approved: null, revisions: [cardEntry] };
    client.learnerContent.create.mockResolvedValue(cardDetail);
    client.learnerContent.detail.mockResolvedValue(cardDetail);

    render(<I18nProvider initial="en"><ContentListPage api={contentApi(asClient(client))} roles={['editor']} /></I18nProvider>);
    fireEvent.change(screen.getByRole('combobox', { name: 'New item' }), { target: { value: 'culture_card' } });
    fireEvent.change(screen.getByLabelText('Vietnamese title'), { target: { value: 'Uống trà' } });
    fireEvent.change(screen.getByLabelText('English title'), { target: { value: 'Drinking tea' } });
    fireEvent.change(screen.getByLabelText('Vietnamese category'), { target: { value: 'Ẩm thực' } });
    fireEvent.change(screen.getByLabelText('English category'), { target: { value: 'Food' } });
    fireEvent.change(screen.getByLabelText('Vietnamese content'), { target: { value: 'a'.repeat(3001) } });
    fireEvent.change(screen.getByLabelText('English content'), { target: { value: 'Offering tea is a polite gesture.' } });
    expect(screen.getByText('Use at most 3,000 characters.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Create draft' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Vietnamese content'), { target: { value: 'Mời trà là phép lịch sự.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(client.learnerContent.create).toHaveBeenCalledWith({
      kind: 'culture_card',
      doc: {
        title: 'Uống trà',
        titleEn: 'Drinking tea',
        category: 'Ẩm thực',
        categoryEn: 'Food',
        content: 'Mời trà là phép lịch sự.',
        contentEn: 'Offering tea is a polite gesture.',
      },
    }));
    expect(await screen.findByText('cc-1 · Revision 1')).toBeTruthy();
  });

  it('luồng gửi duyệt, duyệt, trả về có lý do và ngừng dùng thẻ văn hóa', async () => {
    const client = makeMockClient();
    const baseDoc = {
      id: 'cc-2', title: 'Chúc Tết', titleEn: 'New Year wishes',
      category: 'Lễ hội', categoryEn: 'Festivals',
      content: 'Chúc mừng năm mới.', contentEn: 'Happy New Year.', reviewed: false,
    };
    const draft = makeEntry({ id: 'cc-2', kind: 'culture_card', status: 'draft', doc: baseDoc });
    const inReview = makeEntry({ id: 'cc-2', kind: 'culture_card', status: 'in_review', doc: baseDoc });
    const rejected = makeEntry({ id: 'cc-2', kind: 'culture_card', status: 'rejected', rejectReason: 'Bổ sung ví dụ', doc: baseDoc });
    const approved = makeEntry({ id: 'cc-2', kind: 'culture_card', status: 'approved', doc: { ...baseDoc, reviewed: true } });

    client.learnerContent.transition
      .mockResolvedValueOnce({ current: inReview, approved: null, revisions: [inReview] })
      .mockResolvedValueOnce({ current: rejected, approved: null, revisions: [rejected] })
      .mockResolvedValueOnce({ current: approved, approved, revisions: [approved] });
    client.learnerContent.deprecate.mockResolvedValueOnce({ removed: false, entry: { ...approved, deprecated: true } });

    const api = contentApi(asClient(client));
    const { unmount } = render(
      <I18nProvider initial="vi">
        <ItemEditor api={api} roles={['editor']} kind="culture_card"
          detail={{ current: draft, approved: null, revisions: [draft] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Gửi duyệt' }));
    await waitFor(() => expect(client.learnerContent.transition).toHaveBeenCalledWith('cc-2', 'submit', { baseHash: HASH }));
    expect(await screen.findByText('Chờ duyệt')).toBeTruthy();
    unmount();

    const second = render(
      <I18nProvider initial="vi">
        <ItemEditor api={api} roles={['reviewer']} kind="culture_card"
          detail={{ current: inReview, approved: null, revisions: [inReview] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Trả về' }));
    fireEvent.change(screen.getByLabelText('Lý do trả về'), { target: { value: 'Bổ sung ví dụ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận trả về' }));
    await waitFor(() => expect(client.learnerContent.transition).toHaveBeenCalledWith('cc-2', 'reject', { baseHash: HASH, reason: 'Bổ sung ví dụ' }));
    expect(await screen.findByText(/Bổ sung ví dụ/)).toBeTruthy();
    second.unmount();

    render(
      <I18nProvider initial="vi">
        <ItemEditor api={api} roles={['reviewer']} kind="culture_card"
          detail={{ current: inReview, approved: null, revisions: [inReview] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
    await waitFor(() => expect(client.learnerContent.transition).toHaveBeenCalledWith('cc-2', 'approve', { baseHash: HASH }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ngừng dùng' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận ngừng dùng' }));
    await waitFor(() => expect(client.learnerContent.deprecate).toHaveBeenCalledWith('cc-2', HASH));
    expect(await screen.findByText('Đã đánh dấu ngừng dùng. Mục sẽ được bỏ khỏi bản phát hành tiếp theo.')).toBeTruthy();
  });
});

describe('validateDoc cho honorific_pair, dialect_entry và app_page', () => {
  it('kiểm tra đủ trường bắt buộc, tùy chọn, tuổi và politeParticle rỗng cho honorific_pair', () => {
    expect(validateDoc('honorific_pair', {
      relation: 'kin',
      category: 'kin',
      relationName: 'Gia đình - Cha mẹ',
      speakerAge: 18,
      listenerAge: 48,
      speaker: 'con',
      listener: 'bố/mẹ',
      politeParticle: '',
      ageRelationText: 'Bề trên sinh thành',
      contextLevelText: 'Thân mật gia đình',
      example: 'Con chào bố mẹ ạ!',
      explanation: 'Dùng trong gia đình.',
      wisdom: 'Uống nước nhớ nguồn.',
    }, true)).toEqual({});

    expect(validateDoc('honorific_pair', {
      relation: 'kin',
      category: '',
      relationName: '   ',
      speakerAge: -1,
      listenerAge: 151,
      speaker: 'con',
      listener: 'bố',
      politeParticle: 'a'.repeat(161),
      ageRelationText: 'Bề trên',
      contextLevelText: 'Gia đình',
      example: 'a'.repeat(3001),
      explanation: '',
      wisdom: 'Lời khuyên',
    }, true)).toEqual({
      category: 'contentRequired',
      relationName: 'contentRequired',
      speakerAge: 'fieldAgeRange',
      listenerAge: 'fieldAgeRange',
      politeParticle: 'fieldLabelTooLong',
      example: 'fieldContentTooLong',
      explanation: 'contentRequired',
    });

    expect(validateDoc('honorific_pair', {
      relation: 'kin',
      category: 'kin',
      relationName: 'Hàng xóm',
      speakerAge: 20.5,
      listenerAge: 50,
      speaker: 'cháu',
      listener: 'bác',
      politeParticle: 'ạ',
      ageRelationText: 'Lớn hơn',
      contextLevelText: 'Lịch sự',
      example: 'Cháu chào bác ạ.',
      explanation: 'Giải thích.',
      wisdom: 'Mẹo.',
    }, true).speakerAge).toBe('fieldAgeRange');
  });

  it('kiểm tra đủ trường bắt buộc và giới hạn độ dài cho dialect_entry', () => {
    expect(validateDoc('dialect_entry', {
      north: 'ngô',
      central: 'bắp',
      south: 'bắp',
      meaning: 'Corn',
    }, true)).toEqual({});

    expect(validateDoc('dialect_entry', {
      north: '',
      central: 'a'.repeat(161),
      south: '   ',
      meaning: 'Corn',
    }, true)).toEqual({
      north: 'contentRequired',
      central: 'fieldLabelTooLong',
      south: 'contentRequired',
    });
  });

  it('kiểm tra bản đồ vi/en, khóa rỗng và giới hạn 4.000 ký tự cho app_page', () => {
    expect(validateDoc('app_page', {
      id: 'page-terms',
      vi: { termsTitle: 'Điều khoản sử dụng' },
      en: { termsTitle: 'Terms of use' },
      reviewed: false,
    }, false)).toEqual({});

    expect(validateDoc('app_page', {
      id: 'page-terms',
      vi: {},
      en: { termsTitle: '   ', updated: 'a'.repeat(4001) },
      reviewed: false,
    }, false)).toEqual({
      vi: 'fieldAppPageEmpty',
      'en.termsTitle': 'contentRequired',
      'en.updated': 'fieldPageTextTooLong',
    });
  });
});

describe('ContentListPage và ItemEditor cho honorific_pair, dialect_entry và app_page', () => {
  it('tạo cặp xưng hô mới không gửi id/reviewed, giữ politeParticle rỗng và bỏ gender khi chọn lại Không nêu', async () => {
    const client = makeMockClient();
    const createdDoc = {
      id: 'hp-1',
      relation: 'social',
      category: 'social',
      relationName: 'Hàng xóm mới',
      relationNameEn: 'New neighbor',
      speakerAge: 22,
      listenerAge: 50,
      speaker: 'cháu',
      listener: 'bác',
      politeParticle: '',
      ageRelationText: 'Lớn hơn',
      contextLevelText: 'Lịch sự',
      example: 'Cháu chào bác ạ!',
      explanation: 'Dùng với người lớn tuổi hơn.',
      wisdom: 'Lời chào cao hơn mâm cỗ.',
      reviewed: false,
    };
    const createdEntry = makeEntry({ id: 'hp-1', kind: 'honorific_pair', doc: createdDoc });
    const createdDetail = { current: createdEntry, approved: null, revisions: [createdEntry] };
    client.learnerContent.create.mockResolvedValue(createdDetail);
    client.learnerContent.detail.mockResolvedValue(createdDetail);

    render(<I18nProvider initial="vi"><ContentListPage api={contentApi(asClient(client))} roles={['editor']} /></I18nProvider>);
    fireEvent.change(screen.getByRole('combobox', { name: 'Soạn mục mới' }), { target: { value: 'honorific_pair' } });

    fireEvent.change(screen.getByLabelText('Loại quan hệ'), { target: { value: 'social' } });
    fireEvent.change(screen.getByLabelText('Nhóm xưng hô'), { target: { value: 'social' } });
    fireEvent.change(screen.getByLabelText('Tên quan hệ tiếng Việt'), { target: { value: 'Hàng xóm mới' } });
    fireEvent.change(screen.getByLabelText('Tên quan hệ tiếng Anh'), { target: { value: 'New neighbor' } });
    fireEvent.change(screen.getByLabelText('Người nói xưng'), { target: { value: 'cháu' } });
    fireEvent.change(screen.getByLabelText('Gọi người nghe'), { target: { value: 'bác' } });
    fireEvent.change(screen.getByLabelText('Tuổi người nói'), { target: { value: '200' } });
    expect(screen.getByText('Nhập số nguyên từ 0 đến 150.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Tạo bản nháp' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Tuổi người nói'), { target: { value: '22' } });
    fireEvent.change(screen.getByLabelText('Tuổi người nghe'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Giới tính người nghe'), { target: { value: 'female' } });
    fireEvent.change(screen.getByLabelText('Giới tính người nghe'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Tiểu từ lễ phép'), { target: { value: 'ạ' } });
    fireEvent.change(screen.getByLabelText('Tiểu từ lễ phép'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Mô tả chênh lệch tuổi'), { target: { value: 'Lớn hơn' } });
    fireEvent.change(screen.getByLabelText('Mức độ trang trọng / bối cảnh'), { target: { value: 'Lịch sự' } });
    fireEvent.change(screen.getByLabelText('Câu ví dụ'), { target: { value: 'Cháu chào bác ạ!' } });
    fireEvent.change(screen.getByLabelText('Giải thích tiếng Việt'), { target: { value: 'Dùng với người lớn tuổi hơn.' } });
    fireEvent.change(screen.getByLabelText('Lời khuyên / ca dao tiếng Việt'), { target: { value: 'Lời chào cao hơn mâm cỗ.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp' }));
    await waitFor(() => expect(client.learnerContent.create).toHaveBeenCalledWith({
      kind: 'honorific_pair',
      doc: {
        relation: 'social',
        category: 'social',
        relationName: 'Hàng xóm mới',
        relationNameEn: 'New neighbor',
        speakerAge: 22,
        listenerAge: 50,
        speaker: 'cháu',
        listener: 'bác',
        politeParticle: '',
        ageRelationText: 'Lớn hơn',
        contextLevelText: 'Lịch sự',
        example: 'Cháu chào bác ạ!',
        explanation: 'Dùng với người lớn tuổi hơn.',
        wisdom: 'Lời chào cao hơn mâm cỗ.',
      },
    }));
    expect(await screen.findByText('hp-1 · Bản 1')).toBeTruthy();
  });

  it('tạo từ phương ngữ mới với đủ 4 trường và không gửi id/reviewed', async () => {
    const client = makeMockClient();
    const createdEntry = makeEntry({
      id: 'de-1',
      kind: 'dialect_entry',
      doc: { id: 'de-1', north: 'ngô', central: 'bắp', south: 'bắp', meaning: 'Bắp ngô (Corn)', reviewed: false },
    });
    const createdDetail = { current: createdEntry, approved: null, revisions: [createdEntry] };
    client.learnerContent.create.mockResolvedValue(createdDetail);
    client.learnerContent.detail.mockResolvedValue(createdDetail);

    render(<I18nProvider initial="en"><ContentListPage api={contentApi(asClient(client))} roles={['editor']} /></I18nProvider>);
    fireEvent.change(screen.getByRole('combobox', { name: 'New item' }), { target: { value: 'dialect_entry' } });
    fireEvent.change(screen.getByLabelText('Northern'), { target: { value: 'ngô' } });
    fireEvent.change(screen.getByLabelText('Central'), { target: { value: 'bắp' } });
    fireEvent.change(screen.getByLabelText('Southern'), { target: { value: 'bắp' } });
    fireEvent.change(screen.getByLabelText('Meaning'), { target: { value: 'Bắp ngô (Corn)' } });

    fireEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(client.learnerContent.create).toHaveBeenCalledWith({
      kind: 'dialect_entry',
      doc: { north: 'ngô', central: 'bắp', south: 'bắp', meaning: 'Bắp ngô (Corn)' },
    }));
    expect(await screen.findByText('de-1 · Revision 1')).toBeTruthy();
  });

  it('app_page không có trong danh sách tạo mới, hiển thị từng cặp ô vi/en với nhãn chữ hiện tại và hỗ trợ sửa một phần', async () => {
    const client = makeMockClient();
    const termsEntry = makeEntry({
      id: 'page-terms',
      kind: 'app_page',
      status: 'approved',
      doc: {
        id: 'page-terms',
        vi: { termsTitle: 'Điều khoản mới' },
        en: { termsTitle: 'Updated terms' },
        reviewed: true,
      },
    });
    const updatedEntry = makeEntry({
      id: 'page-terms',
      kind: 'app_page',
      rev: 2,
      status: 'draft',
      doc: {
        id: 'page-terms',
        vi: { termsTitle: 'Điều khoản mới', termsEyebrow: 'QUY ĐỊNH MỚI' },
        en: { termsTitle: 'Updated terms' },
        reviewed: false,
      },
    });
    client.learnerContent.list.mockResolvedValue({
      items: [{
        id: 'page-terms', kind: 'app_page', rev: 1, status: 'approved', origin: 'seed',
        label: 'Điều khoản sử dụng', editedAt: NOW, deprecated: false, hasApproved: true,
      }],
      total: 1,
    });
    client.learnerContent.detail.mockResolvedValue({ current: termsEntry, approved: termsEntry, revisions: [termsEntry] });
    client.learnerContent.update.mockResolvedValue({ current: updatedEntry, approved: termsEntry, revisions: [updatedEntry, termsEntry] });

    render(<I18nProvider initial="vi"><ContentListPage api={contentApi(asClient(client))} roles={['owner']} /></I18nProvider>);

    const filterSelect = screen.getByRole('combobox', { name: 'Loại nội dung' });
    expect(within(filterSelect).getByRole('option', { name: 'Trang ứng dụng' })).toBeTruthy();

    const createSelect = screen.getByRole('combobox', { name: 'Soạn mục mới' });
    expect(within(createSelect).queryByRole('option', { name: 'Trang ứng dụng' })).toBeNull();
    expect(within(createSelect).getByRole('option', { name: 'Cặp xưng hô' })).toBeTruthy();
    expect(within(createSelect).getByRole('option', { name: 'Từ phương ngữ' })).toBeTruthy();

    fireEvent.change(filterSelect, { target: { value: 'app_page' } });
    fireEvent.click(await screen.findByRole('button', { name: /Điều khoản sử dụng.*page-terms/ }));

    expect(await screen.findByRole('heading', { name: 'Điều khoản sử dụng' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ngừng dùng' })).toBeNull();

    // Hai ô trùng giá trị gốc (contact1) vẫn có nhãn riêng biệt cho vi và en
    expect(screen.getByLabelText('Tiếng Việt: Võ Phi Hùng, phvformail@gmail.com')).toBeTruthy();
    expect(screen.getByLabelText('Tiếng Anh: Võ Phi Hùng, phvformail@gmail.com')).toBeTruthy();

    const titleVi = screen.getByLabelText('Tiếng Việt: Điều khoản sử dụng') as HTMLInputElement;
    expect(titleVi.value).toBe('Điều khoản mới');

    // Xóa khóa duy nhất trong vi -> chặn lưu vì mỗi ngôn ngữ cần ít nhất 1 ô có chữ
    fireEvent.change(titleVi, { target: { value: '' } });
    expect(screen.getByText('Tiếng Việt: Cần ít nhất 1 ô có chữ.')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Lưu' }) as HTMLButtonElement).disabled).toBe(true);

    // Khôi phục và thêm ghi đè một phần cho khóa khác
    fireEvent.change(titleVi, { target: { value: 'Điều khoản mới' } });
    fireEvent.change(screen.getByLabelText('Tiếng Việt: QUY ĐỊNH CHUNG'), { target: { value: 'QUY ĐỊNH MỚI' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));

    await waitFor(() => expect(client.learnerContent.update).toHaveBeenCalledWith('page-terms', {
      doc: {
        id: 'page-terms',
        vi: { termsTitle: 'Điều khoản mới', termsEyebrow: 'QUY ĐỊNH MỚI' },
        en: { termsTitle: 'Updated terms' },
        reviewed: true,
      },
      baseRev: 1,
      baseHash: HASH,
    }));
    expect(await screen.findByText('page-terms · Bản 2')).toBeTruthy();
  });

  it('người duyệt không phải owner không sửa được app_page nhưng duyệt được (luật hai người)', () => {
    const client = makeMockClient();
    const draft = makeEntry({
      id: 'page-privacy', kind: 'app_page', status: 'in_review',
      doc: { id: 'page-privacy', vi: { title: 'Chính sách' }, en: { title: 'Policy' }, reviewed: false },
    });
    render(
      <I18nProvider initial="vi">
        <ItemEditor api={contentApi(asClient(client))} roles={['reviewer']} kind="app_page"
          detail={{ current: draft, approved: null, revisions: [draft] }} onSaved={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Lưu' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Gửi duyệt' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Duyệt' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Trả về' })).toBeTruthy();
  });

  it('không cho phép tạo mới app_page trực tiếp qua ItemEditor', () => {
    const client = makeMockClient();
    render(
      <I18nProvider initial="en">
        <ItemEditor api={contentApi(asClient(client))} roles={['editor']} kind="app_page" onSaved={vi.fn()} />
      </I18nProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Create draft' })).toBeNull();
  });
});
