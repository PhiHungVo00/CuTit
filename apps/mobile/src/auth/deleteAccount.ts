import AsyncStorage from '@react-native-async-storage/async-storage';
import { GatewayRequestError } from '@vietlearning/api-client';
import { resetLocalSync } from '../sync/syncEngine';
import { clearLocalAccountData } from './localAccountData';
import { clearLocalChatHistory } from '../chat/historyStore';
import { session, type AuthUser } from './session';
import { prepareOwnerDeletion, resumeOwnerDeletionCleanup, pendingOwnerLearningCleanup, pendingOwnerCredentialCleanup, markOwnerLearningCleanup, markOwnerCredentialCleared, hasConfirmedOwnerDeletionPending } from './ownerDeletionCleanup';
import { readOwnerDeletionMarker } from './ownerDeletionMarker';

export type DeleteMode = 'grace' | 'now';
let pending:Promise<void>|undefined;
let resuming:Promise<void>|undefined;
const incomplete=()=>new GatewayRequestError('server','Yêu cầu xóa đã được xác nhận nhưng còn dữ liệu cục bộ chưa dọn',undefined,'account_deleted_local_cleanup');
const scoped=(ownerId:string)=>({ownerId,clearOwnerOnly:()=>clearLocalChatHistory(ownerId)});
export function isDeletingAccount():boolean{return Boolean(pending);}

/** Previous unowned/pre-request cleanup flags are not actual server ACK evidence.
 * Preserve them. Only versioned owner CONFIRMED receipts authorize new cleanup.
 */
export function resumeDeleteCleanup():Promise<void>{
 resuming??=(async()=>{
  let unresolved=false;
  try{await resumeOwnerDeletionCleanup();}catch{unresolved=true;}
  // Actual server ACK marker already exists. Verify exact old stored owner
  // absent (even during a suppressed logical session, raw owner check is true)
  // to recover a process death between credential removal and event journal.
  for(const ownerId of await pendingOwnerCredentialCleanup()){
   try{
    if(await session.hasStoredOwner(ownerId))unresolved=true;
    else await markOwnerCredentialCleared(ownerId);
   }catch{unresolved=true;}
  }
  for(const ownerId of await pendingOwnerLearningCleanup()){
   try{
    await resetLocalSync(undefined,()=>clearLocalAccountData(ownerId),scoped(ownerId));
    await markOwnerLearningCleanup(ownerId);
   }catch{unresolved=true;}
  }
  if(unresolved||await hasConfirmedOwnerDeletionPending())throw incomplete();
 })().finally(()=>{resuming=undefined;});
 return resuming;
}

export function deleteOwnAccount(owner:AuthUser|null,mode:DeleteMode):Promise<void>{
 if(pending)return pending;
 if(!owner)return Promise.reject(new Error('owner-deletion-unconfirmed'));
 let serverConfirmed=false,privatePending=false;
 pending=(async()=>{
  try{
   await resetLocalSync(async()=>{
    const current=await session.info();
    if(current?.userId!==owner.userId||current.kind!==owner.kind)throw new Error('session-changed');
    await prepareOwnerDeletion(current);
    try{
     const result=await session.deleteAccount(mode,{userId:current.userId,kind:current.kind});
     // Shared only returns success for contract ACK/explicit account_deleted.
     serverConfirmed=true;privatePending=result.localCleanupPending===true;
     // Returning from shared actual delete proves credential removal succeeded.
     await markOwnerCredentialCleared(current.userId);
    }catch(error){
     const marker=await readOwnerDeletionMarker(AsyncStorage,owner.userId);
     const code=(error as {code?:string}|null)?.code;
     if((code==='account_deleted'||code==='account_deleted_local_cleanup')&&marker?.phase==='confirmed'){
      serverConfirmed=true;privatePending=code==='account_deleted_local_cleanup'||!marker.privateCleared;
      if(code==='account_deleted')await markOwnerCredentialCleared(owner.userId);
     }else throw error;
    }
   },()=>clearLocalAccountData(owner.userId),scoped(owner.userId));
   await markOwnerLearningCleanup(owner.userId);
  }catch(error){
   if(serverConfirmed)throw incomplete();
   throw error;
  }
  if(privatePending||(await readOwnerDeletionMarker(AsyncStorage,owner.userId))?.phase==='confirmed')throw incomplete();
 })().finally(()=>{pending=undefined;});
 return pending;
}
