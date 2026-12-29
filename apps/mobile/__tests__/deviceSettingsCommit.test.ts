import AsyncStorage from '@react-native-async-storage/async-storage';
import { getDeviceSettings, readDeviceSettings, deviceUpdateProof, subscribeDeviceSettingsChanges, updateDeviceSettings, applySyncedDeviceSettings, getDurableConsentIntents, registerConsentAuthority, retireDurableConsentIntents, resetDeviceSettings } from '../src/more/deviceSettings';
import { CONSENT_VERSIONS } from '../src/sync/consentProvenance';

// A successful storage fixture must be readable back, not an always-null no-op.
var mockRaw: string | null | undefined;
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => mockRaw??null),
  setItem: jest.fn(async (_key:string,raw:string) => {mockRaw=raw;}),
}));
const owner = 'owner-a';
let seq = 0;
let activeOwner = owner;
let permit = true;
registerConsentAuthority(async (changes, at, commitIf) => {
  const captured = activeOwner;
  const intents = changes.map(({key,allowed}) => ({
    ownerId: captured,
    event: {
      key, at, clientEventId: `11111111-1111-4111-8111-${String(++seq).padStart(12,'0')}`,
      ...(allowed ? { type:'consent.grant' as const, version: CONSENT_VERSIONS[key] } : { type:'consent.revoke' as const }),
    },
  }));
  return { intents, isCurrent: async()=>permit && activeOwner===captured && (!commitIf||commitIf()) };
});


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
  const intents=getDurableConsentIntents();
  expect(intents).toHaveLength(2);
  expect(intents.map(({ownerId,event})=>({ownerId,type:event.type,key:event.key}))).toEqual([{ownerId:owner,type:'consent.grant',key:'live'},{ownerId:owner,type:'consent.revoke',key:'live'}]);
  const disk=JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1]);
  expect(disk.liveConsent).toBe(false);expect(disk.consentIntents).toEqual(intents);
  off();
});


test('new explicit grant is not visible or durable when the atomic storage write fails; another real action can retry', async () => {
  const original=getDurableConsentIntents();
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('storage down'));
  await expect(updateDeviceSettings({cameraConsent:true})).rejects.toThrow('storage down');
  expect(getDeviceSettings().cameraConsent).toBe(false);
  expect(getDurableConsentIntents()).toEqual(original);
  await updateDeviceSettings({cameraConsent:true});
  const intent=getDurableConsentIntents().at(-1)!;
  expect(intent).toMatchObject({ownerId:owner,event:{type:'consent.grant',key:'camera',version:'2'}});
  expect(getDeviceSettings().cameraConsent).toBe(true);
  const disk=JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1]);
  expect(disk.cameraConsent).toBe(true);expect(disk.consentIntents.at(-1)).toEqual(intent);
});

test('owner change during actual disk write retains original owner proof but never exposes old grant flag to next owner', async () => {
  const n=getDurableConsentIntents().length;
  (AsyncStorage.setItem as jest.Mock).mockImplementationOnce(async (_key:string,raw:string) => {mockRaw=raw;activeOwner='owner-b'; });
  try {
    await expect(updateDeviceSettings({voiceConsent:true})).rejects.toThrow('consent_owner_changed');
    expect(getDeviceSettings().voiceConsent).toBe(false);
    const intents=getDurableConsentIntents();
    expect(intents).toHaveLength(n+1);expect(intents.at(-1)).toMatchObject({ownerId:owner,event:{type:'consent.grant',key:'voice'}});
    const disk=JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1]);
    expect(disk.voiceConsent).toBe(false);expect(disk.consentIntents.at(-1).ownerId).toBe(owner);
  }finally{activeOwner=owner;}
});

test('remote true and false are not choices; failed withdrawal is safe locally without inventing a UUID', async () => {
  const original=getDurableConsentIntents();
  await applySyncedDeviceSettings({liveVideoConsent:true});
  expect(getDeviceSettings().liveVideoConsent).toBe(true);
  expect(getDurableConsentIntents()).toEqual(original);
  (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('storage down')).mockRejectedValueOnce(new Error('storage down'));
  await expect(updateDeviceSettings({liveVideoConsent:false})).rejects.toThrow('storage down');
  expect(getDeviceSettings().liveVideoConsent).toBe(false);
  expect(getDurableConsentIntents()).toEqual(original);
  await updateDeviceSettings({liveVideoConsent:false});
  expect(getDurableConsentIntents().at(-1)).toMatchObject({ownerId:owner,event:{type:'consent.revoke',key:'liveVideo'}});
});

test('cleanup is isolated to acknowledged original id and proven deleted owner, nonconsent preferences survive ACK', async () => {
  await updateDeviceSettings({musicVolume:0.42});
  const before=getDurableConsentIntents();
  const target=before[0];
  await retireDurableConsentIntents('owner-b',new Set([target.event.clientEventId]));
  expect(getDurableConsentIntents()).toEqual(before);
  await retireDurableConsentIntents(owner,new Set([target.event.clientEventId]));
  expect(getDurableConsentIntents()).toEqual(before.slice(1));
  expect(getDeviceSettings().musicVolume).toBe(0.42);
  activeOwner='owner-b';
  await updateDeviceSettings({cameraConsent:true});activeOwner=owner;
  await resetDeviceSettings(owner);
  expect(getDurableConsentIntents()).toEqual([expect.objectContaining({ownerId:'owner-b'})]);
  expect(getDeviceSettings().cameraConsent).toBe(false);
});

test('unconfirmed owner cannot set grant flag', async()=>{
  permit=false;
  try{await expect(updateDeviceSettings({voiceConsent:true})).rejects.toThrow('consent_owner_changed');}
  finally{permit=true;}
  expect(getDeviceSettings().voiceConsent).toBe(false);
});

test('late previous-owner remote snapshot cannot expose its media flags or overwrite device preferences',async()=>{
  await updateDeviceSettings({dailyGoal:15});
  const before=getDurableConsentIntents();
  let current=true;
  (AsyncStorage.setItem as jest.Mock).mockImplementationOnce(async(_key:string,raw:string)=>{mockRaw=raw;current=false;});
  await expect(applySyncedDeviceSettings({voiceConsent:true,cameraConsent:true,dailyGoal:20},()=>current)).rejects.toThrow('consent_owner_changed');
  expect(getDeviceSettings()).toMatchObject({voiceConsent:false,cameraConsent:false,dailyGoal:15});
  expect(getDurableConsentIntents()).toEqual(before);
  const saved=JSON.parse((AsyncStorage.setItem as jest.Mock).mock.calls.at(-1)[1]);
  expect(saved).toMatchObject({voiceConsent:false,cameraConsent:false,dailyGoal:15});
});

test('update proof only accepts exact device/consent readback; user change and no-op/read failure invalidate it',async()=>{
 await updateDeviceSettings({musicVolume:.36});
 const current=await deviceUpdateProof();expect(current?.()).toBe(true);
 const original=mockRaw;
 (AsyncStorage.setItem as jest.Mock).mockResolvedValueOnce(undefined);
 await expect(updateDeviceSettings({musicVolume:.39})).rejects.toThrow('device_storage_readback');
 expect(mockRaw).toBe(original);expect(await deviceUpdateProof()).toBeNull();expect(current?.()).toBe(false);
 await updateDeviceSettings({musicVolume:.47});
 const next=await deviceUpdateProof();expect(next?.()).toBe(true);
 (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('read failed'));
 expect(await deviceUpdateProof()).toBeNull();
 const raw=mockRaw;mockRaw='broken';
 expect(await deviceUpdateProof()).toBeNull();expect(mockRaw).toBe('broken');mockRaw=raw;
});
