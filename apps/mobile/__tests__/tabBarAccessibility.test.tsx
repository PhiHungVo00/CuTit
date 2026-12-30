import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let mockOS: 'ios' | 'android' = 'ios';
jest.mock('react-native', () => ({
  Platform: { get OS() { return mockOS; } },
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
}));
jest.mock('../src/i18n/messages', () => ({ shellMessages: { useT: () => (key: string) => key } }));
jest.mock('../src/i18n', () => ({ useUiLanguage: () => 'vi' }));
jest.mock('../src/push/useUnreadBadge', () => ({ useUnreadBadge: () => false }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));

const { TabBar } = require('../src/shell/TabBar') as typeof import('../src/shell/TabBar');

const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;

beforeEach(() => {
  env.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});
afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  consoleError.mockRestore();
  delete env.IS_REACT_ACT_ENVIRONMENT;
});

test.each([
  ['ios', 'button'],
  ['android', 'tab'],
] as const)('%s keeps five accessible, selected navigation controls as %s', async (os, role) => {
  mockOS = os;
  const select = jest.fn();
  await act(async () => { renderer = create(<TabBar active="hoc" onSelect={select} bottomInset={34} />); });
  const buttons = () => renderer!.root.findAllByType('Pressable' as never);
  expect(buttons()).toHaveLength(5);
  expect(buttons().map(button => button.props.testID)).toEqual([
    'tab-learn', 'tab-practice', 'tab-cutit', 'tab-friends', 'tab-profile',
  ]);
  expect(buttons().every(button => button.props.accessibilityRole === role)).toBe(true);
  expect(buttons().map(button => button.props.accessibilityLabel)).toEqual([
    'learn', 'tabPractice', 'tabCuTit', 'tabFriends', 'tabProfile',
  ]);
  expect(buttons().map(button => button.props.accessibilityState.selected)).toEqual([true, false, false, false, false]);
  for (const button of buttons()) {
    await act(async () => { button.props.onPress(); });
  }
  expect(select.mock.calls.flat()).toEqual(['hoc', 'luyen-tap', 'cu-tit', 'ban-be', 'ho-so']);
  await act(async () => { renderer!.update(<TabBar active="ho-so" onSelect={select} bottomInset={34} />); });
  expect(buttons().map(button => button.props.accessibilityState.selected)).toEqual([false, false, false, false, true]);
});
