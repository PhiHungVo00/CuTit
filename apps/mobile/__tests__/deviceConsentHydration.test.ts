import type * as Device from '../src/more/deviceSettings';
import type { ConsentIntent } from '../src/sync/consentProvenance';

const KEY='cutit_rn_device_settings';
let mockRaw: string | null = null;
let mockUnreadable = false;
const mockRead=jest.fn(async()=>{ if(mockUnreadable)throw Error('read failure');return mockRaw; });
const mockWrite=jest.fn(async(_key:string,json:string)=>{mockRaw=json;});
jest.mock('@react-native-async-storage/async-storage',()=>({ getItem:(...a:unknown[]) => mockRead(...a as []), setItem:(key:string,json:string)=>mockWrite(key,json) }));
const loadDevice=()=>{let d!:typeof Device;jest.isolateModules(()=>{d=require('../src/more/deviceSettings');});return d;};
const booleans={voiceConsent:true,cameraConsent:true,liveConsent:true,liveVideoConsent:true};
const oldIntent:ConsentIntent={ownerId:'owner-a',event:{type:'consent.grant',key:'voice',version:'4',at:'2026-12-28T00:00:00.000Z',clientEventId:'11111111-1111-4111-8111-111111111111'}};

beforeEach(()=>{jest.clearAllMocks();mockRaw=null;mockUnreadable=false;});
test('cold-start opaque raw true values never authorize, no hydration write; ordinary preferences and opaque evidence retained',async()=>{
  mockRaw=JSON.stringify({...booleans,uiLanguage:'en',dailyGoal:15,musicVolume:0.22});
  const device=loadDevice();await device.readDeviceSettings();
  expect(device.getDeviceSettings()).toMatchObject({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false,uiLanguage:'en',dailyGoal:15,musicVolume:0.22});
  expect(mockWrite).not.toHaveBeenCalled();expect(device.getDurableConsentIntents()).toEqual([]);
  await device.updateDeviceSettings({dailyGoal:20});
  expect(JSON.parse(mockRaw!)).toMatchObject({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false,consentProjectionEvidence:[booleans],dailyGoal:20,uiLanguage:'en'});
});

test('owner A durable intent is retained opaque across B restart, no authority inferred from raw fields; B explicit action has only B event',async()=>{
  mockRaw=JSON.stringify({...booleans,consentIntents:[oldIntent,{bad:'opaque'}]});
  const device=loadDevice();await device.readDeviceSettings();
  expect(device.getDeviceSettings()).toMatchObject({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false});
  expect(device.getDurableConsentIntents()).toEqual([oldIntent]);
  device.registerConsentAuthority(async(changes,at)=>({
    intents:changes.map(c=>({ownerId:'owner-b',event:{type:'consent.grant',key:c.key,version:'2',at,clientEventId:'22222222-2222-4222-8222-222222222222'}})),
    isCurrent:async()=>true,
  }));
  await device.updateDeviceSettings({cameraConsent:true});
  const stored=JSON.parse(mockRaw!);
  expect(stored.cameraConsent).toBe(true);expect(stored.voiceConsent).toBe(false);
  expect(stored.consentIntents).toEqual([oldIntent,{bad:'opaque'},expect.objectContaining({ownerId:'owner-b',event:expect.objectContaining({key:'camera',version:'2'})})]);
  await device.resetDeviceSettings('owner-b');
  expect(JSON.parse(mockRaw!).consentIntents).toEqual([oldIntent,{bad:'opaque'}]);
});

test('same owner real durable choice is retained exactly across restart but the flag awaits authoritative projection',async()=>{
  mockRaw=JSON.stringify({voiceConsent:true,consentIntents:[oldIntent]});
  const device=loadDevice();await device.readDeviceSettings();
  expect(device.getDeviceSettings().voiceConsent).toBe(false);expect(device.getDurableConsentIntents()).toEqual([oldIntent]);
  await device.applySyncedDeviceSettings({voiceConsent:true});
  expect(device.getDeviceSettings().voiceConsent).toBe(true);expect(device.getDurableConsentIntents()).toEqual([oldIntent]);
  await device.retireDurableConsentIntents('owner-a',new Set([oldIntent.event.clientEventId]));
  expect(device.getDurableConsentIntents()).toEqual([]);
});

test('unreadable device store stays failclosed and is never overwritten by ordinary or media settings',async()=>{
  mockRaw=JSON.stringify({...booleans,consentIntents:[oldIntent]});
  mockUnreadable=true;const device=loadDevice();
  await expect(device.readDeviceSettings()).rejects.toThrow('device_storage_read');
  expect(device.getDeviceSettings()).toMatchObject({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false});
  await expect(device.updateDeviceSettings({dailyGoal:20})).rejects.toThrow('device_storage_read');
  await expect(device.applySyncedDeviceSettings({cameraConsent:true})).rejects.toThrow('device_storage_read');
  expect(mockWrite).not.toHaveBeenCalled();expect(JSON.parse(mockRaw!).consentIntents).toEqual([oldIntent]);
});


test('acknowledged no-op owner reset keeps exact foreign and opaque evidence, reports failure and recovers on retry',async()=>{
 const other:ConsentIntent={ownerId:'owner-b',event:{type:'consent.grant',key:'camera',version:'2',at:'2026-12-28T00:01:00.000Z',clientEventId:'22222222-2222-4222-8222-222222222222'}};
 const unknown={oldOwner:'unknown',fixture:'opaque raw bytes'};
 mockRaw=JSON.stringify({...booleans,consentIntents:[oldIntent,other,unknown]});
 const original=mockRaw;const device=loadDevice();await device.readDeviceSettings();
 mockWrite.mockImplementationOnce(async()=>undefined);
 await expect(device.resetDeviceSettings('owner-a')).rejects.toThrow('device_storage_readback');
 expect(mockRaw).toBe(original);expect(device.getDurableConsentIntents()).toEqual([oldIntent,other]);
 expect(device.getDeviceSettings()).toMatchObject({voiceConsent:false,cameraConsent:false,liveConsent:false,liveVideoConsent:false});
 await device.resetDeviceSettings('owner-a');
 expect(JSON.parse(mockRaw!).consentIntents).toEqual([other,unknown]);expect(device.getDurableConsentIntents()).toEqual([other]);
 expect(JSON.parse(mockRaw!).consentProjectionEvidence).toEqual([booleans]);
});

test('unexpected persisted bytes fail closed instead of overwriting unknown evidence from stale memory',async()=>{
 mockRaw=JSON.stringify({consentIntents:[oldIntent]});const device=loadDevice();await device.readDeviceSettings();
 const unexpected=JSON.stringify({consentIntents:[{fixture:'changed externally; preserve byte exact'}],voiceConsent:true});
 mockWrite.mockImplementationOnce(async()=>{mockRaw=unexpected;});
 await expect(device.updateDeviceSettings({dailyGoal:15})).rejects.toThrow('device_storage_readback');
 expect(mockRaw).toBe(unexpected);expect(device.getDeviceSettings().voiceConsent).toBe(false);expect(device.getDurableConsentIntents()).toEqual([]);
 const writes=mockWrite.mock.calls.length;await expect(device.updateDeviceSettings({dailyGoal:20})).rejects.toThrow('device_storage_read');
 expect(mockWrite).toHaveBeenCalledTimes(writes);expect(mockRaw).toBe(unexpected);
});
