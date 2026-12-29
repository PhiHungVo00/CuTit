import { request as httpRequest } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import type { AuthSession } from '@vietlearning/api-client/session';
import type { SyncEvent } from '@vietlearning/contracts/api';

const BASE=process.env.RN_CONTENT_TEST_GATEWAY;
const SYNC='cutit_rn_sync_v1';
const mockValues=new Map<string,string>();
let mockFail:'none'|'archive-noop'|'archive-throw'|'learning-throw'|'learning-noop'='none';
let mockConsentNoop:'none'|'all'|'next'|'retire'='none';let mockRetireId:string|undefined;const mockDeviceWriteAttempts:string[]=[];
const mockDevice:Record<string,unknown>={persona:'be_cu_tit',correctionLevel:'gentle',uiLanguage:'vi',dailyGoal:10};
let mockSession:AuthSession;
jest.mock('@react-native-async-storage/async-storage',()=>({__esModule:true,default:{
 getItem:async(k:string)=>mockValues.get(k)??null,
 setItem:async(k:string,v:string)=>{
  if(k.startsWith('cutit_rn_sync_retained_v1:')&&mockFail==='archive-noop')return;
  if(k.startsWith('cutit_rn_sync_retained_v1:')&&mockFail==='archive-throw')throw Error('fixture archive write failure');
  if(k==='cutit_rn_learning_v1'&&mockFail==='learning-throw')throw Error('fixture public reset interruption');
  if(k==='cutit_rn_learning_v1'&&mockFail==='learning-noop')return;
  if(k==='cutit_rn_device_settings'){
   mockDeviceWriteAttempts.push(v);
   if(mockConsentNoop==='all')return;
   if(mockConsentNoop==='next'){mockConsentNoop='none';return;}
   if(mockConsentNoop==='retire'&&mockRetireId&&!JSON.parse(v).consentIntents?.some((x:{event?:{clientEventId?:string}})=>x.event?.clientEventId===mockRetireId))return;
  }
  mockValues.set(k,v);
 },
 removeItem:async(k:string)=>mockValues.delete(k),
}}));
jest.mock('react-native',()=>({AppState:{currentState:'active',addEventListener:()=>({remove(){}})},Platform:{OS:'android'},NativeModules:{}}));
jest.mock('../src/auth/session',()=>({get session(){return mockSession;},onAccountLocked:()=>()=>{}}));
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
const trace:{status:number;ids:string[];userId?:string;xp?:Record<string,number>;attempts?:unknown[];accepted?:string[];events?:SyncEvent[];consents?:{key:string;version:string}[]}[]=[];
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
       xp:parsed.snapshot?.xp?.byDay,attempts:parsed.snapshot?.attempts,accepted:parsed.accepted,events,consents:parsed.snapshot?.consents});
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
 mockValues.clear();trace.length=0;mockFail='none';mockConsentNoop='none';mockRetireId=undefined;mockDeviceWriteAttempts.length=0;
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
 mockValues.clear();trace.length=0;mockFail='none';mockConsentNoop='none';mockRetireId=undefined;mockDeviceWriteAttempts.length=0;
 (globalThis as unknown as {fetch:typeof loopbackFetch}).fetch=loopbackFetch;
 return new Map<string,string>();
}
function teardownTest(){globalThis.fetch=oldFetch;mockFail='none';mockConsentNoop='none';mockRetireId=undefined;}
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


guardedTest.each([true,false])('real cross-owner handover preserves both public disk/current views, old opaque drafts, scoped A/B envelopes and exact queue (mismatch=%s)',async mismatch=>{
 const creds=setupTest();
 try{
  await jest.isolateModulesAsync(async()=>{
   const {a,b,username,password,day}=await realUsers(creds);
   const legacy=seedOld(a.userId,day,true);
   const learner=require('../src/lesson/learningStore') as typeof import('../src/lesson/learningStore');
   const {getCourse}=require('../src/lesson/contentData') as typeof import('../src/lesson/contentData');
   const {startSession}=require('../src/lesson/lessonSession') as typeof import('../src/lesson/lessonSession');
   const {observeLessonDraftOwner}=require('../src/lesson/lessonDraftOwner') as typeof import('../src/lesson/lessonDraftOwner');
   const settings=require('../src/more/deviceSettings') as typeof import('../src/more/deviceSettings');
   const scopeForOwner=()=>new Promise<{scope:import('../src/lesson/lessonDraftOwner').LessonDraftOwner;stop:()=>void}>(resolve=>{
    const stop=observeLessonDraftOwner(value=>{if(value?.ownerId)resolve({scope:value,stop});},false);
   });
   await learner.waitForLearningHydration();await settings.readDeviceSettings();
   const A=await scopeForOwner();let B:Awaited<ReturnType<typeof scopeForOwner>>|undefined;
   try{
    expect(A.scope.ownerId).toBe(a.userId);
    const lesson=getCourse().units.flatMap(u=>u.lessons).find(l=>l.exercises.length>0)!;
    const draft=startSession(lesson.exercises);
    await expect(learner.persistRankedDraft(lesson.id,draft,A.scope)).resolves.toBe(true);
    const persisted=JSON.parse(mockValues.get(LEARN)!);
    const privateA=persisted.ownedLessonDrafts.owners[a.userId];
    expect(privateA.drafts).toBeDefined();expect(persisted.drafts).toEqual(legacy.learner.drafts);
    expect(persisted.xpByDay).toEqual({[day]:37});
    // A real store write acknowledges but storage retains older valid public progress.
    const currentXp=mismatch?39:37;
    if(mismatch){
      mockFail='learning-noop';
      await learner.applySyncedLearningState(current=>({...current,xpByDay:{[day]:currentXp}}));
      mockFail='none';
    }
    expect(learner.getLearningState().xpByDay).toEqual({[day]:currentXp});
    expect(JSON.parse(mockValues.get(LEARN)!).xpByDay).toEqual({[day]:37});
    // A's most recent sync fingerprint genuinely matches hydrated public state,
    // but must not make its different persisted view an owner-verified archive.
    const canonical=(value:unknown)=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)
      ?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x<y?-1:x>y?1:0)):v);
    const ownerStateFingerprint=createHash('sha256').update(canonical([
      learner.getLearningState(),settings.getDeviceSettings(),{dialect:'north',voiceId:'north',speed:1},
    ])).digest('hex');
    const syncRaw=JSON.stringify({...legacy.original,ownerStateFingerprint});
    mockValues.set(SYNC,syncRaw);
    const sync=require('../src/sync/syncEngine') as SyncModule;
    await sync.pullAndReplace(()=>mockSession.login(username,password));
    expect((await mockSession.info())?.userId).toBe(b.userId);expect(A.scope.current()).toBe(false);
    B=await scopeForOwner();expect(B.scope.ownerId).toBe(b.userId);
    const archived=[...mockValues.entries()].filter(([key])=>key.startsWith('cutit_rn_sync_retained_v1:'))
     .map(([key,raw])=>({key,value:JSON.parse(raw)})).find(x=>x.value.syncDisk===syncRaw)!;
    expect(archived).toBeDefined();
    if(mismatch){expect(archived.key).toContain(':unknown:');expect(archived.value.verifiedSource).toBeNull();}
    else {expect(archived.key).toContain(':owner:'+a.userId+':');expect(archived.value.verifiedSource).toEqual({userId:a.userId,kind:'guest'});}
    const publicDisk=JSON.parse(archived.value.learningDisk);const publicCurrent=JSON.parse(archived.value.learningCurrent);
    expect(publicDisk.xpByDay).toEqual({[day]:37});expect(publicCurrent.xpByDay).toEqual({[day]:currentXp});
    expect(publicDisk).not.toHaveProperty('ownedLessonDrafts');expect(publicDisk).not.toHaveProperty('drafts');
    expect(publicCurrent).not.toHaveProperty('ownedLessonDrafts');expect(publicCurrent.drafts).toEqual({});
    expect(learner.getLearningState().xpByDay).toEqual({[day]:5});
    expect(await learner.loadLessonDraft(lesson.id,B.scope)).toBeUndefined();
    const after=JSON.parse(mockValues.get(LEARN)!);
    expect(after.drafts).toEqual(persisted.drafts);expect(after.ownedLessonDrafts.owners[a.userId]).toEqual(privateA);
    await expect(learner.persistRankedDraft(lesson.id,draft,B.scope)).resolves.toBe(true);
    const both=mockValues.get(LEARN)!;expect(JSON.parse(both).ownedLessonDrafts.owners[a.userId]).toEqual(privateA);
    expect(JSON.parse(both).ownedLessonDrafts.owners[b.userId]).toBeDefined();
    await expect(learner.persistRankedDraft(lesson.id,draft,A.scope)).resolves.toBe(false);expect(mockValues.get(LEARN)).toBe(both);
    expect(trace.filter(t=>t.userId===b.userId).some(t=>t.ids.includes(legacy.original.outbox[0].clientEventId))).toBe(false);
   }finally{A.stop();B?.stop();}
  });
 }finally{teardownTest();}
},60000);


guardedTest('actual Gateway durable explicit consent rejects grant no-op, retries exact ACK retirement and records authenticated revoke without sending older proof',async()=>{
 const creds=setupTest();
 try{
  let selectedId:string,olderId:string|undefined,revokeId:string|undefined;
  await jest.isolateModulesAsync(async()=>{
   const {a}=await realUsers(creds);selectedId=a.userId;
   const sync=require('../src/sync/syncEngine') as SyncModule;
   const device=require('../src/more/deviceSettings') as typeof import('../src/more/deviceSettings');
   await sync.flush({pull:true});await device.readDeviceSettings();
   const firstDisk=mockValues.get(DEVICE),firstIntents=device.getDurableConsentIntents();
   mockConsentNoop='all';
   await expect(device.updateDeviceSettings({voiceConsent:true})).rejects.toThrow('device_storage_readback');
   expect(device.getDeviceSettings().voiceConsent).toBe(false);expect(device.getDurableConsentIntents()).toEqual(firstIntents);expect(mockValues.get(DEVICE)).toBe(firstDisk);
   mockConsentNoop='none';await sync.flush({pull:true});
   expect(trace.filter(t=>t.userId===selectedId).flatMap(t=>t.events??[]).filter(e=>e.type==='consent.grant')).toHaveLength(0);
   await device.updateDeviceSettings({voiceConsent:true});
   const firstGrant=device.getDurableConsentIntents().find(x=>x.event.type==='consent.grant')!;
   expect(firstGrant.ownerId).toBe(selectedId);expect(firstGrant.event).toMatchObject({type:'consent.grant',key:'voice',version:'4'});
   mockRetireId=firstGrant.event.clientEventId;mockConsentNoop='retire';
   await sync.flush({pull:true});
   expect(device.getDurableConsentIntents()).toContainEqual(firstGrant);
   expect(JSON.parse(mockValues.get(DEVICE)!).consentIntents).toContainEqual(firstGrant);
   expect(trace.some(t=>t.userId===selectedId&&t.accepted?.includes(firstGrant.event.clientEventId))).toBe(true);
   mockConsentNoop='none';await sync.flush({pull:true});
   expect(device.getDurableConsentIntents()).not.toContainEqual(firstGrant);
   expect(trace.filter(t=>t.userId===selectedId).flatMap(t=>t.events??[]).filter(e=>e.type==='consent.grant').every(e=>e.clientEventId===firstGrant.event.clientEventId)).toBe(true);
   // One-shot no-op revocation must retry the very same owner/event payload, not mint a new UUID/time.
   const n=mockDeviceWriteAttempts.length;mockConsentNoop='next';
   await device.updateDeviceSettings({voiceConsent:false});
   const exactAttempts=mockDeviceWriteAttempts.slice(n);
   expect(exactAttempts).toHaveLength(2);expect(exactAttempts[0]).toBe(exactAttempts[1]);
   await sync.flush({pull:true});expect(trace.filter(t=>t.userId===selectedId).at(-1)?.consents).not.toContainEqual(expect.objectContaining({key:'voice'}));
   // Persist an older explicit grant without delivering it, then let the actual
   // revoke device write no-op twice. Exact withdrawal may be retained in the
   // same-owner sync outbox, but UI must report failure rather than a fake success.
   await device.updateDeviceSettings({voiceConsent:true});
   const older=device.getDurableConsentIntents().find(x=>x.event.type==='consent.grant')!;olderId=older.event.clientEventId;
   const before=mockDeviceWriteAttempts.length;mockConsentNoop='all';
   await expect(device.updateDeviceSettings({voiceConsent:false})).rejects.toThrow('device_storage_readback');
   const tries=mockDeviceWriteAttempts.slice(before);
   expect(tries).toHaveLength(2);expect(tries[0]).toBe(tries[1]);
   const revoke=JSON.parse(tries[0]).consentIntents.find((x:{event:{type:string}})=>x.event.type==='consent.revoke');
   revokeId=revoke.event.clientEventId;
   expect(revoke.ownerId).toBe(selectedId);expect(device.getDeviceSettings().voiceConsent).toBe(false);
   expect(JSON.parse(mockValues.get(SYNC)!).outbox).toContainEqual(revoke.event);
   expect(JSON.parse(mockValues.get(DEVICE)!).consentIntents).toContainEqual(older);
   sync.stopAccountSync();mockConsentNoop='none';
  });
  // Reopen using the same REAL synthetic authenticated owner and persisted stores.
  await jest.isolateModulesAsync(async()=>{
   const {configureGateway}=require('@vietlearning/api-client') as typeof import('@vietlearning/api-client');configureGateway({baseUrl:BASE!,timeoutMs:10000});
   const sync=require('../src/sync/syncEngine') as SyncModule;
   const device=require('../src/more/deviceSettings') as typeof import('../src/more/deviceSettings');
   await device.readDeviceSettings();expect(device.getDeviceSettings().voiceConsent).toBe(false);
   await sync.flush({pull:true});
   expect(trace.filter(t=>t.userId===selectedId).flatMap(t=>t.events??[]).some(e=>e.clientEventId===olderId)).toBe(false);
   expect(trace.filter(t=>t.userId===selectedId).flatMap(t=>t.events??[]).some(e=>e.type==='consent.revoke'&&e.clientEventId===revokeId)).toBe(true);
   expect(trace.filter(t=>t.userId===selectedId).at(-1)?.consents).not.toContainEqual(expect.objectContaining({key:'voice'}));
   expect(device.getDeviceSettings().voiceConsent).toBe(false);sync.stopAccountSync();
  });
 }finally{teardownTest();}
},60000);
