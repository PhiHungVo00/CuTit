import AsyncStorage from '@react-native-async-storage/async-storage';
import { readOwnerDeletionMarker, type OwnerDeletionMarker } from '../auth/ownerDeletionMarker';
import { readRetainedHandover, RETAINED_HANDOVER_PREFIX } from './handoverQuarantine';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const retentionError=()=>new Error('owner-retention-deletion-unverified');

/** Exact server-confirmed deletion only. Unknown/mixed archives never have an
 * owner-addressable key and are neither read nor deleted here. */
export async function clearConfirmedRetainedHandoverOwner(marker:OwnerDeletionMarker):Promise<void>{
  if(marker.phase!=='confirmed'||!UUID.test(marker.ownerId))throw retentionError();
  const saved=await readOwnerDeletionMarker(AsyncStorage,marker.ownerId);
  if(saved?.phase!=='confirmed'||saved.operationId!==marker.operationId||saved.kind!==marker.kind)throw retentionError();
  const prefix=RETAINED_HANDOVER_PREFIX+'owner:'+marker.ownerId+':';
  for(const key of await AsyncStorage.getAllKeys()){
    if(!key.startsWith(prefix))continue;
    const archive=await readRetainedHandover(key);
    if(archive.recordedOwner!==marker.ownerId||archive.verifiedSource?.userId!==marker.ownerId)throw retentionError();
    await AsyncStorage.removeItem(key);
    if(await AsyncStorage.getItem(key)!==null)throw retentionError();
  }
}
