/**
 * Explicit/remote SERVER-CONFIRMED deletion only. Prepared receipts do not
 * authorize deletion. Native confirmed receipt stays exact owner+operation after
 * auth removal, and never addresses original Capacitor/unowned data.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import type { ConfirmedOwnerDeletion } from '@vietlearning/api-client/session';
import { socialOutboxStore } from '../friends/socialOutboxStore';
import { clearConfirmedLegacyArchive } from '../migration/legacyArchiveCleanup';
import { clearConfirmedRetainedHandoverOwner } from '../sync/handoverQuarantineCleanup';
import { clearConfirmedOwnerDrafts } from '../lesson/learningStore';
import { clearLocalFeedbackDraft } from '../more/feedbackDraftStore';
import {
 OWNER_DELETION_PREFIX,ownerDeletionKey,readOwnerDeletionMarker,writeOwnerDeletionMarker,
 blockConfirmedOwner,unblockCleanedOwner,type OwnerDeletionMarker,
} from './ownerDeletionMarker';

type Owner=Pick<ConfirmedOwnerDeletion,'userId'|'kind'>;
interface NativeReceipt{
 prepareOutboxOwnerDeletion(owner:string,operation:string):Promise<void>;
 confirmOutboxOwnerDeletion(owner:string,operation:string):Promise<void>;
 finishOutboxOwnerDeletion(owner:string,operation:string):Promise<void>;
}
function nativeReceipt():NativeReceipt|undefined{
 const n=NativeModules.CuTitOutboxMedia as Partial<NativeReceipt>|undefined;
 if(n&&typeof n.prepareOutboxOwnerDeletion==='function'&&typeof n.confirmOutboxOwnerDeletion==='function'&&typeof n.finishOutboxOwnerDeletion==='function')
  return n as NativeReceipt;
 return undefined;
}
function operationId(){
 const bytes=new Uint8Array(16);
 if(globalThis.crypto?.getRandomValues)globalThis.crypto.getRandomValues(bytes);
 else for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);
 bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const h=Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
 return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const chains=new Map<string,Promise<unknown>>();
function serial<T>(ownerId:string,task:()=>Promise<T>):Promise<T>{
 if(!uuid.test(ownerId))return Promise.reject(new Error('owner-deletion-owner-unverified'));
 const next=(chains.get(ownerId)??Promise.resolve()).catch(()=>undefined).then(task);
 chains.set(ownerId,next);void next.finally(()=>{if(chains.get(ownerId)===next)chains.delete(ownerId);}).catch(()=>undefined);
 return next;
}
async function draftMarker(owner:Owner):Promise<OwnerDeletionMarker>{
 const prior=await readOwnerDeletionMarker(AsyncStorage,owner.userId);
 if(prior){
  if(prior.kind!==owner.kind)throw new Error('owner-deletion-owner-mismatch');
  return prior;
 }
 // Android must prove native directory cleanup even if no current ledger rows.
 // Other platforms without native managed refs can clear owner-only text.
 const nativeRequired=Platform.OS==='android'||Boolean(nativeReceipt())||await socialOutboxStore.hasManagedMedia(owner.userId);
 return {version:1,ownerId:owner.userId,kind:owner.kind,operationId:operationId(),phase:'prepared',nativeRequired};
}
async function completeIfReady(marker:OwnerDeletionMarker){
 if(!marker.privateCleared||!marker.learningCleared||!marker.credentialCleared){await writeOwnerDeletionMarker(AsyncStorage,marker);return;}
 const key=ownerDeletionKey(marker.ownerId);
 await AsyncStorage.removeItem(key);
 if(await AsyncStorage.getItem(key)!==null)throw new Error('owner-deletion-marker-not-cleared');
 unblockCleanedOwner(marker.ownerId);
}
async function finishPrivate(marker:OwnerDeletionMarker){
 if(marker.phase!=='confirmed')throw new Error('owner-deletion-not-confirmed');
 if(marker.privateCleared){await completeIfReady(marker);return;}
 // Nothing else runs if native has not durably confirmed the exact receipt.
 if(marker.nativeRequired){
  const native=nativeReceipt();if(!native)throw new Error('owner-deletion-media-unavailable');
  await native.finishOutboxOwnerDeletion(marker.ownerId,marker.operationId);
 }
 // Exact scoped private stores, no broad localStorage/legacy source deletion.
 await socialOutboxStore.clearOwner(marker.ownerId);
 await clearLocalFeedbackDraft(marker.ownerId);
 await clearConfirmedLegacyArchive(marker);
 await clearConfirmedRetainedHandoverOwner(marker);
 await clearConfirmedOwnerDrafts(marker);
 await completeIfReady({...marker,privateCleared:true});
}
/** Explicit request preflight, while native still knows exact secure owner.
 * May fail before network; a PREPARED marker never clears bytes on retry.
 */
export function prepareOwnerDeletion(owner:Owner):Promise<void>{
 return serial(owner.userId,async()=>{
  const marker=await draftMarker(owner);
  if(marker.phase==='confirmed')throw new Error('owner-deletion-cleanup-pending');
  await writeOwnerDeletionMarker(AsyncStorage,marker);
  if(marker.nativeRequired){
   const native=nativeReceipt();if(!native)throw new Error('owner-deletion-media-unavailable');
   await native.prepareOutboxOwnerDeletion(marker.ownerId,marker.operationId);
  }
 });
}
/** Registered only on trusted shared actual ACK/explicit account_deleted hook. */
export function confirmAndClearOwnerDeletion(ctx:ConfirmedOwnerDeletion):Promise<void>{
 if(!uuid.test(ctx.userId)||!['guest','account'].includes(ctx.kind)||!['deleted','remote-deleted'].includes(ctx.reason))
  return Promise.reject(new Error('owner-deletion-confirmation-invalid'));
 blockConfirmedOwner(ctx.userId);
 return serial(ctx.userId,async()=>{
  const prior=await draftMarker(ctx);
  const marker:OwnerDeletionMarker={...prior,phase:'confirmed'};
  // Durable confirmation FIRST so a native failure remains visible/blocked.
  await writeOwnerDeletionMarker(AsyncStorage,marker);
  if(marker.nativeRequired&&!marker.privateCleared){
   const native=nativeReceipt();if(!native)throw new Error('owner-deletion-media-unavailable');
   // Remote deletion has no prior local request. prepare is non-deleting and
   // idempotent; native still verifies exact current secure owner.
   if(prior.phase==='prepared')await native.prepareOutboxOwnerDeletion(marker.ownerId,marker.operationId);
   await native.confirmOutboxOwnerDeletion(marker.ownerId,marker.operationId);
  }
  await finishPrivate(marker);
 });
}
export function markOwnerCredentialCleared(ownerId:string):Promise<void>{
 return serial(ownerId,async()=>{
  const marker=await readOwnerDeletionMarker(AsyncStorage,ownerId);
  if(!marker||marker.phase!=='confirmed')return;
  await completeIfReady({...marker,credentialCleared:true});
 });
}
export function markOwnerLearningCleanup(ownerId:string):Promise<void>{
 return serial(ownerId,async()=>{
  const marker=await readOwnerDeletionMarker(AsyncStorage,ownerId);
  if(!marker||marker.phase!=='confirmed')return;
  await completeIfReady({...marker,learningCleared:true});
 });
}
export async function hasConfirmedOwnerDeletionPending():Promise<boolean>{
 for(const key of await AsyncStorage.getAllKeys()){
  if(!key.startsWith(OWNER_DELETION_PREFIX))continue;
  try{
   const owner=decodeURIComponent(key.slice(OWNER_DELETION_PREFIX.length));
   if(!uuid.test(owner)||ownerDeletionKey(owner)!==key)continue;
   if((await readOwnerDeletionMarker(AsyncStorage,owner))?.phase==='confirmed')return true;
  }catch{return true;}
 }
 return false;
}
export async function pendingOwnerCredentialCleanup():Promise<string[]>{
 const keys=await AsyncStorage.getAllKeys(),owners:string[]=[];
 for(const key of keys){
  if(!key.startsWith(OWNER_DELETION_PREFIX))continue;
  try{
   const owner=decodeURIComponent(key.slice(OWNER_DELETION_PREFIX.length));
   if(!uuid.test(owner)||ownerDeletionKey(owner)!==key)continue;
   const marker=await readOwnerDeletionMarker(AsyncStorage,owner);
   if(marker?.phase==='confirmed'&&!marker.credentialCleared)owners.push(owner);
  }catch{/* preserve invalid marker, never infer owner */}
 }
 return owners;
}
export async function pendingOwnerLearningCleanup():Promise<string[]>{
 const keys=await AsyncStorage.getAllKeys(),owners:string[]=[];
 for(const key of keys){
  if(!key.startsWith(OWNER_DELETION_PREFIX))continue;
  try{
   const owner=decodeURIComponent(key.slice(OWNER_DELETION_PREFIX.length));
   if(!uuid.test(owner)||ownerDeletionKey(owner)!==key)continue;
   const marker=await readOwnerDeletionMarker(AsyncStorage,owner);
   if(marker?.phase==='confirmed'&&!marker.learningCleared)owners.push(owner);
  }catch{/* preserve invalid marker, never infer owner */}
 }
 return owners;
}
/** Only exact persisted CONFIRMED markers. No re-confirmation without secure
 * owner; if native receipt couldn't confirm, finish rejects and data stays
 * inaccessible. Other owner and unowned source bytes stay untouched.
 */
export async function resumeOwnerDeletionCleanup():Promise<void>{
 const keys=await AsyncStorage.getAllKeys();
 const failures:unknown[]=[];
 for(const key of keys){
  if(!key.startsWith(OWNER_DELETION_PREFIX))continue;
  let ownerId:string;
  try{ownerId=decodeURIComponent(key.slice(OWNER_DELETION_PREFIX.length));}
  catch{continue;}
  if(!uuid.test(ownerId)||ownerDeletionKey(ownerId)!==key)continue;
  try{await serial(ownerId,async()=>{
   const marker=await readOwnerDeletionMarker(AsyncStorage,ownerId);
   if(!marker||marker.phase!=='confirmed')return;
   blockConfirmedOwner(ownerId);await finishPrivate(marker);
  });}catch(error){failures.push(error);}
 }
 if(failures.length)throw new Error('owner-deletion-cleanup-pending');
}
