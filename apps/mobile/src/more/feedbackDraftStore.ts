/** Local feedback is never attributed to a different session or auto-sent. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { FEEDBACK_LIMITS, FeedbackKindSchema, type FeedbackKind } from '@vietlearning/contracts/api';
import { z } from 'zod';
import { assertOwnerNotDeleted } from '../auth/ownerDeletionMarker';

const ownerSchema=z.string().uuid();
const schema=z.object({
  version:z.literal(1), ownerId:ownerSchema, kind:FeedbackKindSchema,
  body:z.string().max(FEEDBACK_LIMITS.bodyMax),
  attempt:z.string().min(1).max(128).optional(),
}).strict();
export type FeedbackDraft=z.infer<typeof schema>;
export type FeedbackInput={kind:FeedbackKind;body:string};
export function feedbackDraftKey(ownerId:string):string {
  return 'cutit_rn_feedback_draft_v1:'+encodeURIComponent(ownerSchema.parse(ownerId));
}
const queues=new Map<string,Promise<unknown>>();
let sequence=0;
function queued<T>(ownerId:string, task:(key:string)=>Promise<T>):Promise<T> {
  const key=feedbackDraftKey(ownerId);
  const run=(queues.get(key)??Promise.resolve()).catch(()=>undefined).then(()=>task(key));
  queues.set(key,run);
  void run.finally(()=>{if(queues.get(key)===run)queues.delete(key);}).catch(()=>undefined);
  return run;
}
function parse(raw:string|null,ownerId:string):FeedbackDraft|null {
  if(raw===null)return null;
  const draft=schema.parse(JSON.parse(raw));
  if(draft.ownerId!==ownerId)throw new Error('feedback-draft-owner');
  return draft;
}
async function write(key:string,draft:FeedbackDraft) {
  const raw=JSON.stringify(schema.parse(draft));
  await AsyncStorage.setItem(key,raw);
  if(await AsyncStorage.getItem(key)!==raw)throw new Error('feedback-draft-not-persisted');
}
export function readFeedbackDraft(ownerId:string):Promise<FeedbackDraft|null>{
  return queued(ownerId,async key=>{await assertOwnerNotDeleted(AsyncStorage,ownerId);return parse(await AsyncStorage.getItem(key),ownerId);});
}
export function saveFeedbackDraft(ownerId:string,input:FeedbackInput):Promise<void>{
  return queued(ownerId,async key=>{
    await assertOwnerNotDeleted(AsyncStorage,ownerId);
    const old=parse(await AsyncStorage.getItem(key),ownerId);
    // Editing does not hide an unresolved identical submission. A genuinely different
    // draft is saved as a new unsent message; no request is triggered by a write.
    const attempt=old?.body===input.body&&old.kind===input.kind?old.attempt:undefined;
    if(!input.body&&!attempt){await AsyncStorage.removeItem(key);return;}
    await write(key,{version:1,ownerId,...input,attempt});
  });
}
/** Persist ambiguity before the first network byte. A retry still needs a user tap. */
export function beginFeedbackSend(ownerId:string,input:FeedbackInput):Promise<FeedbackDraft>{
  return queued(ownerId,async key=>{
    await assertOwnerNotDeleted(AsyncStorage,ownerId);
    const old=parse(await AsyncStorage.getItem(key),ownerId);
    if(old && (old.kind!==input.kind||old.body!==input.body))throw new Error('feedback-draft-changed');
    const draft:FeedbackDraft={version:1,ownerId,...input,attempt:`${Date.now()}-${++sequence}`};
    await write(key,draft);return draft;
  });
}
/** Clear only the exact acknowledged submission, never newer input or another owner. */
export function acknowledgeFeedbackSend(draft:FeedbackDraft):Promise<void>{
  return queued(draft.ownerId,async key=>{
    if(!draft.attempt)return;
    await assertOwnerNotDeleted(AsyncStorage,draft.ownerId);
    const now=parse(await AsyncStorage.getItem(key),draft.ownerId);
    if(now&&now.attempt===draft.attempt&&now.body===draft.body&&now.kind===draft.kind){
      await AsyncStorage.removeItem(key);
      if(await AsyncStorage.getItem(key)!==null)throw new Error('feedback-draft-not-cleared');
    }
  });
}
/** Used only by the explicit owner-verified local account deletion path. */
export function clearLocalFeedbackDraft(ownerId:string):Promise<void>{
  return queued(ownerId,async key=>{
    const old=parse(await AsyncStorage.getItem(key),ownerId);
    if(old)await AsyncStorage.removeItem(key);
    if(await AsyncStorage.getItem(key)!==null)throw new Error('feedback-draft-not-cleared');
  });
}
