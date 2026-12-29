/** Ranked proof is bound to the mounted owner, curriculum and exact run.
 * A local lesson can finish without rank; a lost ACK never authorizes a fresh ticket. */
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { request } from '@vietlearning/api-client';
import { DiligenceResult as ToneResult, DiligenceReady, DiligenceRun as PairRun, DiligenceResult as PairResult } from '@vietlearning/contracts/api/diligence';
import { DiligenceState, DiligenceRun, DiligenceFinish, DiligenceResult } from '@vietlearning/contracts/api/verifiedXp';
import { isDiligenceQuestion } from '../../../../packages/content/src/course/diligence';
import { verifiedXpDigest } from '../../../../packages/content/src/course/verifiedXp';
import { getContentSource } from '../../../../packages/content/src/source';
import type { Dialect } from '../audio/playSample';
import { session } from '../auth/session';
import { getDeviceSettings, subscribeDeviceSettingsChanges } from '../more/deviceSettings';
import type { PcmResult } from '../record/usePcmRecorder';
import type { ExerciseRef } from './contentData';
import type { LessonDraftOwner } from './lessonDraftOwner';

export type VerifiedAnswer = string | number[] | string[] | null | undefined;
export type Ranked = { kind: 'lesson' | 'test'; target: string };
export type ProofRun = Ranked & { run:string; at:number; revision:string; owner:string;
  dialect:Dialect; contentVersion:number; contentHash:string };
type SubmitAnswer = string | number[] | { story:string[] } | null;
export type ProofReceipt = {lessonKey:string;run:ProofRun;answers:SubmitAnswer[]};
type SpeechSlot = {run:string;slot:number};

const RUN_REUSE_MS = 29 * 24 * 3_600_000;
const MAX_TONE_BYTES = 100_000;
const WAIT_TONE_MS = 1800;
const hashText = (canonical:string)=>bytesToHex(sha256(utf8ToBytes(canonical)));
const speechAllowed=()=>getDeviceSettings().voiceConsent===true;
const isGraded=(ref:ExerciseRef)=>ref.type!=='teach'&&ref.type!=='trace';
const isIndexes=(a:VerifiedAnswer):a is number[]=>Array.isArray(a)&&(a as unknown[]).every(x=>typeof x==='number');

export function submitAnswers(refs:readonly ExerciseRef[],first:readonly VerifiedAnswer[]):SubmitAnswer[]{
  return refs.flatMap<SubmitAnswer>((ref,i)=>{
    if(!isGraded(ref))return [];
    // A provider's voice/tone result is never a fabricated selected answer.
    if(ref.type==='speak'||ref.type==='tone')return [null];
    const a=first[i];
    if(ref.type==='story')return [Array.isArray(a)&&(a as unknown[]).every(x=>typeof x==='string')?{story:a as string[]}:null];
    return [typeof a==='string'||isIndexes(a)?a:null];
  });
}
export const objectiveDigest=(refs:readonly ExerciseRef[],dialect:Dialect,data=getContentSource())=>
  verifiedXpDigest(refs.filter(isDiligenceQuestion),dialect,data,hashText);

type ProofOptions={
  ranked:Ranked; dialect:Dialect; refs:readonly ExerciseRef[];
  lessonKey:string; scope:LessonDraftOwner; resumed:boolean; saved?:ProofRun;
  priorReceipts:readonly ProofReceipt[];
  onRun(run:ProofRun):Promise<boolean>;
  persist(receipt:ProofReceipt):Promise<boolean>;
  acknowledge(receipt:ProofReceipt):Promise<void>;
};

function eligible(scope:LessonDraftOwner):scope is LessonDraftOwner & {ownerId:string;kind:'account'}{
  return scope.current()&&!scope.signal.aborted&&scope.kind==='account'&&Boolean(scope.ownerId)&&!session.blockedReason();
}
function ownerToken(scope:LessonDraftOwner, extra?:()=>boolean) {
  return async (rejected?:string)=>{
    if(!eligible(scope)||extra&&!extra())throw Error('proof-owner-changed');
    const current=await session.info();
    if(!eligible(scope)||current?.kind!=='account'||current.userId!==scope.ownerId||extra&&!extra())throw Error('proof-owner-changed');
    const token=await session.getAccountToken(scope.ownerId,rejected);
    if(!eligible(scope)||extra&&!extra())throw Error('proof-owner-changed');
    return token;
  };
}
function matches(run:ProofRun,expected:Omit<ProofRun,'run'|'at'>):boolean{
  const age=Date.now()-run.at;
  return run.owner===expected.owner&&run.contentVersion===expected.contentVersion&&run.revision===expected.revision&&
    run.kind===expected.kind&&run.target===expected.target&&run.dialect===expected.dialect&&run.contentHash===expected.contentHash&&
    Number.isFinite(age)&&age>=0&&age<RUN_REUSE_MS;
}
async function deliver(receipt:ProofReceipt,opts:ProofOptions){
  const scope=opts.scope;
  if(!eligible(scope))return;
  const body=DiligenceFinish.safeParse({run:receipt.run.run,answers:receipt.answers});
  if(!body.success)return;
  // No start/resume/new run here. The server finish is idempotent on this exact
  // ticket, including when the original HTTP response was lost after commit.
  try{
    if(!await opts.persist(receipt)||!eligible(scope))return;
    await request('/v1/diligence/xp/finish',{schema:DiligenceResult,body:body.data,signal:scope.signal,getToken:ownerToken(scope)});
    if(eligible(scope))await opts.acknowledge(receipt);
  }catch{/* keep the durable intent opaque for an explicit same-owner retry */}
}

async function openVerifiedXp(opts:ProofOptions){
  const {scope,refs,ranked,dialect,saved,resumed}=opts;
  if(!eligible(scope))return null;
  const data=getContentSource();
  const live=()=>eligible(scope)&&getContentSource()===data;
  const state=await request('/v1/diligence/xp',{schema:DiligenceState,signal:scope.signal,getToken:ownerToken(scope)});
  if(!live()||state?.mode!=='on'||!state.revision)return null;
  const contentHash=await verifiedXpDigest(refs,dialect,data,hashText);
  if(!live())return null;
  const expected={...ranked,dialect,revision:state.revision,owner:scope.ownerId,contentVersion:scope.contentVersion,contentHash};
  // Retry old *completed intents* directly and only on their exact durable
  // ticket. A null resume can mean completed, not permission to replay.
  for(const old of opts.priorReceipts){
    if(!live())return null;
    if(old.lessonKey===opts.lessonKey&&matches(old.run,expected))await deliver(old,opts);
  }
  if(!live())return null;
  const begin={...ranked,dialect,revision:state.revision,contentHash};
  let run:ProofRun;
  if(resumed||saved){
    if(!saved||!matches(saved,expected)||opts.priorReceipts.some(x=>x.run.run===saved.run))return null;
    // A missing/expired/completed ticket or a Gateway without /resume fails
    // closed. Old answers never earn XP by opening another ticket.
    const ticket=await request('/v1/diligence/xp/resume',{schema:DiligenceRun,body:{...begin,run:saved.run},signal:scope.signal,getToken:ownerToken(scope)});
    if(!live()||ticket?.run!==saved.run)return null;
    run=saved;
  }else{
    const ticket=await request('/v1/diligence/xp/start',{schema:DiligenceRun,body:begin,signal:scope.signal,getToken:ownerToken(scope)});
    if(!ticket||!live())return null;
    run={...expected,run:ticket.run,at:Date.now()};
  }
  if(!await opts.onRun(run)||!live())return null;
  const graded=refs.filter(isGraded),toneSlots=new Set<number>(),pending=new Set<Promise<unknown>>();
  return {
    speak(slot:number):SpeechSlot|undefined{
      return live()&&speechAllowed()&&graded[slot]?.type==='speak'?{run:run.run,slot}:undefined;
    },
    tone(slot:number,clip:Pick<PcmResult,'path'|'bytes'>){
      if(!live()||!speechAllowed()||toneSlots.has(slot)||graded[slot]?.type!=='tone'||clip.bytes>MAX_TONE_BYTES)return;
      toneSlots.add(slot);
      const revoked=new AbortController();
      const abort=()=>revoked.abort();
      scope.signal.addEventListener('abort',abort,{once:true});
      const stop=subscribeDeviceSettingsChanges(()=>{if(!speechAllowed())abort();});
      const body=new FormData();
      body.append('run',run.run);
      body.append('slot',String(slot));
      body.append('audio',{uri:`file://${clip.path}`,name:'tone.wav',type:'audio/wav'});
      const upload=request('/v1/diligence/tone',{schema:ToneResult,body,signal:revoked.signal,
        getToken:ownerToken(scope,()=>speechAllowed()&&!revoked.signal.aborted)}).catch(()=>undefined).finally(()=>{
          stop();scope.signal.removeEventListener('abort',abort);pending.delete(upload);
        });
      pending.add(upload);
    },
    async finish(first:readonly VerifiedAnswer[]){
      let timer:ReturnType<typeof setTimeout>|undefined;
      await Promise.race([Promise.allSettled([...pending]),new Promise(resolve=>{timer=setTimeout(resolve,WAIT_TONE_MS);})]);
      clearTimeout(timer);
      if(!live())return;
      const receipt={lessonKey:opts.lessonKey,run,answers:submitAnswers(refs,first)};
      const body=DiligenceFinish.safeParse({run:run.run,answers:receipt.answers});
      if(!body.success||!await opts.persist(receipt)||!live())return;
      // The UI completes after the intent is durable, not after a remote ACK.
      // If the process dies now, the exact stored run is retried on reopening.
      void deliver(receipt,opts);
    }
  };
}

/** Fresh lesson only: partial/foreign old answers may never be attributed to
 * a new daily-pair day ticket. No backfill or fresh replay after a lost ACK. */
async function openDiligence(opts:ProofOptions){
  const {scope,ranked,dialect,refs}=opts;
  if(opts.resumed||opts.saved||ranked.kind!=='lesson'||!eligible(scope))return null;
  const slots=refs.flatMap((ref,slot)=>isDiligenceQuestion(ref)?[slot]:[]);
  if(!slots.length)return null;
  const source=getContentSource(), live=()=>eligible(scope)&&getContentSource()===source;
  const ready=await request('/v1/diligence',{schema:DiligenceReady,signal:scope.signal,getToken:ownerToken(scope)});
  if(!live()||!ready.active)return null;
  const contentHash=await objectiveDigest(refs,dialect,source);
  if(!live())return null;
  const ticket=await request('/v1/diligence/start',{schema:PairRun,body:{target:ranked.target,dialect,contentHash},signal:scope.signal,getToken:ownerToken(scope)});
  if(!ticket||!live())return null;
  return async(first:readonly VerifiedAnswer[])=>{
    if(!live())return;
    const answers=slots.map(i=>first[i]);
    if(answers.every((a):a is string|number[]=>typeof a==='string'||isIndexes(a)))
      await request('/v1/diligence/finish',{schema:PairResult,body:{...ticket,answers},signal:scope.signal,getToken:ownerToken(scope)});
  };
}
export function openLessonProof(opts:ProofOptions){
  const xp=openVerifiedXp(opts).catch(()=>null),streak=openDiligence(opts).catch(()=>null);
  let active:Awaited<typeof xp>=null;
  const ready=Promise.all([xp,streak]).then(([value])=>{active=value;});
  let submitted:Promise<void>|undefined;
  return {
    ready,
    speak:(slot:number)=>active?.speak(slot),
    tone:(slot:number,clip:Pick<PcmResult,'path'|'bytes'>)=>active?.tone(slot,clip),
    finish(first:readonly VerifiedAnswer[]){
      const answers=JSON.parse(JSON.stringify(Array.from(first,a=>a??null))) as VerifiedAnswer[];
      return (submitted??=ready.then(async()=>{
        if(!eligible(opts.scope))return;
        await active?.finish(answers);
        void streak.then(send=>send?.(answers)).catch(()=>undefined);
      }).catch(()=>undefined));
    }
  };
}
export type LessonProof=ReturnType<typeof openLessonProof>;
