import React, { useState } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { AuthField } from '../src/auth-ui/AuthParts';

let mockOS: 'ios' | 'android' = 'ios';
jest.mock('react-native', () => ({
  Platform: { get OS() { return mockOS; } },
  Pressable: 'Pressable', Text: 'Text', TextInput: 'TextInput', View: 'View',
  StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('../src/i18n/account', () => ({ accountMessages: { useT: () => (key: string) => key } }));

let renderer: ReactTestRenderer | undefined;
let setFromScreen: (value: string) => void = () => {};
let latest = '';
const attached = jest.fn();
function Form() {
  const [value, setValue] = useState('');
  setFromScreen = setValue;
  latest = value;
  return <AuthField label="Mật khẩu" testID="field" inputRef={attached} value={value} onChangeText={setValue}
    hint={`Đã gõ ${value.length}`} />;
}
const input = () => renderer!.root.findAll(node => String(node.type) === 'TextInput')[0];

afterEach(async () => { await act(async () => { renderer?.unmount(); renderer = undefined; }); });

test('iOS không ghi đè chữ đang gõ khi màn vẽ lại chậm hơn tay gõ', async () => {
  mockOS = 'ios';
  await act(async () => { renderer = create(<Form />); });
  attached.mockClear();
  const first = input().props.onChangeText;
  // Ba phím tới trước khi React kịp vẽ lại, rồi thêm một phím sau đó.
  await act(async () => { first('m'); first('ma'); first('mat'); });
  await act(async () => { input().props.onChangeText('matk'); });
  expect(latest).toBe('matk');
  expect(input().props.value).toBeUndefined();
  expect(input().props.defaultValue).toBe('');
  // Ref ổn định chỉ được gọi lại khi ô bị gỡ/dựng lại; đang gõ thì không được.
  expect(attached).not.toHaveBeenCalled();
});

test('iOS không cập nhật thuộc tính nào của ô khi gõ, đổi gợi ý hay đổi focus', async () => {
  mockOS = 'ios';
  await act(async () => { renderer = create(<Form />); });
  const before = input().props;
  await act(async () => { before.onFocus({}); });
  await act(async () => { before.onChangeText('a'); });
  await act(async () => { before.onChangeText('ab'); });
  expect(latest).toBe('ab');
  expect(renderer!.root.findAll(node => node.props.children === 'Đã gõ 2').length).toBeGreaterThan(0);
  expect(input().props).toBe(before);
});

test('iOS vẫn nhận giá trị do màn chủ động đặt hoặc xóa', async () => {
  mockOS = 'ios';
  await act(async () => { renderer = create(<Form />); });
  await act(async () => { input().props.onChangeText('sai-mat-khau'); });
  attached.mockClear();
  await act(async () => { setFromScreen('Goi-y-moi-123'); });
  expect(attached).toHaveBeenCalled();
  expect(input().props.defaultValue).toBe('Goi-y-moi-123');
  await act(async () => { input().props.onChangeText('Goi-y-moi-1234'); });
  await act(async () => { setFromScreen(''); });
  expect(input().props.defaultValue).toBe('');
  expect(latest).toBe('');
});

test('Android giữ ô có value như trước', async () => {
  mockOS = 'android';
  await act(async () => { renderer = create(<Form />); });
  await act(async () => { input().props.onChangeText('abc'); });
  expect(input().props.value).toBe('abc');
  expect(input().props.defaultValue).toBeUndefined();
});
