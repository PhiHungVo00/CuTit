jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

const mockGetSpeechPreferences = jest.fn(async () => ({
  dialect: 'north' as const,
  rate: 1,
}));
jest.mock('../src/audio/playSample', () => ({
  playSample: jest.fn(async () => undefined),
  getSpeechPreferences: () => mockGetSpeechPreferences(),
}));

let mockUiLanguage: 'vi' | 'en' = 'vi';
jest.mock('../src/more/deviceSettings', () => ({
  useReduceMotion: () => true,
  readDeviceSettings: async () => ({
    persona: 'be_cu_tit',
    correctionLevel: 'gentle',
  }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  updateDeviceSettings: async (patch: { uiLanguage?: 'vi' | 'en' }) => {
    if (patch.uiLanguage) mockUiLanguage = patch.uiLanguage;
  },
  useDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
}));

// Synthetic transport fixture for UI wire tests; real Gateway is exercised separately.
jest.mock('../src/sync/syncEngine', () => ({ flush: async () => true }));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  request: async (path: string, options: { getToken?: () => Promise<string> }) => {
    if (path !== '/v1/sync') throw new Error('unexpected fixture request');
    await options.getToken?.();
    return { snapshot: {
      userId: 'u-1', profile: { level: 4, dialect: 'south' },
      preferences: { dialect: 'south', persona: 'co_giao', correctionLevel: 'strict' },
    } };
  },
}));
const mockGetUserToken = jest.fn(async () => 'token-123');
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => ({ userId: 'u-1', kind: 'guest' as const }),
    getToken: async () => 'token-123',
    getUserToken: () => mockGetUserToken(),
    blockedReason: () => null,
    onUserChange: () => () => undefined,
  },
}));

import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import {
  AgentUIBlockType,
  type AgentUIBlock,
  type UiAction,
} from '@vietlearning/contracts/api/chat';
import { sanitizeAgentBlocks } from '../../../packages/ui/src/agent-blocks/sanitize';
import { setUiLanguage } from '../src/i18n';
import { sendTurn } from '../src/chat/chatGateway';
import { ActionCard, AgentBlockView, ChatScreen } from '../src/chat/ChatScreen';
import { useConversation } from '../src/chat/useConversation';

const legacyBlocks: Array<{
  block: AgentUIBlock;
  route: string;
  body: string;
  ctaVi: string;
  ctaEn: string;
}> = [
  {
    block: {
      id: 'b-culture',
      type: 'culture_pill',
      title: 'Tết cổ truyền',
      payload: { tip: 'Lời chúc đầu năm', url: 'https://evil.example' },
    },
    route: '/van-hoa',
    body: 'Lời chúc đầu năm',
    ctaVi: 'Xem cẩm nang văn hóa',
    ctaEn: 'Open the culture guide',
  },
  {
    block: {
      id: 'b-honor',
      type: 'honorific_card',
      title: 'Xưng hô với cô',
      payload: { note: 'Xưng cháu gọi cô', href: 'javascript:alert(1)' },
    },
    route: '/xung-ho',
    body: 'Xưng cháu gọi cô',
    ctaVi: 'Mở ma trận xưng hô',
    ctaEn: 'Open the pronoun matrix',
  },
  {
    block: {
      id: 'b-pitch',
      type: 'pitch_visualizer',
      title: 'Thanh hỏi và ngã',
      payload: { note: 'Chú ý gãy giọng ở thanh ngã' },
    },
    route: '/phat-am',
    body: 'Chú ý gãy giọng ở thanh ngã',
    ctaVi: 'Luyện thanh điệu',
    ctaEn: 'Practise tones',
  },
  {
    block: {
      id: 'b-drill',
      type: 'adaptive_drill',
      title: 'Luyện tập nhanh',
      payload: { note: 'Ôn 5 câu theo chủ đề chợ' },
    },
    route: '/luyen-tap',
    body: 'Ôn 5 câu theo chủ đề chợ',
    ctaVi: 'Làm bài luyện tập',
    ctaEn: 'Do a practice set',
  },
  {
    block: {
      id: 'b-dialect',
      type: 'dialect_switch',
      title: 'Phương ngữ 3 miền',
      payload: { note: 'Dứa còn gọi là thơm ở miền Nam' },
    },
    route: '/phuong-ngu',
    body: 'Dứa còn gọi là thơm ở miền Nam',
    ctaVi: 'So sánh phương ngữ',
    ctaEn: 'Compare dialects',
  },
];

let mounted: ReactTestRenderer.ReactTestRenderer[] = [];

beforeEach(async () => {
  await setUiLanguage('vi');
  mounted = [];
  jest.clearAllMocks();
});

afterEach(() => {
  for (const tree of mounted) {
    act(() => tree.unmount());
  }
  mounted = [];
  jest.restoreAllMocks();
});

function render(node: React.ReactElement) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(node);
  });
  mounted.push(tree);
  return tree;
}

describe('AgentBlockView (5 legacy tutor card types)', () => {
  it.each(legacyBlocks)(
    'renders $block.type with body and fixed route $route',
    ({ block, route, body, ctaVi }) => {
      const onOpenRoute = jest.fn();
      const tree = render(
        <AgentBlockView block={block} onOpenRoute={onOpenRoute} />,
      );
      const texts = tree.root
        .findAllByType('Text' as never)
        .map(n => n.props.children);
      expect(texts).toContain(block.title);
      expect(texts).toContain(body);
      expect(texts).toContain(ctaVi);

      const link = tree.root.findByProps({ accessibilityRole: 'link' });
      act(() => link.props.onPress());
      expect(onOpenRoute).toHaveBeenCalledWith(route);
    },
  );

  it('uses English CTA labels when uiLanguage is en', async () => {
    await setUiLanguage('en');
    const onOpenRoute = jest.fn();
    for (const item of legacyBlocks) {
      const tree = render(
        <AgentBlockView block={item.block} onOpenRoute={onOpenRoute} />,
      );
      const texts = tree.root
        .findAllByType('Text' as never)
        .map(n => n.props.children);
      expect(texts).toContain(item.ctaEn);
    }
  });

  it('returns null for interactive block types and disables CTA when onOpenRoute is omitted', () => {
    const quick: AgentUIBlock = {
      id: 'q1',
      type: 'quick_replies',
      title: 'Gợi ý',
      payload: { replies: ['Xin chào', 'Cảm ơn'] },
    };
    const treeQuick = render(<AgentBlockView block={quick} />);
    expect(treeQuick.toJSON()).toBeNull();

    const treeNoNav = render(<AgentBlockView block={legacyBlocks[0].block} />);
    const link = treeNoNav.root.findByProps({ accessibilityRole: 'link' });
    expect(link.props.disabled).toBe(true);
  });
});

function getButtons(tree: ReactTestRenderer.ReactTestRenderer) {
  return tree.root
    .findAllByProps({ accessibilityRole: 'button' })
    .filter(node => typeof node.props.onPress === 'function');
}

describe('ActionCard (quick_replies and quiz_choice)', () => {
  it('shows quick_replies only when latest and unanswered', () => {
    const send = jest.fn();
    const block: AgentUIBlock = {
      id: 'qr-1',
      type: 'quick_replies',
      title: 'Gợi ý',
      payload: { replies: ['Dạ chào cô', 'Xin chào'] },
    };
    const hiddenOld = render(
      <ActionCard block={block} latest={false} disabled={false} send={send} />,
    );
    expect(hiddenOld.toJSON()).toBeNull();

    const hiddenAnswered = render(
      <ActionCard
        block={block}
        latest={true}
        disabled={false}
        answered={{ blockId: 'qr-1', blockType: 'quick_replies', action: 'answer' }}
        send={send}
      />,
    );
    expect(hiddenAnswered.toJSON()).toBeNull();

    const visible = render(
      <ActionCard block={block} latest={true} disabled={false} send={send} />,
    );
    const buttons = getButtons(visible);
    expect(buttons).toHaveLength(2);
    act(() => buttons[0].props.onPress());
    expect(send).toHaveBeenCalledWith('Dạ chào cô', {
      blockId: 'qr-1',
      blockType: 'quick_replies',
      action: 'answer',
    });
  });

  it('renders quiz_choice, sends answer UiAction, and displays feedback marks and reason', () => {
    const send = jest.fn();
    const block: AgentUIBlock = {
      id: 'qz-1',
      type: 'quiz_choice',
      title: 'Câu hỏi nhanh',
      payload: {
        prompt: 'Chào người lớn?',
        options: ['Dạ', 'Ừ'],
        answerIndex: 0,
        reason: 'Dạ là cách thưa lịch sự.',
      },
    };
    const tree = render(
      <ActionCard block={block} latest={true} disabled={false} send={send} />,
    );
    const buttons = getButtons(tree);
    act(() => buttons[1].props.onPress());
    expect(send).toHaveBeenCalledWith('Ừ', {
      blockId: 'qz-1',
      blockType: 'quiz_choice',
      action: 'answer',
      prompt: 'Chào người lớn?',
      options: ['Dạ', 'Ừ'],
      answerIndex: 0,
      chosenIndex: 1,
    });

    const answered: UiAction = {
      blockId: 'qz-1',
      blockType: 'quiz_choice',
      action: 'answer',
      prompt: 'Chào người lớn?',
      options: ['Dạ', 'Ừ'],
      answerIndex: 0,
      chosenIndex: 1,
    };
    const doneTree = render(
      <ActionCard
        block={block}
        latest={true}
        disabled={false}
        answered={answered}
        send={send}
      />,
    );
    const texts = doneTree.root
      .findAllByType('Text' as never)
      .map(n => n.props.children);
    expect(texts).toContain('✓');
    expect(texts).toContain('✗');
    expect(texts).toContain('Chưa đúng. Mình xem lại nhé!');
    expect(texts).toContain('Dạ là cách thưa lịch sự.');
    for (const btn of getButtons(doneTree)) {
      expect(btn.props.disabled).toBe(true);
    }
  });
});

describe('chatGateway & useConversation block parity', () => {
  class MockXHR {
    static lastBody: Record<string, unknown> | undefined;
    static nextEvents: Array<Record<string, unknown>> = [];
    status = 200;
    responseText = '';
    onprogress: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onload: (() => void) | null = null;
    open() {}
    setRequestHeader() {}
    abort() {}
    send(body: string) {
      MockXHR.lastBody = JSON.parse(body) as Record<string, unknown>;
      this.responseText = MockXHR.nextEvents
        .map(event => `data: ${JSON.stringify(event)}\n\n`)
        .join('');
      queueMicrotask(() => this.onprogress?.());
    }
  }

  const origXHR = globalThis.XMLHttpRequest;
  beforeEach(() => {
    MockXHR.lastBody = undefined;
    MockXHR.nextEvents = [];
    (globalThis as unknown as { XMLHttpRequest: typeof MockXHR }).XMLHttpRequest =
      MockXHR;
  });
  afterEach(() => {
    (globalThis as unknown as { XMLHttpRequest: typeof origXHR }).XMLHttpRequest =
      origXHR;
  });

  it('sends all AgentUIBlockType options in supportedBlocks', async () => {
    MockXHR.nextEvents = [
      {
        type: 'done',
        turnId: '00000000-0000-4000-8000-000000000001',
        reply: 'Chào bạn!',
        completedTasks: [],
        mock: false,
        newWords: [],
      },
    ];
    const events: unknown[] = [];
    await sendTurn(
      { userId: 'u-1', kind: 'guest' },
      {
        sessionId: '00000000-0000-4000-8000-000000000002',
        userText: 'Xin chào',
        history: [],
      },
      e => events.push(e),
      new AbortController().signal,
    );
    expect(MockXHR.lastBody?.supportedBlocks).toEqual(AgentUIBlockType.options);
    expect(MockXHR.lastBody).toMatchObject({
      targetDialect: 'south', learnerLevel: 4, persona: 'co_giao', correctionLevel: 'strict',
    });
    expect(MockXHR.lastBody).not.toHaveProperty('dialect');
  });

  it('useConversation sanitizes and preserves both legacy and interactive blocks', async () => {
    // sanitizeAgentBlocks trims >4 blocks and strips forbidden keys/URLs
    expect(
      sanitizeAgentBlocks([
        ...legacyBlocks.map(item => item.block),
        {
          id: 'b-extra',
          type: 'quick_replies',
          title: 'Extra',
          payload: { replies: ['Một', 'Hai'] },
        },
      ]),
    ).toHaveLength(4);

    MockXHR.nextEvents = [
      {
        type: 'blocks',
        blocks: [
          legacyBlocks[0].block,
          {
            id: 'b-bad',
            type: 'culture_pill',
            title: 'An toàn',
            payload: {
              tip: 'Nội dung sạch',
              style: 'bad',
              link: 'javascript:alert(1)',
            },
          },
          {
            id: 'b-qr',
            type: 'quick_replies',
            title: 'Gợi ý',
            payload: { replies: ['Một', 'Hai'] },
          },
          legacyBlocks[2].block,
        ],
      },
      {
        type: 'done',
        turnId: '00000000-0000-4000-8000-000000000003',
        reply: 'Mình có gợi ý cho bạn!',
        completedTasks: [],
        mock: false,
        newWords: [],
      },
    ];

    let api!: ReturnType<typeof useConversation>;
    function Harness() {
      api = useConversation();
      return null;
    }
    render(<Harness />);
    await act(async () => {
      api.send('Cho mình xem gợi ý');
      await new Promise(resolve => setTimeout(resolve, 25));
    });
    const tutor = api.conversation.messages.find(m => m.role === 'tutor');
    expect(tutor?.blocks).toHaveLength(4);
    expect(tutor?.blocks?.map(b => b.id)).toEqual([
      'b-culture',
      'b-bad',
      'b-qr',
      'b-pitch',
    ]);
    expect(tutor?.blocks?.[1].payload).toEqual({ tip: 'Nội dung sạch' });
    expect(ChatScreen).toBeDefined();
  });

  it('old-server mock terminal discards correction, blocks and reply but keeps typed retry text', async () => {
    MockXHR.nextEvents = [
      { type: 'token', text: 'Lời giả không được giữ' },
      { type: 'correction', correction: { original: 'Câu gõ', corrected: 'Sửa giả', explanation: 'Giả' } },
      { type: 'blocks', blocks: [{ id: 'fake', type: 'quick_replies', title: 'Thẻ giả', payload: { replies: ['A', 'B'] } }] },
      { type: 'done', turnId: '00000000-0000-4000-8000-000000000004', reply: 'Lời giả', completedTasks: [0], mock: true, newWords: [] },
    ];
    let api!: ReturnType<typeof useConversation>;
    function Harness() { api = useConversation(); return null; }
    render(<Harness />);
    await act(async () => {
      api.send('Câu gõ do người học');
      await new Promise(resolve => setTimeout(resolve, 25));
    });
    expect(api.conversation.messages).toHaveLength(1);
    const user = api.conversation.messages[0];
    expect(user).toMatchObject({ role: 'user', text: 'Câu gõ do người học', failure: { retry: true } });
    expect(user.correction).toBeUndefined();
    expect(user.blocks).toBeUndefined();
    expect(api.conversation.turnsSince).toBe(0);
    expect(api.rows).toEqual([]); // Retry remains on screen, never archived as a successful turn.

    MockXHR.nextEvents = [
      { type: 'correction', correction: { original: 'Câu gõ', corrected: 'Sửa thật', explanation: 'Thật' } },
      { type: 'done', turnId: '00000000-0000-4000-8000-000000000005', reply: 'Phản hồi thật', completedTasks: [], mock: false, newWords: [] },
    ];
    await act(async () => {
      api.send(user.text, { existing: user });
      await new Promise(resolve => setTimeout(resolve, 25));
    });
    expect(MockXHR.lastBody?.history).toEqual([]);
    expect(api.conversation.messages).toHaveLength(2);
    expect(api.conversation.messages[0].id).toBe(user.id);
    expect(api.conversation.messages[0].failure).toBeUndefined();
    expect(api.conversation.messages[0].correction?.corrected).toBe('Sửa thật');
    expect(api.conversation.messages[1]).toMatchObject({ role: 'tutor', text: 'Phản hồi thật', mock: false });
    expect(api.conversation.turnsSince).toBe(1);
  });

});
