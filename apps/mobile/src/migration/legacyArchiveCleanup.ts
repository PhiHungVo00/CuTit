/**
 * Erase only the verified RN-owned compatibility copy after confirmed account
 * deletion. The old Capacitor/WebView source, unowned metadata/records and
 * immutable migration journal/native completion receipt are never written.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules } from 'react-native';
import { z } from 'zod';
import { socialOutboxKey } from '../friends/socialOutboxStore';
import { ARCHIVE_PREFIX,MIGRATION_JOURNAL,TARGETS,MAX_RETAINED_DRAFT_COUNT,digest,canonical } from './legacyMap';
import { readOwnerDeletionMarker,type OwnerDeletionMarker } from '../auth/ownerDeletionMarker';

const uuid=z.string().uuid();
const hash=z.string().regex(/^[0-9a-f]{64}$/);
const journalSchema=z.object({
 version:z.literal(1),ownerId:uuid,sourceDigest:hash,mappedAt:z.number().int().nonnegative(),
 targets:z.record(z.string(),hash),phase:z.literal('complete'),
 unownedRetained:z.object({chat:z.literal(true).optional(),feedback:z.literal(true).optional(),socialCount:z.number().int().positive().optional(),draftCount:z.number().int().positive().max(MAX_RETAINED_DRAFT_COUNT).optional()}).strict().optional(),
 noticeAcknowledged:z.boolean().optional(),
}).strict();
const archiveSchema=z.object({
 owner:uuid,sourceDigest:hash,retained:z.array(z.string()),archive:z.record(z.string(),z.unknown()),
}).strict();
const nativeSchema=z.object({
 status:z.literal('complete'),ownerId:uuid,retainedChatHistory:z.boolean().optional(),retainedFeedbackDraft:z.boolean().optional(),
 retainedUnownedSocialCount:z.number().int().nonnegative().optional(),
 retainedUnownedDraftCount:z.number().int().nonnegative().max(MAX_RETAINED_DRAFT_COUNT).optional(),
}).strict();
type NativeCompleted={read():Promise<unknown>};
function fail():never{throw new Error('owner-deletion-legacy-archive-unverified');}

/** Only a still-current durable CONFIRMED owner+operation marker authorizes
 * this one key. PREPARED and ordinary logout never enter this path.
 */
export async function clearConfirmedLegacyArchive(deletion:OwnerDeletionMarker):Promise<void>{
 const verified=uuid.safeParse(deletion.ownerId);
 if(!verified.success||deletion.phase!=='confirmed')fail();
 const ownerId=verified.data;
 const confirmMarker=async()=>{
  const marker=await readOwnerDeletionMarker(AsyncStorage,ownerId);
  if(marker?.phase!=='confirmed'||marker.operationId!==deletion.operationId||marker.kind!==deletion.kind)fail();
 };
 await confirmMarker();
 const key=ARCHIVE_PREFIX+ownerId;
 const raw=await AsyncStorage.getItem(key);
 if(raw===null)return; // fresh RN/iOS or previously erased, no native/source read.
 const journalRaw=await AsyncStorage.getItem(MIGRATION_JOURNAL);
 if(journalRaw===null)fail();
 let journal:z.infer<typeof journalSchema>,archive:z.infer<typeof archiveSchema>;
 try{
  journal=journalSchema.parse(JSON.parse(journalRaw));
  archive=archiveSchema.parse(JSON.parse(raw));
 }catch{return fail();}
 const allowed=new Set<string>([...Object.values(TARGETS),key,socialOutboxKey(ownerId)]);
 if(!Object.hasOwn(journal.targets,TARGETS.sync)||Object.keys(journal.targets).some(k=>!allowed.has(k)))fail();
 if(journal.ownerId!==ownerId||archive.owner!==ownerId||archive.sourceDigest!==journal.sourceDigest||
    !Object.hasOwn(journal.targets,key)||journal.targets[key]!==digest(raw))fail();
 // Completed bridge result exposes only immutable owner/count flags. Never
 // inspect/use a ready/blocked source payload or invoke source mutation.
 const bridge=NativeModules.CuTitLegacyMigration as NativeCompleted|undefined;
 if(!bridge)fail();
 const result=nativeSchema.safeParse(await bridge!.read());
 if(!result.success||result.data.ownerId!==ownerId)fail();
 const nativeRetained={
  ...(result.data.retainedChatHistory?{chat:true}:{}),
  ...(result.data.retainedFeedbackDraft?{feedback:true}:{}),
  ...(result.data.retainedUnownedSocialCount?{socialCount:result.data.retainedUnownedSocialCount}:{}),
  ...(result.data.retainedUnownedDraftCount?{draftCount:result.data.retainedUnownedDraftCount}:{}),
 };
 if(canonical(nativeRetained)!==canonical(journal.unownedRetained??{}))fail();
 await confirmMarker();
 if(await AsyncStorage.getItem(MIGRATION_JOURNAL)!==journalRaw||await AsyncStorage.getItem(key)!==raw)fail();
 await AsyncStorage.removeItem(key);
 if(await AsyncStorage.getItem(key)!==null)fail();
}
