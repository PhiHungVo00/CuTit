import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { LoginScreen } from '../src/screens/LoginScreen';

let mockOS: 'ios' | 'android' = 'ios';
const mockRegister = jest.fn();
const mockLogin = jest.fn();
jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator', Keyboard: { dismiss: jest.fn() },
  Linking: { openURL: jest.fn() }, Platform: { get OS() { return mockOS; } },
  Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text',
  TextInput: 'TextInput', View: 'View', StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => ({ uiLanguage: 'vi' }), useDeviceSettings: () => ({ uiLanguage: 'vi' }),
}));
jest.mock('../src/auth-ui/AuthHero', () => ({ AuthHero: 'AuthHero' }));
jest.mock('../src/auth-ui/AuthParts', () => ({
  AuthButton: 'AuthButton', AuthCard: 'AuthCard', AuthField: 'AuthField',
  AuthMessage: 'AuthMessage', AuthPasswordField: 'AuthPasswordField',
  authStyles: {}, fonts: {},
}));
jest.mock('../src/auth-ui/ForgotPasswordForm', () => ({ BackupCode: 'BackupCode', ForgotPasswordForm: 'ForgotPasswordForm' }));
jest.mock('../src/auth/session', () => ({
  AuthError: Error, authErrorMessage: () => 'Error', currentUser: async () => null,
  isGoogleSignInAvailable: () => false, register: (...args: unknown[]) => mockRegister(...args),
  login: (...args: unknown[]) => mockLogin(...args),
  checkAuth: jest.fn(), logout: jest.fn(), mergeAccount: jest.fn(),
  signInWithGoogle: jest.fn(), session: {},
}));
jest.mock('../src/sync/syncEngine', () => ({ flush: jest.fn(), pullAndReplace: jest.fn(), requestSignOut: jest.fn(),
  needsLocalChoice: async () => false, signInKeepingLocal: (work: () => Promise<unknown>) => work(), finishRestoredSignIn: async () => undefined }));

let renderer: ReactTestRenderer | undefined;
afterEach(async () => { await act(async () => { renderer?.unmount(); renderer = undefined; }); });

test.each(['ios', 'android'] as const)('login form preserves real submit controls and platform keyboard scroll settings on %s', async platform => {
  mockOS = platform;
  await act(async () => { renderer = create(<LoginScreen initialTab="register" />); await Promise.resolve(); });
  const scroll = renderer!.root.findAll(n => String(n.type) === 'ScrollView')[0];
  expect(scroll.props.keyboardShouldPersistTaps).toBe(platform === 'ios' ? 'always' : 'handled');
  expect(scroll.props.automaticallyAdjustKeyboardInsets).toBe(platform === 'ios');
  expect(scroll.props.keyboardDismissMode).toBe(platform === 'ios' ? 'on-drag' : 'none');
  const submit = renderer!.root.findAllByProps({ testID: 'login-register' })[0];
  expect(submit.props.disabled).toBe(false);
  expect(typeof submit.props.onPress).toBe('function');
  const username = renderer!.root.findAllByProps({ testID: 'login-username' })[0];
  const password = renderer!.root.findAllByProps({ testID: 'login-password' })[0];
  expect(username.props.autoComplete).toBe('username');
  expect(username.props.returnKeyType).toBe('next');
  expect(typeof username.props.onSubmitEditing).toBe('function');
  expect(password.props.autoComplete).toBe('new-password');
  expect(password.props.editable).toBe(true);
  expect(mockRegister).not.toHaveBeenCalled();
  expect(mockLogin).not.toHaveBeenCalled();
});


test.each(['ios', 'android'] as const)('login keeps current-password AutoFill and real editable input on %s', async platform => {
  mockOS = platform;
  await act(async () => { renderer = create(<LoginScreen initialTab="login" />); await Promise.resolve(); });
  const password = renderer!.root.findAllByProps({ testID: 'login-password' })[0];
  expect(password.props.autoComplete).toBe('current-password');
  expect(password.props.editable).toBe(true);
  expect(typeof password.props.onChangeText).toBe('function');
  expect(typeof password.props.onSubmitEditing).toBe('function');
  const submit = renderer!.root.findAllByProps({ testID: 'login-submit' })[0];
  expect(submit.props.disabled).toBe(false);
  expect(mockRegister).not.toHaveBeenCalled();
  expect(mockLogin).not.toHaveBeenCalled();
});
