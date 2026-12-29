/** Synthetic owner and local storage boundary; server uses real loopback Gateway
 * when configured. No fake remote success / credentials / external provider. */
import {request as httpRequest} from 'node:http';
import type * as Sync from '../src/sync/syncEngine';
import type * as Learning from '../src/lesson/learningStore';
import type * as Device from '../src/more/deviceSettings';
import type * as Speech from '../src/audio/playSample';
import type * as Social from '../src/friends/socialOutboxStore';
import {AuthGuestResponseSchema,SyncResponseSchema} from '@vietlearning/contracts/api';

const SYNC='cutit_rn_sync_v1',DAY='2026-12-28';
let mockDisk=new Map<string,string>();
let mockNoop:string|null=null;
let mockReadError:string|null=null;
let mockOnRead:((key:string)=>void)|undefined;
let mockOwner:{userId:string;kind:'guest'|'account'}|null=null;
let mockToken='';
let mockUserChange:((event:{reason:string;userId:string|null})=>void)|undefined;
const mockRequest=jest.fn();
jest.mock('@react-native-async-storage/async-storage',()=>({
 __esModule:true,default:{
  getItem:async(key:string)=>{if(mockReadError===key)throw Error('disk read failed');mockOnRead?.(key);return mockDisk.get(key)??null;},
  setItem:async(key:string,value:string)=>{if(mockNoop!==key)mockDisk.set(key,value);},
  removeItem:async(key:string)=>{mockDisk.delete(key);},
 },
}));
jest.mock('react-native',()=>({AppState:{currentState:'active',addEventListener:()=>({remove(){}})},NativeModules:{},AccessibilityInfo:{},Platform:{OS:'android'}}));
jest.mock('@vietlearning/api-client',()=>({...jest.requireActual('@vietlearning/api-client'),request:(...args:unknown[])=>mockRequest(...args)}));
jest.mock('../src/auth/session',()=>({session:{
 info:async()=>mockOwner,
 getToken:async()=>{throw Error('no new owner allowed');},
 getUserToken:async(owner:{userId:string;kind:string})=>{if(owner.userId!==mockOwner?.userId||owner.kind!==mockOwner?.kind)throw Error('owner changed');return mockToken;},
 onUserChange:(cb:typeof mockUserChange)=>{mockUserChange=cb;return()=>{mockUserChange=undefined;};}
}}));
jest.mock('../src/auth/accountExport',()=>({clearAccountExports:jest.fn()}));
jest.mock('../src/auth/ownerDeletionCleanup',()=>({markOwnerLearningCleanup:async()=>{}}));
jest.mock('../src/auth/localAccountData',()=>({clearLocalAccountData:async()=>{}}));
jest.mock('../src/chat/historyStore',()=>({clearLocalChatHistory:async()=>{}}));
jest.mock('../src/ui/appAlert',()=>({appAlert:jest.fn()}));
jest.mock('../src/i18n',()=>({getUiLanguage:()=> 'vi'}));

const local=process.env.RN_CONTENT_TEST_GATEWAY;
const delay=(ms=0)=>new Promise<void>(resolve=>setTimeout(resolve,ms));
const post=(path:string,data:unknown,bearer?:string)=>new Promise<unknown>((resolve,reject)=>{
 const base=new URL(local!);
 if(!['127.0.0.1','localhost'].includes(base.hostname))throw Error('isolated loopback only');
 const payload=JSON.stringify(data);
 const req=httpRequest(new URL(path,base),{method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload),...(bearer?{Authorization:'Bearer '+bearer}:{})}},res=>{
  const chunks:Buffer[]=[];res.on('data',x=>chunks.push(x));res.on('error',reject);res.on('end',()=>{
   if(res.statusCode!==200&&res.statusCode!==201){reject(Error('Isolated HTTP '+res.statusCode));return;}
   try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('Invalid isolated response'));}
  });
 });req.on('error',reject);req.end(payload);
});
const liveRequest=async(path:string,opts:{body:unknown;getToken?:()=>Promise<string>})=>{
 if(path!=='/v1/sync')throw Error('unexpected synthetic route');
 return SyncResponseSchema.parse(await post(path,opts.body,await opts.getToken?.()));
};
function makeModules(){
 let sync!:typeof Sync,learning!:typeof Learning,device!:typeof Device,speech!:typeof Speech,social!:typeof Social;
 jest.isolateModules(()=>{
  sync=require('../src/sync/syncEngine');
  learning=require('../src/lesson/learningStore');
  device=require('../src/more/deviceSettings');
  speech=require('../src/audio/playSample');
  social=require('../src/friends/socialOutboxStore');
 });
 return{sync,learning,device,speech,social};
}
async function readyOwner(mods:ReturnType<typeof makeModules>){
 await mods.sync.flush({pull:true});
 await delay(25);
 await mods.sync.flush({pull:true});
 expect(JSON.parse(mockDisk.get(SYNC)!).owner).toBe(mockOwner!.userId);
 expect(mods.sync.getSyncStatus().ready).toBe(true);
}
beforeEach(()=>{
 mockDisk=new Map();mockNoop=null;mockReadError=null;mockOnRead=undefined;mockOwner=null;mockToken='';mockUserChange=undefined;mockRequest.mockReset();
});
const knownGuest='11111111-1111-4111-8111-111111111111';
function offlineInit(){
 // Known synthetic owner and existing actual persisted schema, then run real
 // store hydration/scan. No invented server ACK in this offline case.
 mockOwner={userId:knownGuest,kind:'guest'};mockRequest.mockRejectedValue(Error('offline fixture'));
 return makeModules();
}
async function drainLocal(mods:ReturnType<typeof makeModules>){
 await mods.learning.retryLearningSave();
 await mods.sync.flush();
 await delay(10);
}
test('known owner actual local data: no-op sync readback, corrupt learning/device or owner change blocks before network',async()=>{
 const mods=offlineInit(),stop=mods.sync.startAccountSync();
 try{
  await readyOwner(mods);
  mods.learning.addStudySeconds(50,DAY);await drainLocal(mods);
  const localRaw=mockDisk.get(SYNC)!;
  expect(JSON.parse(localRaw).outbox.some((e:{type:string})=>e.type==='activity.set')).toBe(true);
  // Existing local durability stays safe offline; legitimate sync failure does not erase UUIDs.
  const first=await mods.sync.prepareLocalUpdate();expect(first?.isCurrent()).toBe(true);expect(await first?.verify()).toBe(true);
  expect(JSON.parse(mockDisk.get(SYNC)!).outbox.map((e:{clientEventId:string})=>e.clientEventId)).toEqual(JSON.parse(localRaw).outbox.map((e:{clientEventId:string})=>e.clientEventId));
  // Existing normal storage writes acknowledge a no-op. The pre-install path must not hit the network.
  mods.sync.pauseSync('update-required');
  mockNoop=SYNC;mods.learning.addStudySeconds(10,DAY);await mods.learning.retryLearningSave();await delay(20);
  const calls=mockRequest.mock.calls.length;
  expect(await mods.sync.prepareLocalUpdate()).toBeNull();expect(mockRequest).toHaveBeenCalledTimes(calls);
  // Restore exact write path by allowing ordinary scan, before race case.
  mockNoop=null;mods.sync.resumeSync();await drainLocal(mods);
  const usable=await mods.sync.prepareLocalUpdate();expect(usable?.isCurrent()).toBe(true);
  mockReadError='cutit_rn_device_settings';expect(await usable?.verify()).toBe(false);mockReadError=null;
  mockOnRead=key=>{if(key===SYNC){mockOnRead=undefined;mockOwner={userId:'44444444-4444-4444-8444-444444444444',kind:'guest'};mockUserChange?.({reason:'signed-in',userId:mockOwner.userId});}};
  expect(await mods.sync.prepareLocalUpdate()).toBeNull();expect(usable?.isCurrent()).toBe(false);
 }finally{stop();}
},15000);

(local?test:test.skip)('actual isolated Gateway: durable original UUIDs survive bounded offline flush and later real ACK',async()=>{
 const guest=AuthGuestResponseSchema.parse(await post('/v1/auth/guest',{}));
 mockOwner={userId:guest.userId,kind:'guest'};mockToken=guest.accessToken;mockRequest.mockImplementation(liveRequest);
 const mods=makeModules(),stop=mods.sync.startAccountSync();
 let pendingReject:(e:Error)=>void=()=>{};
 try{
  await readyOwner(mods);
  // A real local learner action, with server sync unavailable just for this step.
  mockRequest.mockRejectedValue(Error('offline'));mods.learning.addStudySeconds(85,DAY);
  await drainLocal(mods);
  const old=JSON.parse(mockDisk.get(SYNC)!);const ids=old.outbox.map((e:{clientEventId:string})=>e.clientEventId);
  expect(ids.length).toBeGreaterThan(0);expect(new Set(ids).size).toBe(ids.length);
  mockRequest.mockImplementation(()=>new Promise((_,reject)=>{pendingReject=reject;}));
  const began=Date.now();const proof=await mods.sync.prepareLocalUpdate();const elapsed=Date.now()-began;
  expect(elapsed).toBeGreaterThanOrEqual(2850);expect(elapsed).toBeLessThan(7000);
  expect(proof?.isCurrent()).toBe(true);expect(await proof?.verify()).toBe(true);
  expect(JSON.parse(mockDisk.get(SYNC)!).outbox.map((e:{clientEventId:string})=>e.clientEventId)).toEqual(ids);
  pendingReject(Error('offline done'));await mods.sync.flush();await delay(10);
  mockRequest.mockImplementation(liveRequest);
  const online=await mods.sync.prepareLocalUpdate();expect(online?.isCurrent()).toBe(true);expect(await online?.verify()).toBe(true);
  const real=SyncResponseSchema.parse(await post('/v1/sync',{events:old.outbox},guest.accessToken));
  expect(real.accepted).toEqual([]);expect(new Set(real.duplicates)).toEqual(new Set(ids));
  expect(real.snapshot.activity[DAY]).toBe(85);
  expect(JSON.parse(mockDisk.get(SYNC)!).outbox).toEqual([]);
 }finally{pendingReject(Error('fixture stopped'));stop();}
},25000);

test('rehydrated malformed queue with a valid UUID cannot be silently normalized, sent or approved for update',async()=>{
 const first=offlineInit(),stop=first.sync.startAccountSync();
 let invalid='';
 try{
  await readyOwner(first);
  first.learning.addStudySeconds(11,DAY);await drainLocal(first);
  const old=JSON.parse(mockDisk.get(SYNC)!);
  expect(old.outbox.length).toBeGreaterThan(0);
  old.outbox[0]={...old.outbox[0],type:'activity.set',seconds:'not a valid stored event'};
  invalid=JSON.stringify(old);
 }finally{stop();}
 mockDisk.set(SYNC,invalid);
 const next=makeModules();next.sync.pauseSync('update-required');
 const off=next.sync.startAccountSync();
 try{
  await next.sync.flush();await delay(15);
  const calls=mockRequest.mock.calls.length;
  expect(await next.sync.prepareLocalUpdate()).toBeNull();
  expect(mockRequest).toHaveBeenCalledTimes(calls);expect(mockDisk.get(SYNC)).toBe(invalid);
 }finally{off();}
},15000);
