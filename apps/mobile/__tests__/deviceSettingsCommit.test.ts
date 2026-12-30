import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDeviceSettings, readDeviceSettings, subscribeDeviceSettingsChanges, updateDeviceSettings } from '../src/more/deviceSettings';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

test('an owner-scoped consent commit abandoned while awaiting store readiness cannot mutate, persist, or emit', async () => {
  await readDeviceSettings();
  const listener = jest.fn();
  const off = subscribeDeviceSettingsChanges(listener);
  let sameOwner = true;
  const update = updateDeviceSettings({ liveConsent: true, liveVideoConsent: true }, () => sameOwner);
  sameOwner = false;
  await update;
  expect(getDeviceSettings().liveConsent).toBe(false);
  expect(getDeviceSettings().liveVideoConsent).toBe(false);
  expect(listener).not.toHaveBeenCalled();
  expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  off();
});

test('same-owner scoped commit and ordinary unguarded settings still persist and notify', async () => {
  const listener = jest.fn();
  const off = subscribeDeviceSettingsChanges(listener);
  await updateDeviceSettings({ liveConsent: true }, () => true);
  expect(getDeviceSettings().liveConsent).toBe(true);
  expect(listener).toHaveBeenCalledWith('local');
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1);
  await updateDeviceSettings({ liveConsent: false });
  expect(getDeviceSettings().liveConsent).toBe(false);
  expect(AsyncStorage.setItem).toHaveBeenCalledTimes(2);
  off();
});
