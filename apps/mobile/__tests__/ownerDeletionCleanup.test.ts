import {request as httpRequest} from 'node:http';
import {createAuthSession, AUTH_STORAGE_KEY} from '@vietlearning/api-client/session';
import {prepareOwnerDeletion,confirmAndClearOwnerDeletion,resumeOwnerDeletionCleanup,markOwnerCredentialCleared,markOwnerLearningCleanup,hasConfirmedOwnerDeletionPending} from '../src/auth/ownerDeletionCleanup';
import {ownerDeletionKey,readOwnerDeletionMarker,unblockCleanedOwner} from '../src/auth/ownerDeletionMarker';
import {socialOutboxKey,socialOutboxStore} from '../src/friends/socialOutboxStore';
import {feedbackDraftKey,readFeedbackDraft,saveFeedbackDraft} from '../src/more/feedbackDraftStore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {digest,TARGETS} from '../src/migration/legacyMap';
import {runLegacyBootstrap,type LegacyBridge} from '../src/migration/legacyBootstrap';
import {clearConfirmedLegacyArchive} from '../src/migration/legacyArchiveCleanup';
import {retainHandover} from '../src/sync/handoverQuarantine';
import {clearConfirmedRetainedHandoverOwner} from '../src/sync/handoverQuarantineCleanup';

const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const cid='33333333-3333-4333-8333-333333333333',id='44444444-4444-4444-8444-444444444444';
let mockSecureOwner:string|null=a;
const mockValues=new Map<string,string>();
let mockNoDeleteKey:string|undefined;
let mockNoWriteKey:string|undefined;
const mockReceipts=new Map<string,{ownerId:string;phase:'prepared'|'confirmed'|'finished'}>();
const mockClears:string[]=[];
const mockLegacyRead=jest.fn<Promise<unknown>,[]>(async()=>({status:'complete',ownerId:a,retainedChatHistory:true,retainedFeedbackDraft:true,retainedUnownedSocialCount:2}));
const mockPrepare=jest.fn(async(ownerId:string,op:string)=>{
 if(mockSecureOwner!==ownerId)throw Error('wrong secure owner');
 const previous=mockReceipts.get(op);
 if(previous){if(previous.ownerId!==ownerId)throw Error('wrong receipt owner');return;}
 mockReceipts.set(op,{ownerId,phase:'prepared'});
});
const mockConfirm=jest.fn(async(ownerId:string,op:string)=>{
 const r=mockReceipts.get(op);
 if(mockSecureOwner!==ownerId||r?.ownerId!==ownerId)throw Error('wrong secure owner/receipt');
 if(r.phase==='prepared')r.phase='confirmed';
});
const mockFinish=jest.fn(async(ownerId:string,op:string)=>{
 const r=mockReceipts.get(op);
 if(r?.ownerId!==ownerId||r.phase==='prepared')throw Error('unconfirmed receipt');
 if(r.phase==='finished')return;
 r.phase='finished';mockClears.push(ownerId);
});
jest.mock('react-native',()=>({Platform:{OS:'android'},NativeModules:{CuTitLegacyMigration:{read:()=>mockLegacyRead()},CuTitOutboxMedia:{
 prepareOutboxOwnerDeletion:(...args:[string,string])=>mockPrepare(...args),
 confirmOutboxOwnerDeletion:(...args:[string,string])=>mockConfirm(...args),
 finishOutboxOwnerDeletion:(...args:[string,string])=>mockFinish(...args),
}}}));
jest.mock('@react-native-async-storage/async-storage',()=>({__esModule:true,default:{
 getItem:async(k:string)=>mockValues.get(k)??null,
 setItem:async(k:string,v:string)=>{if(k!==mockNoWriteKey)mockValues.set(k,v);},
 removeItem:async(k:string)=>{if(k!==mockNoDeleteKey)mockValues.delete(k);},
 getAllKeys:async()=>[...mockValues.keys()],
}}));
const owner=(userId:string)=>({userId,kind:'guest' as const});
const ctx=(userId:string)=>({...owner(userId),reason:'deleted' as const,deleteAt:null});
const draft=(name:string)=>({kind:'bug' as const,body:'Synthetic own feedback '+name});
async function seed(userId:string){
 await socialOutboxStore.put(userId,{cid,clientMsgId:id,kind:'text',body:'Synthetic owner queue',status:'pending',attempts:0,createdAt:1});
 await saveFeedbackDraft(userId,draft(userId===a?'A':'B'));
}
const marker=(ownerId:string)=>readOwnerDeletionMarker(AsyncStorage,ownerId);
beforeEach(async()=>{
 jest.clearAllMocks();mockValues.clear();mockNoDeleteKey=undefined;mockNoWriteKey=undefined;mockReceipts.clear();mockClears.length=0;mockSecureOwner=a;
 unblockCleanedOwner(a);unblockCleanedOwner(b);
 await seed(a);await seed(b);
 // Unknown original data left exactly as-is; cleanup never reads these keys.
 mockValues.set('becutit.feedback.draft','unowned-fixture-draft');
 mockValues.set('becutit.social.outbox','unowned-fixture-queue');
});

async function retainedFixture(ownerId:string|null){
 return retainHandover({version:1,recordedOwner:ownerId,verifiedSource:ownerId?{userId:ownerId,kind:'guest'}:null,
  syncDisk:JSON.stringify({owner:ownerId,outbox:['fixture'],failedEvents:['fixture']}),
  syncCurrent:JSON.stringify({owner:ownerId,outbox:['fixture'],failedEvents:['fixture']}),
  learningDisk:'{"fixture":"old learner bytes"}',learningCurrent:'{"fixture":"old learner bytes"}',deviceCurrent:'{}'});
}
test('only exact confirmed owner archive may be erased; no-op delete keeps cleanup unresolved, B/unknown retained',async()=>{
 const own=await retainedFixture(a),other=await retainedFixture(b),unknown=await retainedFixture(null);
 const otherBytes=mockValues.get(other),unknownBytes=mockValues.get(unknown);
 await prepareOwnerDeletion(owner(a));
 const prepared=(await marker(a))!;
 await expect(clearConfirmedRetainedHandoverOwner(prepared)).rejects.toThrow('owner-retention-deletion-unverified');
 expect(mockValues.has(own)).toBe(true);
 mockNoDeleteKey=own;
 await expect(confirmAndClearOwnerDeletion(ctx(a))).rejects.toThrow('owner-retention-deletion-unverified');
 expect(await marker(a)).toMatchObject({phase:'confirmed'});
 expect((await marker(a))?.privateCleared).toBeUndefined();
 expect(mockValues.has(own)).toBe(true);expect(mockValues.get(other)).toBe(otherBytes);expect(mockValues.get(unknown)).toBe(unknownBytes);
 mockNoDeleteKey=undefined;
 await resumeOwnerDeletionCleanup();
 expect((await marker(a))?.privateCleared).toBe(true);
 expect(mockValues.has(own)).toBe(false);expect(mockValues.get(other)).toBe(otherBytes);expect(mockValues.get(unknown)).toBe(unknownBytes);
});
test('PREPARED receipt never cleans, never blocks normal own data, and startup does not confirm it',async()=>{
 await prepareOwnerDeletion(owner(a));const m=await marker(a);
 expect(m).toMatchObject({ownerId:a,phase:'prepared'});
 expect(mockReceipts.get(m!.operationId)?.phase).toBe('prepared');
 expect(await readFeedbackDraft(a)).toMatchObject(draft('A'));expect(await socialOutboxStore.list(a)).toHaveLength(1);
 await resumeOwnerDeletionCleanup();expect(mockConfirm).not.toHaveBeenCalled();expect(mockFinish).not.toHaveBeenCalled();
 expect(mockValues.get('becutit.social.outbox')).toBe('unowned-fixture-queue');
});

test('confirmed exact receipt clears only A; marker waits for proven credential and learner completion',async()=>{
 await prepareOwnerDeletion(owner(a));const op=(await marker(a))!.operationId;
 await confirmAndClearOwnerDeletion(ctx(a));
 expect(mockLegacyRead).not.toHaveBeenCalled();expect(mockPrepare).toHaveBeenCalledWith(a,op);expect(mockConfirm).toHaveBeenCalledWith(a,op);expect(mockClears).toEqual([a]);
 expect(mockValues.has(feedbackDraftKey(a))).toBe(false);expect(mockValues.has(socialOutboxKey(a))).toBe(false);
 expect(await marker(a)).toMatchObject({phase:'confirmed',privateCleared:true});
 await expect(readFeedbackDraft(a)).rejects.toThrow('owner-deletion-cleanup-pending');
 expect(await readFeedbackDraft(b)).toMatchObject(draft('B'));expect(await socialOutboxStore.list(b)).toHaveLength(1);
 await markOwnerLearningCleanup(a);expect(await hasConfirmedOwnerDeletionPending()).toBe(true);
 mockSecureOwner=null;await markOwnerCredentialCleared(a);
 expect(await marker(a)).toBeNull();expect(await hasConfirmedOwnerDeletionPending()).toBe(false);
 expect(mockValues.get('becutit.feedback.draft')).toBe('unowned-fixture-draft');expect(mockValues.get('becutit.social.outbox')).toBe('unowned-fixture-queue');
});

test('confirmed native receipt survives lost finish after auth gone, exact A retry only',async()=>{
 await prepareOwnerDeletion(owner(a));mockFinish.mockRejectedValueOnce(Error('disk busy'));
 await expect(confirmAndClearOwnerDeletion(ctx(a))).rejects.toThrow('disk busy');
 expect((await marker(a))?.phase).toBe('confirmed');expect(mockValues.has(socialOutboxKey(a))).toBe(true);
 await expect(socialOutboxStore.list(a)).rejects.toThrow('owner-deletion-cleanup-pending');
 mockSecureOwner=b;await markOwnerCredentialCleared(a);await markOwnerLearningCleanup(a);
 await resumeOwnerDeletionCleanup();expect(mockClears).toEqual([a]);expect(await marker(a)).toBeNull();
 expect(await socialOutboxStore.list(b)).toHaveLength(1);expect(await readFeedbackDraft(b)).toMatchObject(draft('B'));
});

test('receipt confirmation failure preserves bytes blocked even after removal; never re-confirm with B',async()=>{
 await prepareOwnerDeletion(owner(a));mockConfirm.mockRejectedValueOnce(Error('native confirm failed'));
 await expect(confirmAndClearOwnerDeletion(ctx(a))).rejects.toThrow('native confirm failed');
 const before=mockValues.get(socialOutboxKey(a)),beforeDraft=mockValues.get(feedbackDraftKey(a));
 mockSecureOwner=b;await markOwnerCredentialCleared(a);await markOwnerLearningCleanup(a);
 await expect(resumeOwnerDeletionCleanup()).rejects.toThrow('owner-deletion-cleanup-pending');
 expect(mockConfirm).toHaveBeenCalledTimes(1);expect(mockClears).toEqual([]);
 expect(mockValues.get(socialOutboxKey(a))).toBe(before);expect(mockValues.get(feedbackDraftKey(a))).toBe(beforeDraft);
 expect(await hasConfirmedOwnerDeletionPending()).toBe(true);await expect(readFeedbackDraft(a)).rejects.toThrow('owner-deletion-cleanup-pending');
 expect(await readFeedbackDraft(b)).toMatchObject(draft('B'));
});
test('remote acknowledged owner without preflight prepares and confirms actual exact receipt; wrong receipt cannot clear B',async()=>{
 await confirmAndClearOwnerDeletion({...ctx(a),reason:'remote-deleted'});
 expect(mockClears).toEqual([a]);expect(mockConfirm).toHaveBeenCalledTimes(1);
 mockSecureOwner=b;await markOwnerCredentialCleared(a);await markOwnerLearningCleanup(a);
 expect(await socialOutboxStore.list(b)).toHaveLength(1);
 expect(mockValues.get('becutit.social.outbox')).toBe('unowned-fixture-queue');
});
test('unknown/corrupt marker cannot clear any arbitrary owner',async()=>{
 mockValues.set(ownerDeletionKey(a),JSON.stringify({version:1,ownerId:b,operationId:cid,phase:'confirmed',kind:'guest',nativeRequired:true}));
 const bytes=mockValues.get(socialOutboxKey(a));
 await expect(resumeOwnerDeletionCleanup()).rejects.toThrow('owner-deletion-cleanup-pending');
 expect(mockClears).toEqual([]);expect(mockValues.get(socialOutboxKey(a))).toBe(bytes);
 expect(await socialOutboxStore.list(b)).toHaveLength(1);
});

const base=process.env.RN_CONTENT_TEST_GATEWAY;
const originalFetch=globalThis.fetch;
// Use a real local HTTP transport for the shared createAuthSession; no provider or
// production server. The native receipt fixture is tested in actual Kotlin/JUnit separately.
function loopbackFetch(url:string|URL,init?:RequestInit):Promise<Response>{
 if(!base||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base)||new URL(String(url)).origin!==base)throw Error('isolated Gateway only');
 const payload=typeof init?.body==='string'?init.body:undefined;
 return new Promise((resolve,reject)=>{
  const q=httpRequest(String(url),{method:init?.method??'GET',headers:{...(init?.headers as Record<string,string>|undefined),...(payload?{'Content-Length':String(Buffer.byteLength(payload))}:{})}},res=>{
   const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('end',()=>{
    const text=Buffer.concat(chunks).toString('utf8'),status=res.statusCode??500;
    resolve({ok:status>=200&&status<300,status,json:async()=>JSON.parse(text),text:async()=>text} as Response);
   });
  });q.on('error',reject);q.end(payload);
 });
}
(base?test:test.skip)('actual synthetic Gateway guest deletion ACK drives shared hook and only exact owner native receipt',async()=>{
 (globalThis as unknown as {fetch:typeof loopbackFetch}).fetch=loopbackFetch;
 const auth=new Map<string,string>();let deletedId:string|undefined;
 try{
  const s=createAuthSession({storage:{
   get:async k=>auth.get(k)??null,set:async(k,v)=>{auth.set(k,v);},remove:async k=>{auth.delete(k);mockSecureOwner=null;},
  },baseUrl:()=>base!,locks:null});
  await s.getToken();const selected=await s.info();if(!selected)throw Error('real synthetic guest not established');
  deletedId=selected.userId;mockSecureOwner=selected.userId;await seed(selected.userId);
  const ownArchive=await retainedFixture(selected.userId),otherArchive=await retainedFixture(b),unknownArchive=await retainedFixture(null);
  const otherArchiveBytes=mockValues.get(otherArchive),unknownArchiveBytes=mockValues.get(unknownArchive);
  const oldRefresh=JSON.parse(auth.get(AUTH_STORAGE_KEY)!).refreshToken as string;
  const outboxBefore=mockValues.get(socialOutboxKey(b));const confirmation=jest.fn(confirmAndClearOwnerDeletion);
  s.onConfirmedOwnerDeletion(confirmation);
  await prepareOwnerDeletion(selected);
  const result=await s.deleteAccount('now',selected);
  expect(result).toEqual({deleteAt:null});expect(confirmation).toHaveBeenCalledWith({...owner(selected.userId),reason:'deleted',deleteAt:null});
  expect(mockClears).toEqual([selected.userId]);expect(auth.has(AUTH_STORAGE_KEY)).toBe(false);
  expect(mockValues.has(ownArchive)).toBe(false);
  expect(mockValues.get(otherArchive)).toBe(otherArchiveBytes);
  expect(mockValues.get(unknownArchive)).toBe(unknownArchiveBytes);
  await markOwnerCredentialCleared(selected.userId);await markOwnerLearningCleanup(selected.userId);
  expect(await marker(selected.userId)).toBeNull();expect(mockValues.get(socialOutboxKey(b))).toBe(outboxBefore);
  const res=await loopbackFetch(base+'/v1/auth/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refreshToken:oldRefresh})});
  expect(res.status).toBe(401); // actual deleted synthetic account no longer authenticates
 }finally{
  globalThis.fetch=originalFetch;
  if(deletedId)unblockCleanedOwner(deletedId);
 }
},30000);

(base?test:test.skip)('real server ACK clears both exact owner quarantine and scoped drafts; durable write retry never clears B or opaque data',async()=>{
 (globalThis as unknown as {fetch:typeof loopbackFetch}).fetch=loopbackFetch;
 const learningKey='cutit_rn_learning_v1';
 try{
  await jest.isolateModulesAsync(async()=>{
   const local=require('../src/auth/ownerDeletionCleanup') as typeof import('../src/auth/ownerDeletionCleanup');
   const markers=require('../src/auth/ownerDeletionMarker') as typeof import('../src/auth/ownerDeletionMarker');
   const sessionForFixture=()=>{
    const auth=new Map<string,string>();
    const s=createAuthSession({storage:{get:async k=>auth.get(k)??null,set:async(k,v)=>{auth.set(k,v);},remove:async k=>{auth.delete(k);mockSecureOwner=null;}},baseUrl:()=>base!,locks:null});
    return {s,auth};
   };
   const fixtureA=sessionForFixture(),fixtureB=sessionForFixture();
   await fixtureA.s.getToken();await fixtureB.s.getToken();
   const selected=(await fixtureA.s.info())!,other=(await fixtureB.s.info())!;
   expect(selected.userId).not.toBe(other.userId);expect(selected.kind).toBe('guest');expect(other.kind).toBe('guest');
   mockSecureOwner=selected.userId;await seed(selected.userId);
   const ownArchive=await retainedFixture(selected.userId),otherArchive=await retainedFixture(other.userId),unknownArchive=await retainedFixture(null);
   const otherArchiveBytes=mockValues.get(otherArchive),unknownArchiveBytes=mockValues.get(unknownArchive);
   const {getCourse}=require('../src/lesson/contentData') as typeof import('../src/lesson/contentData');
   const {getContentVersion}=require('../src/content/source') as typeof import('../src/content/source');
   const {startSession}=require('../src/lesson/lessonSession') as typeof import('../src/lesson/lessonSession');
   const lesson=getCourse().units.flatMap(u=>u.lessons).find(l=>l.exercises.length>0)!;
   const version=getContentVersion(),draft={...startSession(lesson.exercises),contentVersion:version};
   const row=(userId:string)=>({version:1,ownerId:userId,kind:'guest',drafts:{[version+'/'+lesson.id]:draft},receipts:{}});
   const ownRow=row(selected.userId),otherRow=row(other.userId),opaque={unknownLegacy:{fixture:'never assigned to either actual synthetic account'}};
   const publicFields={xpByDay:{'2026-12-29':37},publicFixture:{preserve:['all','unknown','public','fields']}};
   const original=JSON.stringify({...publicFields,drafts:opaque,ownedLessonDrafts:{version:1,owners:{[selected.userId]:ownRow,[other.userId]:otherRow}}});
   mockValues.set(learningKey,original);
   const confirmed=jest.fn(local.confirmAndClearOwnerDeletion);fixtureA.s.onConfirmedOwnerDeletion(confirmed);
   await local.prepareOwnerDeletion(selected);
   // Server delete really succeeds, device initially acknowledges but does not
   // persist the exact owner's scoped-draft removal. Must report pending.
   mockNoWriteKey=learningKey;
   const result=await fixtureA.s.deleteAccount('now',selected);
   expect(result).toEqual({deleteAt:null,localCleanupPending:true});
   expect(confirmed).toHaveBeenCalledWith({...owner(selected.userId),reason:'deleted',deleteAt:null});
   expect(fixtureA.auth.has(AUTH_STORAGE_KEY)).toBe(false);
   expect(mockValues.has(ownArchive)).toBe(false);expect(mockValues.get(otherArchive)).toBe(otherArchiveBytes);expect(mockValues.get(unknownArchive)).toBe(unknownArchiveBytes);
   expect(mockValues.get(learningKey)).toBe(original);
   expect(await markers.readOwnerDeletionMarker(AsyncStorage,selected.userId)).toMatchObject({phase:'confirmed'});
   expect((await markers.readOwnerDeletionMarker(AsyncStorage,selected.userId))?.privateCleared).toBeUndefined();
   mockNoWriteKey=undefined;
   await local.resumeOwnerDeletionCleanup();
   const final=JSON.parse(mockValues.get(learningKey)!);
   expect(final.ownedLessonDrafts.owners[selected.userId]).toBeUndefined();
   expect(final.ownedLessonDrafts.owners[other.userId]).toEqual(otherRow);expect(final.drafts).toEqual(opaque);
   expect(mockValues.get(learningKey)).toBe(JSON.stringify({...publicFields,drafts:opaque,ownedLessonDrafts:{version:1,owners:{[other.userId]:otherRow}}}));
   expect((await markers.readOwnerDeletionMarker(AsyncStorage,selected.userId))?.privateCleared).toBe(true);
   await local.markOwnerCredentialCleared(selected.userId);
   expect(await markers.readOwnerDeletionMarker(AsyncStorage,selected.userId)).toMatchObject({phase:'confirmed',privateCleared:true,credentialCleared:true});
   await local.markOwnerLearningCleanup(selected.userId);expect(await markers.readOwnerDeletionMarker(AsyncStorage,selected.userId)).toBeNull();
   expect(mockValues.get(otherArchive)).toBe(otherArchiveBytes);expect(mockValues.get(unknownArchive)).toBe(unknownArchiveBytes);
   expect(mockClears).toEqual([selected.userId]);
  });
 }finally{mockNoWriteKey=undefined;globalThis.fetch=originalFetch;}
},60000);

// Exact migration-copy proof. The journal is immutable and the native completed
// owner is NOT the current restored/other session. All source values below synthetic.
const migrationKey='cutit_rn_legacy_migration_v1',archivePrefix='cutit_rn_legacy_archive_v1:';
const sourceDigest='a'.repeat(64);
function seedArchive(ownerId=a,storedOwner=ownerId){
 const key=archivePrefix+ownerId;
 const raw=JSON.stringify({owner:storedOwner,sourceDigest,retained:['compatible-draft-source'],archive:{fixture:'synthetic owner-only evidence'}});
 const journal={version:1,ownerId,sourceDigest,mappedAt:1,phase:'complete',targets:{[key]:digest(raw),[TARGETS.sync]:digest('synthetic-original-sync')},noticeAcknowledged:true,
  unownedRetained:{chat:true,feedback:true,socialCount:2}};
 mockValues.set(key,raw);mockValues.set(migrationKey,JSON.stringify(journal));
 return {key,raw,journal};
}
test('confirmed owner cleanup deletes only exact immutable verified RN compatibility archive, leaves source and journal',async()=>{
 const {key,journal}=seedArchive(a);
 const otherKey=archivePrefix+b,otherRaw=JSON.stringify({owner:b,fixture:'other owner evidence'});
 mockValues.set(otherKey,otherRaw);
 const journalRaw=mockValues.get(migrationKey);
 await prepareOwnerDeletion(owner(a));expect(mockLegacyRead).not.toHaveBeenCalled();expect(mockValues.has(key)).toBe(true);
 await confirmAndClearOwnerDeletion(ctx(a));
 expect(mockLegacyRead).toHaveBeenCalledTimes(1);
 expect(mockValues.has(key)).toBe(false);expect(mockValues.get(otherKey)).toBe(otherRaw);
 expect(mockValues.get(migrationKey)).toBe(journalRaw);expect(JSON.parse(journalRaw!)).toEqual(journal);
 expect(mockValues.get('becutit.feedback.draft')).toBe('unowned-fixture-draft');
 expect(mockValues.get('becutit.social.outbox')).toBe('unowned-fixture-queue');
 mockSecureOwner=b;await markOwnerCredentialCleared(a);await markOwnerLearningCleanup(a);
 await resumeOwnerDeletionCleanup();expect(await marker(a)).toBeNull();expect(mockLegacyRead).toHaveBeenCalledTimes(1);
 // Actual entry bootstrap must still open after verified deletion, without
 // reimporting the now-absent archive or using another owner's current session.
 const bridge:LegacyBridge={read:async()=>await mockLegacyRead() as Awaited<ReturnType<LegacyBridge['read']>>,stageAuth:jest.fn(),complete:jest.fn()};
 expect(await runLegacyBootstrap(bridge,AsyncStorage)).toEqual({status:'ready'});
 expect(bridge.stageAuth).not.toHaveBeenCalled();expect(bridge.complete).not.toHaveBeenCalled();
 expect(mockValues.has(key)).toBe(false);expect(mockValues.get(migrationKey)).toBe(journalRaw);
});
test('confirmed deletion with count-only unknown draft metadata erases only compatible owner copy, not original or journal',async()=>{
 const {key,journal}=seedArchive(a);
 const originalKey='cutit:phien-do:v1:bai:u0al1',original='synthetic unknown A original';
 const raw=JSON.stringify({owner:a,sourceDigest,retained:['unowned-draft-original'],archive:{unownedRetained:{chat:true,feedback:true,socialCount:2,draftCount:2}}});
 mockValues.set(originalKey,original);mockValues.set(key,raw);
 const journalRaw=JSON.stringify({...journal,targets:{...journal.targets,[key]:digest(raw)},unownedRetained:{...journal.unownedRetained,draftCount:2}});
 mockValues.set(migrationKey,journalRaw);
 mockLegacyRead.mockResolvedValueOnce({status:'complete',ownerId:a,retainedChatHistory:true,retainedFeedbackDraft:true,retainedUnownedSocialCount:2,retainedUnownedDraftCount:2});
 await prepareOwnerDeletion(owner(a));await confirmAndClearOwnerDeletion(ctx(a));
 expect(mockValues.has(key)).toBe(false);expect(mockValues.get(originalKey)).toBe(original);
 expect(mockValues.get(migrationKey)).toBe(journalRaw);
});
test.each([
 ['stored archive owner differs',(x:ReturnType<typeof seedArchive>)=>seedArchive(a,b)],
 ['tampered raw target bytes',(x:ReturnType<typeof seedArchive>)=>mockValues.set(x.key,x.raw+' ')],
 ['journal owner differs',(x:ReturnType<typeof seedArchive>)=>mockValues.set(migrationKey,JSON.stringify({...x.journal,ownerId:b}))],
 ['journal phase not complete',(x:ReturnType<typeof seedArchive>)=>mockValues.set(migrationKey,JSON.stringify({...x.journal,phase:'verified'}))],
 ['journal missing mandatory sync target',(x:ReturnType<typeof seedArchive>)=>mockValues.set(migrationKey,JSON.stringify({...x.journal,targets:{[x.key]:digest(x.raw)}}))],
 ['journal includes other owner target',(x:ReturnType<typeof seedArchive>)=>mockValues.set(migrationKey,JSON.stringify({...x.journal,targets:{...x.journal.targets,[archivePrefix+b]:digest('other')}}))],
 ['journal source digest differs',(x:ReturnType<typeof seedArchive>)=>mockValues.set(migrationKey,JSON.stringify({...x.journal,sourceDigest:'b'.repeat(64)}))],
 ['native owner differs',()=>mockLegacyRead.mockResolvedValueOnce({status:'complete',ownerId:b})],
 ['native incomplete',()=>mockLegacyRead.mockResolvedValueOnce({status:'ready',ownerId:a,legacy:{fixture:'untrusted synthetic source'}})],
 ['native retention count differs',()=>mockLegacyRead.mockResolvedValueOnce({status:'complete',ownerId:a,retainedChatHistory:true,retainedFeedbackDraft:true,retainedUnownedSocialCount:3})],
 ['native unknown draft count differs',()=>mockLegacyRead.mockResolvedValueOnce({status:'complete',ownerId:a,retainedChatHistory:true,retainedFeedbackDraft:true,retainedUnownedSocialCount:2,retainedUnownedDraftCount:1})],
])('archive proof %s retains exact bytes and actual cleanup stays unresolved',async(_label,mutate)=>{
 const x=seedArchive(a);mutate(x);
 const before=mockValues.get(x.key),journalBefore=mockValues.get(migrationKey);
 mockValues.set(archivePrefix+b,'other-owner-fixture');
 await prepareOwnerDeletion(owner(a));
 await expect(confirmAndClearOwnerDeletion(ctx(a))).rejects.toThrow('owner-deletion-legacy-archive-unverified');
 expect(mockValues.get(x.key)).toBe(before);expect(mockValues.get(migrationKey)).toBe(journalBefore);
 expect(mockValues.get(archivePrefix+b)).toBe('other-owner-fixture');
 expect((await marker(a))?.privateCleared).toBeUndefined();expect(await hasConfirmedOwnerDeletionPending()).toBe(true);
 expect(mockValues.get('becutit.social.outbox')).toBe('unowned-fixture-queue');
});
test('native completed proof arrives late but archive bytes changed: do not remove changed copy',async()=>{
 const {key,raw}=seedArchive(a);
 mockLegacyRead.mockImplementationOnce(async()=>{
  mockValues.set(key,raw+' ');
  return {status:'complete',ownerId:a,retainedChatHistory:true,retainedFeedbackDraft:true,retainedUnownedSocialCount:2};
 });
 await prepareOwnerDeletion(owner(a));await expect(confirmAndClearOwnerDeletion(ctx(a))).rejects.toThrow('owner-deletion-legacy-archive-unverified');
 expect(mockValues.get(key)).toBe(raw+' ');
});
test('prepared owner receipt cannot erase archive even with valid complete migration proof',async()=>{
 const {key,raw}=seedArchive(a);await prepareOwnerDeletion(owner(a));
 await expect(clearConfirmedLegacyArchive((await marker(a))!)).rejects.toThrow('owner-deletion-legacy-archive-unverified');
 await resumeOwnerDeletionCleanup();
 expect(mockValues.get(key)).toBe(raw);expect(mockLegacyRead).not.toHaveBeenCalled();
});
