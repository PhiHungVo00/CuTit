import { request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import type { AuthSession } from '@vietlearning/api-client/session';
import type { SyncEvent } from '@vietlearning/contracts/api';

const BASE=process.env.RN_CONTENT_TEST_GATEWAY;
const SYNC='cutit_rn_sync_v1';
const mockValues=new Map<string,string>();
let mockFail:'none'|'archive-noop'|'archive-throw'|'learning-throw'='none';
const mockDevice:Record<string,unknown>={persona:'be_cu_tit',correctionLevel:'gentle',uiLanguage:'vi',dailyGoal:10};
let mockSession:AuthSession;
jest.mock('@react-native-async-storage/async-storage',()=>({__esModule:true,default:{
 getItem:async(k:string)=>mockValues.get(k)??null,
 setItem:async(k:string,v:string)=>{
  if(k.startsWith('cutit_rn_sync_retained_v1:')&&mockFail==='archive-noop')return;
  if(k.startsWith('cutit_rn_sync_retained_v1:')&&mockFail==='archive-throw')throw Error('fixture archive write failure');
  if(k==='cutit_rn_learning_v1'&&mockFail==='learning-throw')throw Error('fixture public reset interruption');
  mockValues.set(k,v);
 },
 removeItem:async(k:string)=>mockValues.delete(k),
}}));
jest.mock('react-native',()=>({AppState:{currentState:'active',addEventListener:()=>({remove(){}})},Platform:{OS:'android'},NativeModules:{}}));
jest.mock('../src/auth/session',()=>({get session(){return mockSession;}}));
jest.mock('../src/audio/playSample',()=>({
 getSpeechPreferences:async()=>({dialect:'north',voiceId:'north',speed:1}),
 getCachedSpeechPreferences:()=>({dialect:'north',voiceId:'north',speed:1}),
 setSpeechPreferences:()=>undefined,subscribeSpeechPreferences:()=>()=>undefined,
}));
jest.mock('../src/auth/accountExport',()=>({clearAccountExports:async()=>undefined}));
jest.mock('../src/auth/ownerDeletionCleanup',()=>({markOwnerLearningCleanup:async()=>undefined}));
jest.mock('../src/auth/localAccountData',()=>({clearLocalAccountData:async()=>undefined}));
jest.mock('../src/chat/historyStore',()=>({clearLocalChatHistory:async()=>undefined}));
const oldFetch=globalThis.fetch;
const trace:{status:number;ids:string[];userId?:string;xp?:Record<string,number>;attempts?:unknown[];accepted?:string[]}[]=[];
async function loopbackFetch(url:string|URL,init?:RequestInit):Promise<Response>{
 if(!BASE||!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)||new URL(String(url)).origin!==BASE)throw Error('isolated Gateway only');
 const payload=typeof init?.body==='string'?init.body:undefined;
 const pathname=new URL(String(url)).pathname;
 return new Promise((resolve,reject)=>{
  const q=httpRequest(String(url),{method:init?.method??'GET',headers:{...(init?.headers as Record<string,string>|undefined),...(payload?{'Content-Length':String(Buffer.byteLength(payload))}:{})}},res=>{
   const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('end',()=>{
    const text=Buffer.concat(chunks).toString('utf8'),status=res.statusCode??500;
    if(pathname==='/v1/sync'&&text){
     const parsed=JSON.parse(text), events=payload?JSON.parse(payload).events:[];
     trace.push({status,ids:events.map((e:SyncEvent)=>e.clientEventId),userId:parsed.snapshot?.userId,
       xp:parsed.snapshot?.xp?.byDay,attempts:parsed.snapshot?.attempts,accepted:parsed.accepted});
    }
    resolve({ok:status>=200&&status<300,status,json:async()=>JSON.parse(text),text:async()=>text} as Response);
   });
  });q.on('error',reject);q.end(payload);
 });
}
const guardedTest=BASE?test:test.skip;
guardedTest.each([
 {label:'known guest explicit merge',unknown:false,choice:'merge' as const},
 {label:'known guest default automatic replace',unknown:false,choice:undefined},
 {label:'unknown old queue explicit merge',unknown:true,choice:'merge' as const},
 {label:'unknown old queue default automatic replace',unknown:true,choice:undefined},
 {label:'known guest explicit replace',unknown:false,choice:'replace' as const},
 {label:'unknown old queue explicit replace',unknown:true,choice:'replace' as const},
])('preserves owner quarantine: $label must preserve exact original unresolved bytes without reassignment',async({label,unknown,choice})=>{
 mockValues.clear();trace.length=0;mockFail='none';
 (globalThis as unknown as {fetch:typeof loopbackFetch}).fetch=loopbackFetch;
 const creds=new Map<string,string>();
 try{
  await jest.isolateModulesAsync(async()=>{
   const {createAuthSession}=require('@vietlearning/api-client/session') as typeof import('@vietlearning/api-client/session');
   const {configureGateway}=require('@vietlearning/api-client') as typeof import('@vietlearning/api-client');
   mockSession=createAuthSession({storage:{get:async k=>creds.get(k)??null,set:async(k,v)=>{creds.set(k,v);},remove:async k=>{creds.delete(k);}},baseUrl:()=>BASE!,locks:null});
   configureGateway({baseUrl:BASE!,timeoutMs:10000});
   const username='fixture'+randomUUID().replace(/-/g,'').slice(0,9),password='Fixture-'+randomUUID()+'-a1!';
   await mockSession.register(username,password);
   const b=await mockSession.info();if(!b||b.kind!=='account')throw Error('actual B account required');
   await mockSession.logout();await mockSession.getToken();
   const a=await mockSession.info();if(!a||a.kind!=='guest'||a.userId===b.userId)throw Error('actual A guest required');
   const at=new Date().toISOString(),day=at.slice(0,10);
   const outbox:SyncEvent[]=[{type:'xp.add',clientEventId:randomUUID(),at,day,amount:7,source:'fixture'}];
   const failedEvents:SyncEvent[]=[{type:'attempt.add',clientEventId:randomUUID(),at,attempt:{skill:'drill',correct:false,at}}];
   const original={
    owner:unknown?null:a.userId,ownerKind:unknown?undefined:'guest',freshUnowned:unknown||undefined,
    outbox,failedEvents,shadow:{
      profile:{onboarded:false,level:1,goal:null,nativeLang:'en',dialect:'north'},
      preferences:{voiceId:'north',speed:1,dialect:'north',correctionLevel:'gentle',persona:'be_cu_tit',uiLanguage:'vi'},
      srs:{},activity:{},consents:[],attemptCursor:null,
    },progressShadow:{xpByDay:{},lessons:{},testedOut:[],badges:[],frozenDays:[],goalDays:[],scalars:'[0,0,10]'},
    lastSyncAt:null,
   };
   mockValues.set(SYNC,JSON.stringify(original));
   // Real store intentionally empty: queue-only failed/unacknowledged work is
   // not reconstructible from aggregate local learning (e.g. failed attempt).
   const sync=require('../src/sync/syncEngine') as typeof import('../src/sync/syncEngine');
   const asksBefore=await sync.needsLocalChoice();
   expect(sync.getSyncStatus().ready).toBeTruthy();
   await sync.signInKeepingLocal(()=>mockSession.login(username,password),choice);
   await sync.flush({pull:true});
   const final=JSON.parse(mockValues.get(SYNC)!);
   const oldIds=[...outbox,...failedEvents].map(e=>e.clientEventId);
   const allRaw=[...mockValues.values()].join('\n');
   const retained=oldIds.every(id=>allRaw.includes(id));
   const B=trace.filter(t=>t.userId===b.userId);
   const sentOldToB=B.some(t=>t.ids.some(id=>oldIds.includes(id)));
   const oldXpVisible=B.some(t=>(t.xp?.[day]??0)>0);
   const actual={asksBefore,retained,sentOldToB,oldXpVisible,newOwner:final.owner===b.userId,
     pending:final.outbox?.length??0,failed:final.failedEvents?.length??0,bResponses:B.filter(t=>t.status===200).length};
   console.log('ISOLATED REAL PGLITE HANDOVER '+label+' '+JSON.stringify(actual));
   // Protected result proves exact retained bytes and no foreign upload.
   expect(actual).toMatchObject({asksBefore:true,retained:true,sentOldToB:false,oldXpVisible:false,newOwner:true,pending:0,failed:0});
   const archives=[...mockValues.entries()].filter(([k])=>k.startsWith('cutit_rn_sync_retained_v1:'));
   expect(archives.length).toBeGreaterThan(0);
   const archived=archives.map(([key,raw])=>({key,value:JSON.parse(raw)})).find(x=>x.value.syncDisk===JSON.stringify(original));
   expect(archived).toBeDefined();
   expect(archived!.value.recordedOwner).toBe(original.owner);
   if(unknown)expect(archived!.key).toContain(':unknown:');
   else expect(archived!.key).toContain(':owner:'+a.userId+':');
   const originalQueue=JSON.parse(archived!.value.syncCurrent);
   expect(originalQueue.outbox).toEqual(outbox);expect(originalQueue.failedEvents).toEqual(failedEvents);
   const learner=require('../src/lesson/learningStore') as typeof import('../src/lesson/learningStore');
   expect(learner.getLearningState().xpByDay).toEqual({});
   expect(learner.getLearningState().drafts).toEqual({});
  });
 }finally{globalThis.fetch=oldFetch;}
},60000);

type SyncModule=typeof import('../src/sync/syncEngine');
const LEARN='cutit_rn_learning_v1';
const DEVICE='cutit_rn_device_settings';
function oldLedger(owner:string|null){
 const at=new Date().toISOString(),day=at.slice(0,10);
 const outbox:SyncEvent[]=[{type:'xp.add',clientEventId:randomUUID(),at,day,amount:7,source:'fixture'}];
 const failedEvents:SyncEvent[]=[{type:'attempt.add',clientEventId:randomUUID(),at,attempt:{skill:'drill',correct:false,at}}];
 return {owner,ownerKind:owner?'guest':undefined,freshUnowned:!owner||undefined,outbox,failedEvents,
  shadow:{profile:{onboarded:false,level:1,goal:null,nativeLang:'en',dialect:'north'},
   preferences:{voiceId:'north',speed:1,dialect:'north',correctionLevel:'gentle',persona:'be_cu_tit',uiLanguage:'vi'},
   srs:{},activity:{},consents:[],attemptCursor:null},
  progressShadow:{xpByDay:{},lessons:{},testedOut:[],badges:[],frozenDays:[],goalDays:[],scalars:'[0,0,10]'},
  lastSyncAt:null};
}
async function realUsers(creds:Map<string,string>){
 const {createAuthSession}=require('@vietlearning/api-client/session') as typeof import('@vietlearning/api-client/session');
 const {configureGateway,request}=require('@vietlearning/api-client') as typeof import('@vietlearning/api-client');
 const {SyncResponseSchema}=require('@vietlearning/contracts/api') as typeof import('@vietlearning/contracts/api');
 mockSession=createAuthSession({storage:{get:async k=>creds.get(k)??null,set:async(k,v)=>{creds.set(k,v);},remove:async k=>{creds.delete(k);}},baseUrl:()=>BASE!,locks:null});
 configureGateway({baseUrl:BASE!,timeoutMs:10000});
 const username='archive'+randomUUID().replace(/-/g,'').slice(0,9),password='Fixture-'+randomUUID()+'-a1!';
 await mockSession.register(username,password);
 const b=(await mockSession.info())!;
 const at=new Date().toISOString(),day=at.slice(0,10);
 // B has genuine independent server progress, not a fabricated snapshot.
 await request('/v1/sync',{schema:SyncResponseSchema,body:{events:[{type:'xp.add',at,day,amount:5,source:'fixture',clientEventId:randomUUID()}]},getToken:()=>mockSession.getAccountToken(b.userId)});
 await mockSession.logout();await mockSession.getToken();const a=(await mockSession.info())!;
 return {a,b,username,password,day};
}
function seedOld(owner:string|null,day:string,nonempty=false){
 const original=oldLedger(owner);
 const learner={xpByDay:nonempty?{[day]:37}:{},studySecondsByDay:{},lessonsByDay:{},lessons:{},testedOut:{},badges:[],badgeMeta:{},knownAt:{},toneWeek:null,
  lessonsDone:0,drafts:nonempty?{u1:{fixture:'opaque former draft'}}:{},freezes:0,frozenDays:[],mistakes:nonempty?[{key:'old-owner-mistake',at:new Date().toISOString()}]:[],attempts:[],toneStats:{},srs:{}};
 mockValues.set(SYNC,JSON.stringify(original));mockValues.set(LEARN,JSON.stringify(learner));
 return {original,learner};
}
function setupTest(){
 mockValues.clear();trace.length=0;mockFail='none';
 (globalThis as unknown as {fetch:typeof loopbackFetch}).fetch=loopbackFetch;
 return new Map<string,string>();
}
function teardownTest(){globalThis.fetch=oldFetch;mockFail='none';}
guardedTest.each(['archive-noop','archive-throw'] as const)('archive %s rejects before actual credential change; old exact raw bytes remain',async mode=>{
 const creds=setupTest();
 try{
  await jest.isolateModulesAsync(async()=>{
   const {a,b,username,password,day}=await realUsers(creds);
   const {original,learner}=seedOld(a.userId,day,true);
   const sync=require('../src/sync/syncEngine') as SyncModule;
   await sync.needsLocalChoice();
   mockFail=mode;let signInCalls=0;
   await expect(sync.signInKeepingLocal(async()=>{signInCalls++;return mockSession.login(username,password);},'merge')).rejects.toMatchObject({kind:'sync-pending'});
   expect(signInCalls).toBe(0);expect((await mockSession.info())?.userId).toBe(a.userId);
   expect(mockValues.get(SYNC)).toBe(JSON.stringify(original));expect(mockValues.get(LEARN)).toBe(JSON.stringify(learner));
   expect(trace.filter(t=>t.userId===b.userId)).toHaveLength(1); // only B's own initial real seed
  });
 }finally{teardownTest();}
},60000);
guardedTest('interruption after credential switch retains exact archive and restart pulls only B authoritative data',async()=>{
 const creds=setupTest();
 let selected:{a:string;b:string;day:string;oldRaw:string;oldLearning:string}|undefined;
 try{
  await jest.isolateModulesAsync(async()=>{
   const {a,b,username,password,day}=await realUsers(creds);
   const {original,learner}=seedOld(a.userId,day,true);
   selected={a:a.userId,b:b.userId,day,oldRaw:JSON.stringify(original),oldLearning:JSON.stringify(learner)};
   const sync=require('../src/sync/syncEngine') as SyncModule;
   await sync.needsLocalChoice();
   await sync.signInKeepingLocal(async()=>{const result=await mockSession.login(username,password);mockFail='learning-throw';return result;},'merge');
   expect((await mockSession.info())?.userId).toBe(b.userId);
   expect(JSON.parse(mockValues.get(SYNC)!)).toMatchObject({owner:a.userId,outbox:original.outbox,failedEvents:original.failedEvents,handover:{how:'quarantine'}});
   expect(mockValues.get(LEARN)).toBe(JSON.stringify(learner));
   expect(trace.filter(t=>t.userId===b.userId)).toHaveLength(1);
   expect([...mockValues.values()].some(v=>v.includes(original.outbox[0].clientEventId)&&v.includes('learningDisk'))).toBe(true);
  });
  mockFail='none';
  await jest.isolateModulesAsync(async()=>{
   const {createAuthSession}=require('@vietlearning/api-client/session') as typeof import('@vietlearning/api-client/session');
   const {configureGateway}=require('@vietlearning/api-client') as typeof import('@vietlearning/api-client');
   mockSession=createAuthSession({storage:{get:async k=>creds.get(k)??null,set:async(k,v)=>{creds.set(k,v);},remove:async k=>{creds.delete(k);}},baseUrl:()=>BASE!,locks:null});
   configureGateway({baseUrl:BASE!,timeoutMs:10000});
   const sync=require('../src/sync/syncEngine') as SyncModule;
   expect(await sync.flush({pull:true})).toBe(true);
   const final=JSON.parse(mockValues.get(SYNC)!);
   expect(final).toMatchObject({owner:selected!.b,outbox:[],failedEvents:[]});
   const publicState=(require('../src/lesson/learningStore') as typeof import('../src/lesson/learningStore')).getLearningState();
   expect(publicState.xpByDay).toEqual({[selected!.day]:5});
   expect(publicState.mistakes).toEqual([]);expect(publicState.drafts).toEqual({});
   const archives=[...mockValues.entries()].filter(([k])=>k.startsWith('cutit_rn_sync_retained_v1:')).map(([,v])=>JSON.parse(v));
   expect(archives.some(x=>x.syncDisk===selected!.oldRaw&&x.learningDisk===selected!.oldLearning)).toBe(true);
  });
 }finally{teardownTest();}
},60000);
guardedTest('same guest registration keeps exact queue; actual same-owner ACK removes only original acknowledged id',async()=>{
 const creds=setupTest();
 try{
  await jest.isolateModulesAsync(async()=>{
   const {a,day}=await realUsers(creds);
   const {original}=seedOld(a.userId,day);
   const sync=require('../src/sync/syncEngine') as SyncModule;
   await sync.needsLocalChoice();
   await sync.signInKeepingLocal(()=>mockSession.register('upgraded'+randomUUID().replace(/-/g,'').slice(0,8),'Fixture-'+randomUUID()+'-a1!'),'merge');
   const same=(await mockSession.info())!;
   expect(same.userId).toBe(a.userId);expect(same.kind).toBe('account');
   expect(JSON.parse(mockValues.get(SYNC)!)).toMatchObject({owner:a.userId,outbox:original.outbox,failedEvents:original.failedEvents});
   expect(await sync.flush({pull:true})).toBe(true);
   expect(JSON.parse(mockValues.get(SYNC)!)).toMatchObject({owner:a.userId,outbox:[],failedEvents:original.failedEvents});
   expect(trace.some(t=>t.userId===a.userId&&t.accepted?.includes(original.outbox[0].clientEventId))).toBe(true);
   await sync.flush({pull:true});
   expect(trace.filter(t=>t.userId===a.userId&&t.ids.includes(original.outbox[0].clientEventId))).toHaveLength(1);
   expect(trace.filter(t=>t.userId===a.userId).at(-1)?.xp?.[day]).toBe(7);
  });
 }finally{teardownTest();}
},60000);
guardedTest('direct different-owner recovery/replace uses same archive gate, never uploads old queue',async()=>{
 const creds=setupTest();
 try{
  await jest.isolateModulesAsync(async()=>{
   const {a,b,username,password,day}=await realUsers(creds);
   const {original,learner}=seedOld(a.userId,day,true);
   const sync=require('../src/sync/syncEngine') as SyncModule;
   await sync.pullAndReplace(()=>mockSession.login(username,password));
   expect(JSON.parse(mockValues.get(SYNC)!)).toMatchObject({owner:b.userId,outbox:[],failedEvents:[]});
   const archive=[...mockValues.entries()].filter(([k])=>k.startsWith('cutit_rn_sync_retained_v1:')).map(([,v])=>JSON.parse(v));
   expect(archive.some(x=>x.syncDisk===JSON.stringify(original)&&x.learningDisk===JSON.stringify(learner))).toBe(true);
   const publicState=(require('../src/lesson/learningStore') as typeof import('../src/lesson/learningStore')).getLearningState();
   expect(publicState.xpByDay).toEqual({[day]:5});expect(publicState.mistakes).toEqual([]);expect(publicState.drafts).toEqual({});
   expect(trace.filter(t=>t.userId===b.userId).some(t=>t.ids.includes(original.outbox[0].clientEventId))).toBe(false);
  });
 }finally{teardownTest();}
},60000);

guardedTest.each([
 {label:'nonpristine',progress:true,fail:false},
 {label:'pristine',progress:false,fail:false},
 {label:'nonpristine archive write failure',progress:true,fail:true},
])('direct clean-queue replacement $label preserves only necessary exact archive',async({progress,fail})=>{
 const creds=setupTest();
 try{
  await jest.isolateModulesAsync(async()=>{
   const {a,b,username,password,day}=await realUsers(creds);
   const {learner}=seedOld(a.userId,day,progress);
   const original={...oldLedger(a.userId),outbox:[],failedEvents:[]};
   mockValues.set(SYNC,JSON.stringify(original));
   const sync=require('../src/sync/syncEngine') as SyncModule;
   let signed=0;
   if(fail){
    mockFail='archive-noop';
    await expect(sync.pullAndReplace(async()=>{signed++;return mockSession.login(username,password);})).rejects.toMatchObject({kind:'sync-pending'});
    expect(signed).toBe(0);expect((await mockSession.info())?.userId).toBe(a.userId);
    expect(mockValues.get(SYNC)).toBe(JSON.stringify(original));expect(mockValues.get(LEARN)).toBe(JSON.stringify(learner));
    return;
   }
   await sync.pullAndReplace(async()=>{signed++;return mockSession.login(username,password);});
   expect(signed).toBe(1);
   const archives=[...mockValues.entries()].filter(([k])=>k.startsWith('cutit_rn_sync_retained_v1:')).map(([,v])=>JSON.parse(v));
   if(progress)expect(archives.some(x=>x.syncDisk===JSON.stringify(original)&&x.learningDisk===JSON.stringify(learner))).toBe(true);
   else expect(archives).toHaveLength(0);
   const publicState=(require('../src/lesson/learningStore') as typeof import('../src/lesson/learningStore')).getLearningState();
   expect(publicState.xpByDay).toEqual({[day]:5});expect(publicState.mistakes).toEqual([]);expect(publicState.drafts).toEqual({});
   expect(JSON.parse(mockValues.get(SYNC)!)).toMatchObject({owner:b.userId,outbox:[],failedEvents:[]});
  });
 }finally{teardownTest();}
},60000);
