/** Retained local learner bytes are opaque, never a second sync outbox.
 * Authentication/refresh/storage credentials are deliberately not read. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { Buffer } from 'buffer';

export const RETAINED_HANDOVER_PREFIX='cutit_rn_sync_retained_v1:';
const PREFIX=RETAINED_HANDOVER_PREFIX;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIGEST=/^[a-f0-9]{64}$/;
const hash=(raw:string)=>bytesToHex(sha256(Buffer.from(raw,'utf8')));
export type RetainedHandover={
  version:1;
  recordedOwner:string|null;
  verifiedSource:{userId:string;kind:'guest'|'account'}|null;
  syncDisk:string|null;
  syncCurrent:string;
  /** Original old-format bytes or the public-only projection of a scoped draft store. */
  learningDisk:string|null;
  learningCurrent:string;
  deviceCurrent:string;
};
const tag=(r:RetainedHandover)=>r.verifiedSource&&UUID.test(r.verifiedSource.userId)&&r.verifiedSource.userId===r.recordedOwner
  ? 'owner:'+r.verifiedSource.userId:'unknown';
const keyFor=(r:RetainedHandover,raw:string)=>PREFIX+tag(r)+':'+hash(raw);
export function validRetentionKey(key:unknown):key is string{
  if(typeof key!=='string'||!key.startsWith(PREFIX))return false;
  const rest=key.slice(PREFIX.length), split=rest.lastIndexOf(':'), label=rest.slice(0,split), digest=rest.slice(split+1);
  return DIGEST.test(digest)&&(label==='unknown'||(label.startsWith('owner:')&&UUID.test(label.slice(6))));
}
function retentionError(){return Object.assign(new Error('Cannot verify preserved local learner data'),{kind:'sync-pending'});}
export async function retainHandover(value:RetainedHandover):Promise<string>{
  const raw=JSON.stringify(value), key=keyFor(value,raw);
  const existing=await AsyncStorage.getItem(key);
  if(existing!==null&&existing!==raw)throw retentionError();
  if(existing===null)await AsyncStorage.setItem(key,raw);
  if(await AsyncStorage.getItem(key)!==raw)throw retentionError();
  return key;
}
export async function readRetainedHandover(key:string):Promise<RetainedHandover>{
  if(!validRetentionKey(key))throw retentionError();
  const raw=await AsyncStorage.getItem(key);
  if(raw===null)throw retentionError();
  let value:RetainedHandover;
  try{value=JSON.parse(raw);}catch{throw retentionError();}
  if(!value||value.version!==1||(value.recordedOwner!==null&&typeof value.recordedOwner!=='string')||
    (value.verifiedSource!==null&&(!value.verifiedSource||value.verifiedSource.userId!==value.recordedOwner||
      !['guest','account'].includes(value.verifiedSource.kind)||!UUID.test(value.verifiedSource.userId)))||
    ![value.syncCurrent,value.learningCurrent,value.deviceCurrent].every(s=>typeof s==='string')||
    ![value.syncDisk,value.learningDisk].every(s=>s===null||typeof s==='string')||keyFor(value,raw)!==key)throw retentionError();
  return value;
}
