import {request as httpRequest} from 'node:http';
import {randomUUID} from 'node:crypto';
import {createAuthSession,type AuthSession} from '@vietlearning/api-client/session';
import {configureGateway,request} from '@vietlearning/api-client';
import {DiligenceState,DILIGENCE_POLICY} from '@vietlearning/contracts/api/verifiedXp';
import { z } from 'zod';
import { getContentSource } from '../../../packages/content/src/source';
import {getCourse,findWord} from '../src/lesson/contentData';
import {getContentVersion,applyContent} from '../src/content/source';
import {observeLessonDraftOwner,type LessonDraftOwner} from '../src/lesson/lessonDraftOwner';
import {answerSession,startSession,type SessionState} from '../src/lesson/lessonSession';
import {
  waitForLearningHydration,loadLessonDraft,persistRankedDraft,persistLessonProofReceipt,
  listLessonProofReceipts,acknowledgeLessonProofReceipt,getLearningState,applySyncedLearningState,retryLearningSave,
  clearConfirmedOwnerDrafts,
} from '../src/lesson/learningStore';
import {writeOwnerDeletionMarker, type OwnerDeletionMarker} from '../src/auth/ownerDeletionMarker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {openLessonProof, type ProofRun} from '../src/lesson/verifiedProof';
import type {Release} from '../src/content/release';

let mockSession:AuthSession;
const mockValues=new Map<string,string>();
const mockLocked=new Set<()=>void>();
jest.mock('../src/auth/session',()=>({
 get session(){return mockSession;},
 onAccountLocked:(fn:()=>void)=>{mockLocked.add(fn);return()=>mockLocked.delete(fn);},
}));
jest.mock('@react-native-async-storage/async-storage',()=>({__esModule:true,default:{
 getItem:async(k:string)=>mockValues.get(k)??null,
 setItem:async(k:string,v:string)=>{mockValues.set(k,v);},removeItem:async(k:string)=>{mockValues.delete(k);},
}}));
jest.mock('../src/more/deviceSettings',()=>({getDeviceSettings:()=>({voiceConsent:false}),subscribeDeviceSettingsChanges:()=>()=>{}}));

const BASE=process.env.RN_CONTENT_TEST_GATEWAY;
const STORAGE='cutit_rn_learning_v1';
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const wait=async<T>(read:()=>T|undefined)=>{for(let n=0;n<3000;n++){const v=read();if(v!==undefined)return v;await new Promise(r=>setTimeout(r,10));}throw Error('fixture wait expired');};
const lesson=getCourse().units.filter(u=>u.id==='u1').flatMap(u=>u.lessons).find(l=>l.exercises.length>1&&l.exercises.some(r=>r.type==='meaning'||r.type==='listen'))!;
if(!lesson)throw Error('real objective lesson fixture missing');
const refs=lesson.exercises;
const answers=refs.map(ref=>{
 if(ref.type!=='meaning'&&ref.type!=='listen')return null;
 const word=findWord(ref.word)!;
 return ref.type==='meaning'&&ref.dir==='vi-en'?word.en:word.vi;
});
const oldUnknown={opaqueFixture:{legacy:'never re-label',queue:['retained bytes']}};
const originalFetch=globalThis.fetch;
let loseNextFinish=false;
const calls:{path:string;body?:unknown;status:number;response:unknown}[]=[];
async function loopbackFetch(url:string|URL,init?:RequestInit):Promise<Response>{
 if(!BASE||!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)||new URL(String(url)).origin!==BASE)throw Error('isolated Gateway only');
 const payload=typeof init?.body==='string'?init.body:undefined;
 const path=new URL(String(url)).pathname;
 return new Promise((resolve,reject)=>{
  const q=httpRequest(String(url),{method:init?.method??'GET',headers:{...(init?.headers as Record<string,string>|undefined),...(payload?{'Content-Length':String(Buffer.byteLength(payload))}:{})}},res=>{
   const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('end',()=>{
    const text=Buffer.concat(chunks).toString('utf8'),status=res.statusCode??500;
    // Log only ranked request bodies and status, never auth credentials.
    if(path.startsWith('/v1/diligence/xp'))calls.push({path,status,body:payload?JSON.parse(payload):undefined,response:text?JSON.parse(text):null});
    if(path==='/v1/diligence/xp/finish'&&loseNextFinish){loseNextFinish=false;reject(Error('synthetic lost ACK after actual Gateway response'));return;}
    resolve({ok:status>=200&&status<300,status,json:async()=>JSON.parse(text),text:async()=>text} as Response);
   });
  });q.on('error',reject);q.end(payload);
 });
}
function scope(){
 let current:LessonDraftOwner|undefined;
 const stop=observeLessonDraftOwner(v=>{current=v;},false);
 return {get:()=>current,stop,ready:()=>wait(()=>current)};
}
const runBody=()=> ({kind:'lesson' as const,target:lesson.id});
function open(owner:LessonDraftOwner, initial?:SessionState){
 const captured={state:initial??startSession(refs),run:undefined as ProofRun|undefined};
 const proof=openLessonProof({
  ranked:runBody(),dialect:'north',refs,scope:owner,lessonKey:lesson.id,resumed:Boolean(initial),saved:initial?.proofRun,
  priorReceipts:listLessonProofReceipts(lesson.id,owner),
  onRun:async run=>{
   captured.run=run;captured.state={...captured.state,proofRun:run,proofAnswers:captured.state.proofAnswers??[]};
   return persistRankedDraft(lesson.id,captured.state,owner);
  },
  persist:r=>persistLessonProofReceipt(r,owner),
  acknowledge:r=>acknowledgeLessonProofReceipt(r,owner),
 });
 return {proof,captured};
}
const tally=(endpoint:string)=>calls.filter(c=>c.path==='/v1/diligence/xp/'+endpoint);
const PASSWORD='Fixture-Local-only-123!';
async function newAccount(name:string){
 const suffix=randomUUID().replace(/-/g,'').slice(0,7);
 const handle=('rn'+name+suffix).toLowerCase();
 await mockSession.register(handle,PASSWORD);
 const who=await mockSession.info();if(!who||who.kind!=='account')throw Error('actual account required');
 const getToken=(rejected?:string)=>mockSession.getAccountToken(who.userId,rejected);
 const any=z.any();
 await request('/v1/friends/profile',{method:'PUT',schema:any,body:{displayName:'Fixture '+name},getToken});
 await request('/v1/chat/handle',{method:'PUT',schema:any,body:{handle},getToken});
 const choice=await request('/v1/diligence/xp/choice',{schema:DiligenceState,body:{share:true,revision:null,policy:DILIGENCE_POLICY},getToken});
 expect(choice?.mode).toBe('on');
 return {who,handle,getToken,revision:choice!.revision!};
}
(BASE?test:test.skip)('actual PGlite A→B, unknown draft retained, revision fence, lost ACK exact durable ticket and no replay',async()=>{
 let aScope:ReturnType<typeof scope>|undefined,bScope:ReturnType<typeof scope>|undefined,returnScope:ReturnType<typeof scope>|undefined;
 (globalThis as unknown as {fetch:typeof loopbackFetch}).fetch=loopbackFetch;
 const credentials=new Map<string,string>();
 mockSession=createAuthSession({storage:{get:async k=>credentials.get(k)??null,set:async(k,v)=>{credentials.set(k,v);},remove:async k=>{credentials.delete(k);}},baseUrl:()=>BASE!,locks:null});
 configureGateway({baseUrl:BASE!,timeoutMs:10000});
 mockValues.set(STORAGE,JSON.stringify({drafts:oldUnknown}));
 try{
  await waitForLearningHydration();
  const a=await newAccount('a');
  aScope=scope();const firstOwner=await aScope.ready();
  expect(firstOwner.ownerId).toBe(a.who.userId);
  expect(await loadLessonDraft('opaqueFixture',firstOwner)).toBeUndefined();
  const opened=open(firstOwner);await opened.proof.ready;
  const run=opened.captured.run!;expect(run.owner).toBe(a.who.userId);
  let first=opened.captured.state;
  const slot=answers.findIndex(x=>x!==null);
  while(first.pos<=slot){
   const entry=first.queue[first.pos];
   first=answerSession(first,{key:entry.key,correct:true,skipped:false});
  }
  const aDraft={...first,proofRun:run,proofAnswers:answers.slice(0,slot+1)};
  await expect(persistRankedDraft(lesson.id,aDraft,firstOwner)).resolves.toBe(true);
  // Real authentication transition: B can't access A's old queue, rank or receipt.
  await mockSession.logout();
  const b=await newAccount('b');
  expect(b.who.userId).not.toBe(a.who.userId);expect(firstOwner.current()).toBe(false);
  bScope=scope();const secondOwner=await bScope.ready();
  await applySyncedLearningState(current=>({...current,drafts:{[lesson.id]:{...aDraft,contentVersion:getContentVersion()}}}));
  expect(await loadLessonDraft(lesson.id,secondOwner)).toBeUndefined();
  expect(getLearningState().drafts).toEqual({});
  const startCount=tally('start').length,finishCount=tally('finish').length;
  const old=open(secondOwner,aDraft);await old.proof.ready;await old.proof.finish(answers);
  expect(tally('start')).toHaveLength(startCount);expect(tally('finish')).toHaveLength(finishCount);
  expect(await persistRankedDraft(lesson.id,aDraft,firstOwner)).toBe(false);
  const beforeForeign=mockValues.get(STORAGE);
  expect(await persistRankedDraft(lesson.id,aDraft,secondOwner)).toBe(false);
  expect(mockValues.get(STORAGE)).toBe(beforeForeign);
  expect(await loadLessonDraft(lesson.id,firstOwner)).toBeUndefined();
  const bDraft=startSession(refs);
  expect(await persistRankedDraft(lesson.id,bDraft,secondOwner)).toBe(true);
  // Real same-account login, A resumes the proven old run, B cannot use it.
  await mockSession.logout();await mockSession.login(a.handle,PASSWORD);
  returnScope=scope();const sameOwner=await returnScope.ready();
  expect((await loadLessonDraft(lesson.id,sameOwner))?.proofRun).toEqual(run);
  const resumed=open(sameOwner,(await loadLessonDraft(lesson.id,sameOwner))!);
  await resumed.proof.ready;expect(resumed.captured.run?.run).toBe(run.run);
  expect(tally('resume').at(-1)?.response).toEqual({run:run.run});
  loseNextFinish=true;
  await resumed.proof.finish(answers);
  const committed=await wait(()=>tally('finish').at(-1));
  expect(committed.status).toBe(200);expect((committed.response as {xp:number}).xp).toBeGreaterThan(10);
  await tick();expect(listLessonProofReceipts(lesson.id,sameOwner)).toHaveLength(1);
  const durable=listLessonProofReceipts(lesson.id,sameOwner)[0];
  const exactDisk=JSON.parse(mockValues.get(STORAGE)!);
  expect(exactDisk.ownedLessonDrafts.owners[a.who.userId].receipts[run.run]).toEqual(durable);
  const changed=[...durable.answers];changed[changed.findIndex(x=>x!==null)]=null;
  expect((await persistLessonProofReceipt({...durable,answers:changed},sameOwner))).toBe(false);
  // Crash/reopen semantics: original draft is still present; replay is DIRECT finish
  // of the exact receipt (not resume or a newly minted ranked run).
  const noNew=tally('start').length;
  const retry=open(sameOwner,(await loadLessonDraft(lesson.id,sameOwner))!);
  await retry.proof.ready;
  expect(tally('start')).toHaveLength(noNew);
  expect(tally('finish').at(-1)?.body).toEqual(committed.body);
  expect(tally('finish').at(-1)?.response).toEqual(committed.response);
  expect(listLessonProofReceipts(lesson.id,sameOwner)).toHaveLength(0);
  await retry.proof.finish(answers);expect(tally('start')).toHaveLength(noNew);
  // Exact real server revision invalidation. A new grant cannot resurrect A's old answers.
  const getToken=(rejected?:string)=>mockSession.getAccountToken(a.who.userId,rejected);
  const revoked=await request('/v1/diligence/xp/choice',{schema:DiligenceState,body:{share:false,revision:a.revision,policy:DILIGENCE_POLICY},getToken});
  const regranted=await request('/v1/diligence/xp/choice',{schema:DiligenceState,body:{share:true,revision:revoked!.revision,policy:DILIGENCE_POLICY},getToken});
  expect(regranted!.revision).not.toBe(a.revision);
  const beforeRevision=mockValues.get(STORAGE);
  expect(await persistRankedDraft(lesson.id,{...aDraft,proofRun:{...run,revision:regranted!.revision!}},sameOwner)).toBe(false);
  expect(mockValues.get(STORAGE)).toBe(beforeRevision);
  const stale=open(sameOwner,aDraft);await stale.proof.ready;await stale.proof.finish(answers);
  expect(tally('start')).toHaveLength(noNew);
  // Content revision event terminates old scope even if later content rolls back.
  const oldVersion=getContentVersion();
  const replacement={manifest:{version:oldVersion+1,units:{}},bundle:JSON.parse(JSON.stringify(getContentSource()))} as Release;
  applyContent(replacement);expect(sameOwner.current()).toBe(false);
  applyContent(null);expect(sameOwner.current()).toBe(false);
  expect(await persistRankedDraft(lesson.id,aDraft,sameOwner)).toBe(false);
  await retryLearningSave();expect(JSON.parse(mockValues.get(STORAGE)!).drafts).toEqual(oldUnknown);
  // Real synthetic A deletion ACK authorizes only the exact owner's new envelope.
  mockSession.onConfirmedOwnerDeletion(async ctx=>{
   const marker:OwnerDeletionMarker={version:1,ownerId:ctx.userId,kind:ctx.kind,operationId:randomUUID(),phase:'confirmed',nativeRequired:false};
   await writeOwnerDeletionMarker(AsyncStorage,marker);
   await clearConfirmedOwnerDrafts(marker);
  });
  await expect(mockSession.deleteAccount('now',a.who)).resolves.toMatchObject({deleteAt:null});
  const final=JSON.parse(mockValues.get(STORAGE)!);
  expect(final.ownedLessonDrafts.owners[a.who.userId]).toBeUndefined();
  expect(final.ownedLessonDrafts.owners[b.who.userId].drafts[oldVersion+'/'+lesson.id]).toMatchObject(bDraft);
  expect(final.drafts).toEqual(oldUnknown);
 }finally{
  aScope?.stop();bScope?.stop();returnScope?.stop();applyContent(null);globalThis.fetch=originalFetch;
 }
},60000);
