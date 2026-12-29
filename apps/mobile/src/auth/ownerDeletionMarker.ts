/** Owner-scoped local deletion journal. PREPARED is never cleanup authority. */
import { z } from 'zod';
export const OWNER_DELETION_PREFIX='cutit_rn_owner_deletion_v1:';
const schema=z.object({
 version:z.literal(1),ownerId:z.string().uuid(),kind:z.enum(['guest','account']),
 operationId:z.string().uuid(),phase:z.enum(['prepared','confirmed']),
 nativeRequired:z.boolean(),privateCleared:z.literal(true).optional(),learningCleared:z.literal(true).optional(),credentialCleared:z.literal(true).optional(),
}).strict();
export type OwnerDeletionMarker=z.infer<typeof schema>;
export interface MarkerKV {
 getItem(key:string):Promise<string|null>;
 setItem(key:string,value:string):Promise<void>;
 removeItem(key:string):Promise<void>;
 getAllKeys?():Promise<readonly string[]>;
}
export function ownerDeletionKey(ownerId:string){return OWNER_DELETION_PREFIX+encodeURIComponent(ownerId);}
const inMemoryBlocked=new Set<string>();
export function isConfirmedOwnerBlocked(ownerId:string){return inMemoryBlocked.has(ownerId);}
export function blockConfirmedOwner(ownerId:string){inMemoryBlocked.add(ownerId);}
export function unblockCleanedOwner(ownerId:string){inMemoryBlocked.delete(ownerId);}
export async function readOwnerDeletionMarker(kv:Pick<MarkerKV,'getItem'>,ownerId:string):Promise<OwnerDeletionMarker|null>{
 const raw=await kv.getItem(ownerDeletionKey(ownerId));
 if(raw===null)return null;
 const marker=schema.parse(JSON.parse(raw));
 if(marker.ownerId!==ownerId)throw new Error('owner-deletion-marker-mismatch');
 return marker;
}
export async function writeOwnerDeletionMarker(kv:MarkerKV,marker:OwnerDeletionMarker){
 const key=ownerDeletionKey(marker.ownerId),raw=JSON.stringify(schema.parse(marker));
 await kv.setItem(key,raw);
 if(await kv.getItem(key)!==raw)throw new Error('owner-deletion-marker-unverified');
}
export async function assertOwnerNotDeleted(kv:Pick<MarkerKV,'getItem'>,ownerId:string):Promise<void>{
 if(inMemoryBlocked.has(ownerId)||(await readOwnerDeletionMarker(kv,ownerId))?.phase==='confirmed')
  throw new Error('owner-deletion-cleanup-pending');
}
