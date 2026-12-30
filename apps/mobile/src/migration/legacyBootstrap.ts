/**
 * Entry transaction: kiểm toàn bộ nguồn/đích trước khi import App; native
 * chuyển credential bên trong AndroidKeyStore, JS chỉ nhận owner + dữ liệu cho phép.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import { z } from 'zod';
import { socialOutboxKey, type DurableOutboxItem } from '../friends/socialOutboxStore';
import { mapLegacy, canonical, digest, MIGRATION_JOURNAL, TARGETS, ARCHIVE_PREFIX, MAX_RETAINED_DRAFT_COUNT, LegacyMapError, type Source, type RetainedNotice } from './legacyMap';

export interface LegacyBridge {
  read(): Promise<Source | { status:'none'|'blocked'; reason?:string; retainedChatHistory?:boolean; retainedFeedbackDraft?:boolean } |
    { status:'complete'; ownerId:string; retainedChatHistory?:boolean; retainedFeedbackDraft?:boolean; retainedUnownedSocialCount?:number; retainedUnownedDraftCount?:number }>;
  stageAuth(ownerId:string): Promise<void>;
  complete(ownerId:string): Promise<void>;
}
export interface LegacyMediaVerifier {
  resolveOutboxMedia(ownerId:string,cid:string,clientMsgId:string,ref:string,sha256:string,size:number,type:string):Promise<{uri:string;name:string;type:string;size:number}>;
}
export interface MigrationStorage {
  getItem(key:string):Promise<string|null>;
  setItem(key:string,value:string):Promise<void>;
  getAllKeys():Promise<readonly string[]>;
}
export type BootstrapResult = { status:'ready'; retained?:RetainedNotice } | {status:'blocked';reason:string};
const hashes = z.record(z.string(),z.string().regex(/^[0-9a-f]{64}$/));
const journalSchema = z.object({
  version:z.literal(1), ownerId:z.string().uuid(), sourceDigest:z.string().regex(/^[0-9a-f]{64}$/),
  mappedAt:z.number().int().nonnegative(),
  targets:hashes, phase:z.enum(['staged','verified','complete']),
  unownedRetained:z.object({chat:z.literal(true).optional(),feedback:z.literal(true).optional(),socialCount:z.number().int().positive().optional(),draftCount:z.number().int().positive().max(MAX_RETAINED_DRAFT_COUNT).optional()}).strict().optional(),
  noticeAcknowledged:z.boolean().optional(),
}).strict();
type Journal = z.infer<typeof journalSchema>;
const ownerKey = (j: Journal) => ARCHIVE_PREFIX+j.ownerId;
const safeTargetSet = (j:Journal) => {
  const allowed = new Set<string>([...Object.values(TARGETS),ownerKey(j),socialOutboxKey(j.ownerId)]);
  return Object.keys(j.targets).length > 0 && Object.keys(j.targets).every(k=>allowed.has(k))
    && Object.hasOwn(j.targets,TARGETS.sync);
};
const blocked = (reason:string):BootstrapResult => ({status:'blocked',reason});
function opened(j:Journal):BootstrapResult {
  return !j.noticeAcknowledged && j.unownedRetained && Object.keys(j.unownedRetained).length
    ? {status:'ready',retained:j.unownedRetained} : {status:'ready'};
}
function fail(reason:string):never { throw new LegacyMapError(reason); }
async function readJournal(storage:MigrationStorage):Promise<Journal|null> {
  const raw = await storage.getItem(MIGRATION_JOURNAL);
  if (raw === null) return null;
  try {
    const j=journalSchema.parse(JSON.parse(raw));
    if (!safeTargetSet(j)) fail('legacy-journal-invalid');
    return j;
  } catch { return fail('legacy-journal-invalid'); }
}
async function journalWrite(storage:MigrationStorage,j:Journal):Promise<void> {
  const raw=canonical(j);
  await storage.setItem(MIGRATION_JOURNAL,raw);
  if (await storage.getItem(MIGRATION_JOURNAL)!==raw) fail('legacy-write-not-verified');
}
// Native reopens each staged file under the already-committed exact secure owner
// and recomputes checksum/size. No returned path is persisted or displayed.
async function verifySocialMedia(storage:MigrationStorage,j:Journal,media?:LegacyMediaVerifier):Promise<void>{
  const k=socialOutboxKey(j.ownerId);
  if(!Object.hasOwn(j.targets,k))return;
  const raw=await storage.getItem(k);
  if(raw===null||digest(raw)!==j.targets[k])fail('legacy-write-not-verified');
  const ledger=JSON.parse(raw!) as {ownerId:string;items:DurableOutboxItem[]};
  if(ledger.ownerId!==j.ownerId||!Array.isArray(ledger.items))fail('legacy-social-recovery-required');
  for(const row of ledger.items){
    const ref=row.mediaRef;
    if(!ref)continue;
    if(!media)fail('legacy-social-media-unavailable');
    try{
      const file=await media!.resolveOutboxMedia(j.ownerId,row.cid,row.clientMsgId,ref.ref,ref.sha256,ref.size,ref.type);
      if(typeof file?.uri!=='string'||!file.uri.startsWith('file://')||file.name!==ref.name||file.type!==ref.type||file.size!==ref.size)
        fail('legacy-social-media-unavailable');
    }catch{fail('legacy-social-media-unavailable');}
  }
}
async function verifyTargets(storage:MigrationStorage,j:Journal):Promise<void> {
  for (const [k,hash] of Object.entries(j.targets)) {
    const value=await storage.getItem(k);
    if (value===null || digest(value)!==hash) fail('legacy-write-not-verified');
  }
}
function samePlan(j:Journal,n:Journal) {
  return j.ownerId===n.ownerId && j.sourceDigest===n.sourceDigest && canonical(j.targets)===canonical(n.targets);
}
/** Pure entrypoint tested with synthetic native/AsyncStorage boundaries. */
export async function runLegacyBootstrap(bridge:LegacyBridge,storage:MigrationStorage,media?:LegacyMediaVerifier):Promise<BootstrapResult> {
  try {
    const result=await bridge.read();
    const journal=await readJournal(storage);
    if (!result || typeof result.status!=='string') return blocked('legacy-native-unavailable');
    if (result.status==='blocked') return blocked(typeof result.reason==='string'?result.reason:'legacy-native-blocked');
    if (result.status==='none') return journal ? blocked('legacy-journal-native-mismatch') : {status:'ready'};
    if (result.status==='complete') {
      // Chủ hoàn tất bất biến của native (không phải phiên đang đăng nhập sau nâng cấp)
      // phải khớp đúng JS journal trước khi cho App mở, kể cả sau logout/đổi tài khoản.
      const retainedCount=result.retainedUnownedSocialCount;
      const retainedDraftCount=result.retainedUnownedDraftCount;
      if(retainedCount!==undefined&&(!Number.isSafeInteger(retainedCount)||retainedCount<0))
        return blocked('legacy-journal-native-mismatch');
      if(retainedDraftCount!==undefined&&(!Number.isSafeInteger(retainedDraftCount)||retainedDraftCount<0||retainedDraftCount>MAX_RETAINED_DRAFT_COUNT))
        return blocked('legacy-journal-native-mismatch');
      const nativeRetained:RetainedNotice={
        ...(result.retainedChatHistory?{chat:true as const}:{}),
        ...(result.retainedFeedbackDraft?{feedback:true as const}:{}),
        ...(retainedCount?{socialCount:retainedCount}:{}),
        ...(retainedDraftCount?{draftCount:retainedDraftCount}:{}),
      };
      if (!journal || journal.phase==='staged' || result.ownerId!==journal.ownerId ||
          canonical(journal.unownedRetained??{})!==canonical(nativeRetained))
        return blocked('legacy-journal-native-mismatch');
      // Sau khi App đã được phép mở, dữ liệu RN có thể thay đổi/đăng xuất.
      // Không đọc/khôi phục dữ liệu cũ nữa. Chỉ reverify khi process chết giữa hai commit cuối.
      if (journal.phase==='verified') {
        await verifyTargets(storage,journal);
        await verifySocialMedia(storage,journal,media);
        await journalWrite(storage,{...journal,phase:'complete'});
      }
      return opened(journal);
    }
    if (result.status!=='ready' && result.status!=='inProgress') return blocked('legacy-native-unavailable');
    if (journal?.phase==='complete' || (result.status==='inProgress' && !journal)) return blocked('legacy-journal-native-mismatch');
    const mappedAt=journal?.mappedAt??Date.now();
    const plan=mapLegacy(result,mappedAt);
    const expected:Journal={
      version:1,ownerId:plan.ownerId,sourceDigest:plan.sourceDigest,mappedAt,phase:'staged',
      unownedRetained:plan.unownedRetained,
      targets:Object.fromEntries(Object.entries(plan.records).map(([key,value])=>[key,digest(value)])),
    };
    if (!safeTargetSet(expected)) return blocked('legacy-journal-invalid');
    if (journal && !samePlan(journal,expected)) return blocked('legacy-journal-owner-mismatch');
    // RN cũ không phải nguồn Capacitor: dù cùng ownerId, không chồng lên dữ liệu RN/phiên cũ.
    // Chỉ lặp đúng byte của một journal đã ghi bền trước mọi đích. Không đọc credential.
    const knownKeys=await storage.getAllKeys();
    if (knownKeys.includes('becutit.auth') || knownKeys.some(k=>k.startsWith('cutit_rn_') &&
      k!==MIGRATION_JOURNAL && !Object.hasOwn(plan.records,k))) return blocked('legacy-target-exists');
    for (const [k,value] of Object.entries(plan.records)) {
      const old=await storage.getItem(k);
      if (old!==null && (!journal || old!==value)) return blocked('legacy-target-exists');
    }
    if (!journal) await journalWrite(storage,expected);
    for (const [k,value] of Object.entries(plan.records)) {
      if (await storage.getItem(k)===null) await storage.setItem(k,value);
      if (await storage.getItem(k)!==value) fail('legacy-write-not-verified');
    }
    await verifyTargets(storage,expected);
    // Dấu verified trước native commit làm cho crash sau khi mã hóa auth vẫn lặp an toàn.
    await journalWrite(storage,{...expected,phase:'verified'});
    // Rà nguồn chính xác lần cuối trước khi native mã hóa phiên (native cũng xác minh credential).
    const recheck=await bridge.read();
    if (recheck.status!=='ready' && recheck.status!=='inProgress') fail('legacy-source-changed');
    const current=mapLegacy(recheck,mappedAt);
    if (current.ownerId!==plan.ownerId||current.sourceDigest!==plan.sourceDigest||
        canonical(current.records)!==canonical(plan.records)) fail('legacy-source-changed');
    await bridge.stageAuth(plan.ownerId);
    await verifyTargets(storage,expected);
    await verifySocialMedia(storage,expected,media);
    await bridge.complete(plan.ownerId);
    const done:Journal={...expected,phase:'complete'};
    await journalWrite(storage,done);
    return opened(done);
  } catch (err) {
    // Không hiển thị lỗi native/JSON có thể chứa dữ liệu. Journal + nguồn gốc vẫn giữ nguyên.
    return blocked(err instanceof LegacyMapError?err.reason:'legacy-storage-unavailable');
  }
}

/** Chỉ ghi dấu người dùng đã đọc thông báo giữ nguyên nguồn; không xóa/đọc dữ liệu vô chủ. */
export async function acknowledgeRetainedNotice(storage:MigrationStorage=AsyncStorage):Promise<void> {
  const journal=await readJournal(storage);
  if (!journal || journal.phase!=='complete') fail('legacy-journal-native-mismatch');
  if (!journal.noticeAcknowledged) await journalWrite(storage,{...journal,noticeAcknowledged:true});
}
let active:Promise<BootstrapResult>|undefined;
export function ensureLegacyUpgrade():Promise<BootstrapResult> {
  // iOS không thuộc chuyển đổi Android. Android debug cũng phải trả none thật từ native.
  if (Platform.OS!=='android') return Promise.resolve({status:'ready'});
  const bridge=NativeModules.CuTitLegacyMigration as LegacyBridge|undefined;
  if (!bridge) return Promise.resolve(blocked('legacy-native-unavailable'));
  active ??= runLegacyBootstrap(bridge,AsyncStorage,NativeModules.CuTitOutboxMedia as LegacyMediaVerifier|undefined).finally(()=>{active=undefined;});
  return active;
}
