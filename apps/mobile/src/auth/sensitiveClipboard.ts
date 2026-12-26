import { NativeModules } from 'react-native';

export function copySensitive(value: string): void {
  NativeModules.CuTitSecureStorage?.copySensitive(value);
}
