/// <reference types="node" />
import { createHash } from 'node:crypto';
import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { GatewayRequestError, request } from '@vietlearning/api-client';
import { CULTURE_CARDS } from '../../../packages/content/src/culture/culture';
import { assembleRelease } from '../src/content/release';
import { applyContent, bundledVersion } from '../src/content/source';
import { CultureSubScreen } from '../src/more/CultureSubScreen';

const mockScrollTo = jest.fn();

jest.mock('react-native', () => {
  const react = require('react') as typeof React;
  return {
    Image: 'Image',
    Pressable: 'Pressable',
    ScrollView: react.forwardRef((props, ref) => {
      react.useImperativeHandle(ref, () => ({ scrollTo: mockScrollTo }));
      return react.createElement('ScrollView', props);
    }),
    StyleSheet: { create: (styles: object) => styles },
    Text: 'Text',
    TextInput: 'TextInput',
    View: 'View',
  };
});
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  request: jest.fn(),
}));
jest.mock('../src/more/deviceSettings', () => ({
  useReduceMotion: () => true,
  useDeviceSettings: () => ({ uiLanguage: 'vi' }),
  getDeviceSettings: () => ({ uiLanguage: 'vi' }),
}));
jest.mock('../src/more/MoreParts', () => ({
  MoreBackButton: 'MoreBackButton',
  MoreZoneHeader: 'MoreZoneHeader',
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/audio/playSample', () => ({ playSample: jest.fn() }));

const published = {
  ...CULTURE_CARDS[0],
  title: 'Thẻ thử Cồng Chiêng',
  category: 'Nhóm văn hóa đã phát hành',
  content: 'Cồng Chiêng là nội dung từ gói thử đã duyệt.',
  reviewed: true,
};
const question = 'Cồng Chiêng';
let screen: ReactTestRenderer;

function publish() {
  const body = JSON.stringify({ cultureCards: [published] });
  const hash = createHash('sha256').update(body).digest('hex');
  applyContent(assembleRelease({
    version: bundledVersion + 1,
    publishedAt: '2026-12-28T00:00:00.000Z',
    shared: { hash },
    units: {},
  }, new Map([[hash, body]])));
}

function texts() {
  return screen.root.findAllByType(Text).map(node => node.props.children);
}

async function ask() {
  await act(async () => {
    screen.root.findByProps({ testID: 'culture-question' }).props.onChangeText(question);
  });
  await act(async () => {
    screen.root.findByProps({ testID: 'culture-ask-btn' }).props.onPress();
  });
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.mocked(request).mockReset();
  mockScrollTo.mockReset();
  await act(async () => {
    screen = create(<CultureSubScreen onBack={() => {}} open={() => {}} />);
  });
});

afterEach(async () => {
  await act(async () => screen.unmount());
  applyContent(null);
  jest.useRealTimers();
});

it('cập nhật thẻ và nhóm khi nhận gói mới trong lúc Cẩm nang đang mở', async () => {
  await act(async () => publish());
  expect(texts()).toContain(published.title);
  expect(texts()).toContain(published.category);
  expect(texts()).not.toContain(CULTURE_CARDS[0].title);
});

it('hỏi qua Gateway và nhấp nguồn để cuộn đúng tới thẻ đã phát hành', async () => {
  await act(async () => publish());
  jest.mocked(request).mockResolvedValue({
    answer: published.content,
    sources: [published.id],
    mock: false,
  });
  await ask();
  expect(request).toHaveBeenCalledWith('/v1/culture/ask', expect.objectContaining({
    body: { question, language: 'vi' },
  }));
  const source = screen.root.findAll(node => node.props.accessibilityRole === 'button')
    .find(node => node.findAllByType(Text).some(text => text.props.children === published.title));
  expect(source).toBeDefined();
  const layouts = screen.root.findAll(node => typeof node.props.onLayout === 'function');
  const card = layouts.filter(node => node.findAllByType(Text)
    .some(text => text.props.children === published.title)).at(-1);
  expect(card).toBeDefined();
  await act(async () => {
    layouts[0].props.onLayout({ nativeEvent: { layout: { y: 200 } } });
    card!.props.onLayout({ nativeEvent: { layout: { y: 90 } } });
    source!.props.onPress();
    jest.advanceTimersByTime(60);
  });
  expect(mockScrollTo).toHaveBeenCalledWith({ y: 210, animated: false });
});

it('mất mạng vẫn trả lời từ thẻ active đã tải và ghi rõ là ngoại tuyến', async () => {
  await act(async () => publish());
  jest.mocked(request).mockRejectedValue(new GatewayRequestError('offline', 'offline'));
  await ask();
  expect(texts()).toContain('Đang ngoại tuyến · trả lời từ thẻ có sẵn trên máy');
  expect(texts()).toEqual(expect.arrayContaining([
    expect.stringContaining(published.title + ': ' + published.content),
  ]));
});
