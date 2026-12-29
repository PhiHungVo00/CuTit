import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {mapLegacy,TARGETS,MIGRATION_JOURNAL,ARCHIVE_PREFIX,canonical,type Source} from '../src/migration/legacyMap';
import {runLegacyBootstrap,acknowledgeRetainedNotice,type LegacyBridge,type MigrationStorage,type BootstrapResult,type LegacyMediaVerifier} from '../src/migration/legacyBootstrap';
import {LegacyUpgradeGate} from '../src/migration/LegacyUpgradeGate';
import {socialOutboxKey,type LegacySocialOutboxEnvelope} from '../src/friends/socialOutboxStore';
import {getContentSource,findLesson,getCourse} from '../../../packages/content/src/source';
import {withTeachCards} from '../src/lesson/buildExercise';
import {refKey,startSession,answerSession,isCard} from '../src/lesson/lessonSession';
import {request as httpRequest} from 'node:http';
import {AuthGuestResponseSchema,SyncResponseSchema} from '@vietlearning/contracts/api/account';
const mockRegister=jest.fn();
const mockAppEvaluated=jest.fn();
jest.mock('../App',()=>{mockAppEvaluated();return {__esModule:true,default:()=>null};});
jest.mock('react-native',()=>({
  Platform:{OS:'android'},NativeModules:{},
  View:'View',Text:'Text',Pressable:'Pressable',ActivityIndicator:'ActivityIndicator',
  StyleSheet:{create:(v:object)=>v},AppRegistry:{registerComponent:(...a:unknown[])=>mockRegister(...a)},
}));
jest.mock('@react-native-async-storage/async-storage',()=>({
  getItem:jest.fn(),setItem:jest.fn(),getAllKeys:jest.fn(),
}));
// Bài này nói về dữ liệu cũ; cài đặt máy tự đọc bộ nhớ lúc nạp nên thay bằng giá trị cố định.
jest.mock('../src/more/deviceSettings',()=>({
  getDeviceSettings:()=>({uiLanguage:'vi'}),useDeviceSettings:()=>({uiLanguage:'vi'}),
}));
const owner='11111111-1111-4111-8111-111111111111';
const other='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const day='2026-12-28';
const at=day+'T00:01:00.000Z';
const xpId='22222222-2222-4222-8222-222222222222';
const attemptId='33333333-3333-4333-8333-333333333333';
const profile={onboarded:true,skipIntro:false,level:2,goal:'daily',nativeLang:'en',dialect:'north'};
const prefs={voiceId:'vi-VN-Standard-A',speed:1,dialect:'north',correctionLevel:'gentle',persona:'be_cu_tit',uiLanguage:'vi'};
const srs={'fixture-word':{itemRef:'fixture-word',front:'xin chào',back:'hello',source:'drill',ease:250,intervalDays:0,repetitions:0,dueAt:day+'T00:00:00.000Z'}};
const attempt={skill:'drill',correct:false,score:40,at};
const outbox=[
  {type:'xp.add',clientEventId:xpId,at:day+'T00:02:00.000Z',source:'path',amount:10,day},
  {type:'attempt.add',clientEventId:attemptId,at,attempt},
];
const progress={xpByDay:{[day]:25},lessons:{},lessonsDone:0,testedOut:{},freezes:0,frozenDays:[],
  dailyGoal:10,reminder:{enabled:false,hour:19,minute:0},mistakes:[],toneStats:{},badges:{},
  lessonsByDay:{[day]:3},knownAt:{},toneWeek:null,dailyQuest:{day,bits:7}};
const shadow={profile,preferences:prefs,srs:{'fixture-word':JSON.stringify(['xin chào','hello','drill',250,0,0,day+'T00:00:00.000Z'])},
  activity:{[day]:600},consents:[],attemptCursor:at};
const sync={owner,outbox,shadow,progressShadow:{xpByDay:{[day]:25},lessons:{},testedOut:[],frozenDays:[],goalDays:[],badges:[],scalars:'[0,0,10]'},
  lastSyncAt:'2026-12-27T00:00:00.000Z'};
function source():Source {return {status:'ready',ownerId:owner,kind:'account',legacy:{
 'becutit.learner':JSON.stringify({version:4,state:{profile,preferences:prefs,languageChosen:true,srs,attempts:[attempt],activity:{[day]:600},consents:{},cameraConsentNeedsRefresh:false}}),
 'becutit.progress':JSON.stringify({version:1,state:progress}),
 'becutit.sync':JSON.stringify(sync),
 'becutit.device':JSON.stringify({version:1,state:{theme:'light',music:false,listeningExercises:false}}),
 'becutit.toneGym':JSON.stringify({version:1,byDay:{[day]:{ngang:{n:3,c:2}}}}),
 'becutit.welcome':'1',
}};}
function parse(plan:ReturnType<typeof mapLegacy>,k:string){return JSON.parse(plan.records[k]);}
function memory(initial:Record<string,string>={}){
 const values=new Map(Object.entries(initial));
 const getItem=jest.fn(async(k:string)=>values.get(k)??null);
 const setItem=jest.fn(async(k:string,v:string)=>{values.set(k,v);});
 const getAllKeys=jest.fn(async()=>[...values.keys()]);
 return { values,getItem,setItem,getAllKeys } satisfies MigrationStorage&{values:Map<string,string>};
}
function bridge(initial:Awaited<ReturnType<LegacyBridge['read']>>=source()){
 let current=initial;
 const read=jest.fn(async()=>current);
 const stageAuth=jest.fn(async(id:string)=>{if((current.status==='ready'||current.status==='inProgress')&&current.ownerId===id)current={...current,status:'inProgress'};});
 const complete=jest.fn(async(id:string)=>{if('ownerId'in current&&current.ownerId===id)current={status:'complete',ownerId:id,
    retainedChatHistory:current.retainedChatHistory,retainedFeedbackDraft:current.retainedFeedbackDraft,
    retainedUnownedDraftCount:'retainedUnownedDraftCount'in current?current.retainedUnownedDraftCount:0,
    retainedUnownedSocialCount:'legacySocialOutbox'in current?(current.legacySocialOutbox as LegacySocialOutboxEnvelope|undefined)?.retainedUnownedCount:0};});
 return {read,stageAuth,complete,change:(v:typeof current)=>{current=v;}} satisfies LegacyBridge&{change:(v:typeof current)=>void};
}
test('maps truthful old learning/owner/event IDs/history counts/quest/settings without fabricated consent',()=>{
 const old=source(),before=canonical(old);
 const plan=mapLegacy(old);
 const learning=parse(plan,TARGETS.learning);
 expect(learning).toMatchObject({xpByDay:{[day]:25},studySecondsByDay:{[day]:600},srs,attempts:[{...attempt,itemRef:'drill'}],
  lessonsByDay:{[day]:3},lessonQuestDay:day,reviewedQuestDay:day,advancedQuestDay:day,onboarding:{level:2,goal:'daily'}});
 const rec=parse(plan,TARGETS.sync);
 expect(rec.owner).toBe(owner);
 expect(rec.outbox).toEqual(outbox);
 expect(rec.shadow).toMatchObject({activity:{[day]:600},attemptCursor:at,consents:[]});
 expect(rec.progressShadow.xpByDay).toEqual({[day]:25});
 // Exact property order matches syncEngine sameJson comparisons.
 expect(JSON.stringify(rec.shadow.profile)).toEqual(JSON.stringify({onboarded:true,level:2,goal:'daily',nativeLang:'en',dialect:'north'}));
 expect(JSON.stringify(rec.shadow.preferences)).toEqual(JSON.stringify(prefs));
 expect(parse(plan,TARGETS.toneGym)).toEqual({[day]:{ngang:{n:3,c:2}}});
 expect(parse(plan,TARGETS.device)).toMatchObject({music:false,listening:false,voiceConsent:false,cameraConsent:false});
 expect(plan.records[TARGETS.welcome]).toBe('1');
 expect(canonical(old)).toBe(before);
});
test('pending explicit revoke/grant are not rewritten or converted into local automatic consent',()=>{
 const s=source(),raw=JSON.parse(s.legacy['becutit.sync']);
 const revoke={type:'consent.revoke',clientEventId:'44444444-4444-4444-8444-444444444444',at,key:'camera'};
 const grant={type:'consent.grant',clientEventId:'55555555-5555-4555-8555-555555555555',at,key:'voice',version:'4'};
 raw.outbox.push(revoke,grant);raw.shadow.consents=['voice'];
 s.legacy['becutit.sync']=JSON.stringify(raw);
 const plan=mapLegacy(s);
 expect(parse(plan,TARGETS.sync).outbox.slice(-2)).toEqual([revoke,grant]);
 expect(parse(plan,TARGETS.sync).shadow.consents).toEqual([]);
 expect(parse(plan,TARGETS.device)).toMatchObject({voiceConsent:false,cameraConsent:false});
});
test('auth-only never writes fake progress; real server pull remains pending on exact owner',()=>{
 const plan=mapLegacy({status:'ready',ownerId:owner,kind:'account',authOnly:true,legacy:{'becutit.welcome':'1'}});
 expect(plan.records[TARGETS.learning]).toBeUndefined();
 expect(parse(plan,TARGETS.sync)).toMatchObject({owner,outbox:[],replacePending:true});
 expect(parse(plan,TARGETS.device)).toMatchObject({voiceConsent:false,cameraConsent:false});
});
test.each([
 ['different owner',(s:Source)=>{s.legacy['becutit.sync']=JSON.stringify({...sync,owner:other});}],
 ['malformed',(s:Source)=>{s.legacy['becutit.learner']='{';}],
 ['duplicate event',(s:Source)=>{s.legacy['becutit.sync']=JSON.stringify({...sync,outbox:[outbox[0],outbox[0]]});}],
 ['transition',(s:Source)=>{s.legacy['becutit.sync']=JSON.stringify({...sync,mergeFrom:owner});}],
 ['unproven auth-only with retained chat',(s:Source)=>{s.authOnly=true;s.legacy={};s.retainedChatHistory=true;}],
 ['plaintext secret key not allowed',(s:Source)=>{s.legacy['becutit.auth']='not-a-real-secret';}],
 ['unexpected raw verified unowned draft',(s:Source)=>{s.legacy['cutit:phien-do:v1:bai:u1l1']=JSON.stringify({fp:'x',seedKey:'u1l1',state:{queue:[{ref:{},key:'x',slot:0,attempt:1}],pos:0,firstTry:{},pending:[],skipped:[],off:[],done:false,maxRetries:2},answers:[],proof:{run:'fixture',at:1},at:Date.now()});}],
 ['unexpected raw unowned feedback draft',(s:Source)=>{s.legacy['becutit.feedback.draft']=JSON.stringify({kind:'idea',body:'fixture only'});}],
])('blocks %s before any RN target write or auth transfer',async(_label,mutate)=>{
 const s=source();mutate(s);const b=bridge(s),m=memory();
 expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(m.setItem).not.toHaveBeenCalled();expect(b.stageAuth).not.toHaveBeenCalled();expect(b.complete).not.toHaveBeenCalled();
});
test('verified none starts app; native pending-social gate blocks without any writes',async()=>{
 const m=memory(),b=bridge({status:'none'});
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 b.change({status:'blocked',reason:'legacy-social-pending'});
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'blocked',reason:'legacy-social-pending'});
 expect(m.setItem).not.toHaveBeenCalled();expect(b.stageAuth).not.toHaveBeenCalled();
});
test.each([TARGETS.learning,'becutit.auth','cutit_rn_unknown'])('preexisting %s is not overwritten even if target appears compatible',async k=>{
 const b=bridge(),m=memory({[k]:'existing'});expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(m.values.get(k)).toBe('existing');expect(m.setItem).not.toHaveBeenCalled();expect(b.stageAuth).not.toHaveBeenCalled();
});
test('interrupt inside target write, then resume exact plan; no duplicate UUID and no source mutation',async()=>{
 const s=source(),before=canonical(s),b=bridge(s),m=memory();
 m.setItem.mockImplementationOnce(async(k,v)=>{m.values.set(k,v);}).mockRejectedValueOnce(new Error('disk interrupted'));
 expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('staged');
 expect(b.stageAuth).not.toHaveBeenCalled();
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 expect(JSON.parse(m.values.get(TARGETS.sync)!).outbox).toEqual(outbox);
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('complete');
 expect(b.stageAuth).toHaveBeenCalledTimes(1);expect(b.complete).toHaveBeenCalledTimes(1);
 expect(canonical(s)).toBe(before);
});
test('native stage interruption resumes only same verified owner/bytes, without new events',async()=>{
 const s=source(),b=bridge(s),m=memory();
 b.stageAuth.mockImplementationOnce(async()=>{b.change({...s,status:'inProgress'});throw Error('interrupted');});
 expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('verified');
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 expect(JSON.parse(m.values.get(TARGETS.sync)!).outbox).toEqual(outbox);
 expect(b.complete).toHaveBeenCalledTimes(1);
});
test('source changes after staged crash: no overwrite or auth transfer',async()=>{
 const s=source(),b=bridge(s),m=memory();
 m.setItem.mockImplementationOnce(async(k,v)=>{m.values.set(k,v);}).mockRejectedValueOnce(Error('interrupted'));
 await runLegacyBootstrap(b,m);
 const changed=source();changed.legacy['becutit.welcome']='0';b.change(changed);
 const before=[...m.values.entries()];m.setItem.mockClear();
 expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect([...m.values.entries()]).toEqual(before);expect(m.setItem).not.toHaveBeenCalled();expect(b.stageAuth).not.toHaveBeenCalled();
});
test('native COMPLETE before final JS journal survives; later RN changes never overwritten',async()=>{
 const b=bridge(),m=memory();
 const write=m.setItem.getMockImplementation()!;
 m.setItem.mockImplementation(async(k,v)=>{
   if(k===MIGRATION_JOURNAL&&JSON.parse(v).phase==='complete')throw Error('interrupted');
   await write(k,v);
 });
 expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('verified');
 m.setItem.mockImplementation(write);
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 expect(b.stageAuth).toHaveBeenCalledTimes(1);
 m.values.set(TARGETS.learning,'new local progress');
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 expect(m.values.get(TARGETS.learning)).toBe('new local progress');
});
test('native COMPLETE without matching durable JS marker never starts',async()=>{
 const b=bridge({status:'complete',ownerId:owner}),m=memory();expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(m.setItem).not.toHaveBeenCalled();
});
test('gate never loads App while pending or blocked; explicit retry opens only verified result',async()=>{
 let finish!:(r:BootstrapResult)=>void;
 const bootstrap=jest.fn<Promise<BootstrapResult>,[]>(()=>new Promise(resolve=>{finish=resolve;}));
 const loadApp=jest.fn(()=>()=>null);
 let renderer!:ReactTestRenderer;
 await act(async()=>{renderer=create(<LegacyUpgradeGate bootstrap={bootstrap} loadApp={loadApp}/>);});
 expect(loadApp).not.toHaveBeenCalled();
 expect(renderer.root.findAllByProps({testID:'legacy-migration-loading'}).length).toBeGreaterThan(0);
 await act(async()=>{finish({status:'blocked',reason:'legacy-owner-unconfirmed'});});
 expect(loadApp).not.toHaveBeenCalled();
 expect(renderer.root.findAllByProps({testID:'legacy-migration-blocked'}).length).toBeGreaterThan(0);
 await act(async()=>{renderer.root.findAllByProps({testID:'legacy-migration-retry'})[0].props.onPress();});
 expect(loadApp).not.toHaveBeenCalled();
 await act(async()=>{finish({status:'ready'});});
 expect(loadApp).toHaveBeenCalledTimes(1);
 await act(async()=>renderer.unmount());
});

test('actual index defers require App until native source is verified',async()=>{
 const native=require('react-native').NativeModules;
 const store=require('@react-native-async-storage/async-storage');
 let resolve!:(value:{status:'none'})=>void;
 native.CuTitLegacyMigration={read:()=>new Promise(r=>{resolve=r;}),stageAuth:jest.fn(),complete:jest.fn()};
 store.getItem.mockResolvedValue(null);
 require('../index');
 expect(mockRegister).toHaveBeenCalledTimes(1);
 expect(mockAppEvaluated).not.toHaveBeenCalled();
 const Entry=mockRegister.mock.calls[0][1]();
 let renderer!:ReactTestRenderer;
 await act(async()=>{renderer=create(<Entry/>);});
 expect(mockAppEvaluated).not.toHaveBeenCalled();
 await act(async()=>{resolve({status:'none'});});
 expect(mockAppEvaluated).toHaveBeenCalledTimes(1);
 await act(async()=>renderer.unmount());
 delete native.CuTitLegacyMigration;
});

test('changed source between initial read and native credential stage fails closed',async()=>{
 const s=source(),changed=source();changed.legacy['becutit.welcome']='0';
 const b=bridge(s),m=memory();b.read.mockResolvedValueOnce(s).mockResolvedValueOnce(changed);
 expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(b.stageAuth).not.toHaveBeenCalled();expect(b.complete).not.toHaveBeenCalled();
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('verified');
});

test('unknown older learner schema blocks with original source unchanged',async()=>{
 const s=source(),raw=JSON.parse(s.legacy['becutit.learner']);raw.version=3;s.legacy['becutit.learner']=JSON.stringify(raw);
 const b=bridge(s),m=memory();
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'blocked',reason:'legacy-version-unsupported'});
 expect(m.setItem).not.toHaveBeenCalled();expect(b.stageAuth).not.toHaveBeenCalled();
});

test('compatible A lesson draft with exact fingerprint is never assigned to B after owner switch',async()=>{
 const found=findLesson('u0al1');expect(found).toBeDefined();
 const lesson=found!.lesson,refs=withTeachCards(lesson),src=getContentSource();
 const lists=[src.words,src.sentences,src.letters,src.rimes,src.syllables,src.media,src.situations,src.stories,src.dialogues];
 // Fixture uses independent algorithm from old savedSession.ts (same old source).
 const hash=(str:string)=>{let h=5381;for(let i=0;i<str.length;i++)h=((h*33)^str.charCodeAt(i))>>>0;return h.toString(36);};
 const stable=(v:unknown)=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
 const ids=(v:unknown,out=new Set<string>())=>{if(typeof v==='string')out.add(v);
 else if(v&&typeof v==='object')for(const child of Object.values(v))ids(child,out);return out;};
 const published=[src.honorificPairs,src.dialectEntries,src.deprecatedLearnerIds];
 const extra=published.some(Boolean)?':'+hash(stable(published)):'';
 const fp=refs.map(ref=>{
   const used=ids(ref);
   const body=lists.flatMap(list=>list.filter(x=>used.has(x.id)).sort((a,b)=>a.id<b.id?-1:1).map(x=>stable(x))).join('');
   return refKey(ref)+':'+hash(body);
 }).join('|')+extra+'#mien:north';
 const s=source(),key='cutit:phien-do:v1:bai:'+lesson.id;
 const queue=refs.map((ref,slot)=>({ref,key:refKey(ref),slot,attempt:1}));
 // A's exact compatible raw draft persists in original localStorage after B gets auth/sync.
 const originalA=JSON.stringify({fp,seedKey:lesson.id,state:{queue,pos:1,firstTry:{},skipped:[],pending:[],off:[],done:queue.length===1,maxRetries:2},answers:['synthetic-A-lesson-answer'],at:Date.now()});
 const original=new Map([[key,originalA]]);
 expect(other).not.toBe(owner);
 const b=bridge({...s,retainedUnownedDraftCount:original.size}),m=memory();
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready',retained:{draftCount:1}});
 expect(JSON.parse(m.values.get(TARGETS.learning)!).drafts).toEqual({});
 const archive=JSON.parse(m.values.get(ARCHIVE_PREFIX+owner)!);
 expect(archive.archive).not.toHaveProperty(key);
 expect(archive.archive.unownedRetained).toEqual({draftCount:1});
 expect(m.values.has(ARCHIVE_PREFIX+other)).toBe(false);
 expect(JSON.stringify([...m.values.values()])).not.toContain('synthetic-A-lesson-answer');
 expect(original.get(key)).toBe(originalA);
 // A compromised bridge returning raw data must stop, not map even a compatible draft.
 const bad=bridge({...s,legacy:{...s.legacy,[key]:originalA},retainedUnownedDraftCount:1}),target=memory();
 expect(await runLegacyBootstrap(bad,target)).toEqual({status:'blocked',reason:'legacy-invalid-data'});
 expect(target.setItem).not.toHaveBeenCalled();expect(bad.stageAuth).not.toHaveBeenCalled();
});

const localGateway=process.env.RN_CONTENT_TEST_GATEWAY;
// Cùng Gateway thật loopback trong CI RN; tuyệt đối không chấp nhận URL mạng ngoài.
(localGateway?it:it.skip)('old ACK lost then migrated exact event UUIDs dedupe on actual isolated Gateway',async()=>{
 const base=new URL(localGateway!);
 expect(['127.0.0.1','localhost']).toContain(base.hostname);
 const post=(path:string,body:unknown,bearer?:string)=>new Promise<unknown>((resolve,reject)=>{
   const payload=JSON.stringify(body);
   const req=httpRequest(new URL(path,base),{
     method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload),...(bearer?{Authorization:'Bearer '+bearer}:{})},
   },res=>{
     const chunks:Buffer[]=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);
     res.on('end',()=>{
       if(res.statusCode!==200&&res.statusCode!==201){reject(new Error('Isolated HTTP '+res.statusCode));return;}
       try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('Invalid isolated response'));}
     });
   });req.on('error',reject);req.end(payload);
 });
 const guest=AuthGuestResponseSchema.parse(await post('/v1/auth/guest',{}));
 const sourceEvent={type:'xp.add',clientEventId:'66666666-6666-4666-8666-666666666666',
  at:day+'T00:00:00.000Z',source:'path',amount:15,day};
 const baseResponse=SyncResponseSchema.parse(await post('/v1/sync',{events:[sourceEvent]},guest.accessToken));
 expect(baseResponse.snapshot.xp.total).toBe(15);
 const lostAck=SyncResponseSchema.parse(await post('/v1/sync',{events:outbox},guest.accessToken));
 expect(lostAck.snapshot.xp.total).toBe(25);
 const old=source();old.ownerId=guest.userId;old.kind='guest';old.legacy['becutit.sync']=JSON.stringify({...sync,owner:guest.userId});
 const plan=mapLegacy(old);
 const migrated=parse(plan,TARGETS.sync);
 const retry=SyncResponseSchema.parse(await post('/v1/sync',{events:migrated.outbox},guest.accessToken));
 expect(retry.accepted).toEqual([]);
 expect(new Set(retry.duplicates)).toEqual(new Set([xpId,attemptId]));
 expect(retry.snapshot.userId).toBe(guest.userId);
 expect(retry.snapshot.xp.total).toBe(25);
 expect(retry.snapshot.attempts).toHaveLength(1);
},30000);

test('native completed owner must match immutable JS migration journal rather than a later account',async()=>{
 const b=bridge(),m=memory();
 await runLegacyBootstrap(b,m);
 const before=[...m.values.entries()];m.setItem.mockClear();
 b.change({status:'complete',ownerId:other});
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'blocked',reason:'legacy-journal-native-mismatch'});
 expect(m.setItem).not.toHaveBeenCalled();expect([...m.values.entries()]).toEqual(before);
 b.change({status:'complete',ownerId:owner});
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 expect(b.stageAuth).toHaveBeenCalledTimes(1);expect(b.complete).toHaveBeenCalledTimes(1);
});

test('actual legacy test-out seed and first attempt are count-only, no XP/events or owner archive contamination',()=>{
 const unit=getCourse().units.find(u=>u.id==='u1')!,refs=unit.testOut,src=getContentSource();
 // Fingerprint algorithm copied independently from the old Web savedSession fixture source.
 const hash=(str:string)=>{let h=5381;for(let i=0;i<str.length;i++)h=((h*33)^str.charCodeAt(i))>>>0;return h.toString(36);};
 const stable=(v:unknown)=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).sort()):x);
 const ids=(v:unknown,out=new Set<string>())=>{if(typeof v==='string')out.add(v);else if(v&&typeof v==='object')for(const child of Object.values(v))ids(child,out);return out;};
 const lists=[src.words,src.sentences,src.letters,src.rimes,src.syllables,src.media,src.situations,src.stories,src.dialogues];
 const published=[src.honorificPairs,src.dialectEntries,src.deprecatedLearnerIds];
 const fp=refs.map(ref=>{
   const used=ids(ref);const body=lists.flatMap(list=>list.filter(x=>used.has(x.id)).sort((a,b)=>a.id<b.id?-1:1).map(x=>stable(x))).join('');
   return refKey(ref)+':'+hash(body);
 }).join('|')+(published.some(Boolean)?':'+hash(stable(published)):'')+'#mien:north';
 let state=startSession(refs,0);
 while(isCard(state.queue[state.pos].ref))state=answerSession(state,{key:state.queue[state.pos].key,correct:true,skipped:false});
 state=answerSession(state,{key:state.queue[state.pos].key,correct:false,skipped:false});
 const key='cutit:phien-do:v1:kiem-tra:u1',s=source();
 const originalA=JSON.stringify({fp,seedKey:'u1-test-3',state,answers:['synthetic-A-test-answer'],weakTones:[],at:Date.now()});
 // Valid seed/proof/expired or malformed content are equally unowned: no raw value crosses.
 const plan=mapLegacy({...s,retainedUnownedDraftCount:1}),mapped=parse(plan,TARGETS.learning);
 expect(mapped.drafts).toEqual({});
 expect(mapped.xpByDay).toEqual({[day]:25});
 expect(parse(plan,TARGETS.sync).outbox).toEqual(outbox);
 expect(parse(plan,ARCHIVE_PREFIX+owner).archive).not.toHaveProperty(key);
 expect(JSON.stringify(plan)).not.toContain('synthetic-A-test-answer');
 for(const raw of [originalA,JSON.stringify({...JSON.parse(originalA),seedKey:'kiem-tra:u1'}),'broken raw']) {
   expect(()=>mapLegacy({...s,legacy:{...s.legacy,[key]:raw},retainedUnownedDraftCount:1})).toThrow('legacy-invalid-data');
 }
});

test('auth-only with unowned drafts opens via count notice, never creates active learning or private draft copies',async()=>{
 const s:Source={status:'ready',ownerId:owner,kind:'account',authOnly:true,legacy:{'becutit.welcome':'1'},retainedUnownedDraftCount:2};
 const b=bridge(s),m=memory();
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready',retained:{draftCount:2}});
 expect(m.values.has(TARGETS.learning)).toBe(false);
 expect(JSON.parse(m.values.get(TARGETS.sync)!)).toMatchObject({owner,outbox:[],replacePending:true});
 expect(JSON.parse(m.values.get(ARCHIVE_PREFIX+owner)!).archive).toEqual({unownedRetained:{draftCount:2}});
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).unownedRetained).toEqual({draftCount:2});
 await acknowledgeRetainedNotice(m);
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 expect(b.stageAuth).toHaveBeenCalledTimes(1);expect(b.complete).toHaveBeenCalledTimes(1);
 b.change({status:'complete',ownerId:owner,retainedUnownedDraftCount:3});
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'blocked',reason:'legacy-journal-native-mismatch'});
});
test.each([null,-1,0.5,'2',2147483648,NaN,Infinity])('invalid retained draft count %s blocks before any target/auth writes',async count=>{
 const b=bridge({...source(),retainedUnownedDraftCount:count as unknown as number}),m=memory();
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'blocked',reason:'legacy-invalid-data'});
 expect(m.setItem).not.toHaveBeenCalled();expect(b.stageAuth).not.toHaveBeenCalled();
});
test('retained draft count stable retry completes; changed count cannot overwrite journal/targets',async()=>{
 const s={...source(),retainedUnownedDraftCount:2},b=bridge(s),m=memory();
 b.stageAuth.mockImplementationOnce(async()=>{b.change({...s,status:'inProgress'});throw Error('interrupted');});
 expect((await runLegacyBootstrap(b,m)).status).toBe('blocked');
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('verified');
 const before=[...m.values.entries()];m.setItem.mockClear();
 b.change({...s,status:'inProgress',retainedUnownedDraftCount:3});
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'blocked',reason:'legacy-journal-owner-mismatch'});
 expect([...m.values.entries()]).toEqual(before);expect(m.setItem).not.toHaveBeenCalled();
 b.change({...s,status:'inProgress'});
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready',retained:{draftCount:2}});
 expect(JSON.parse(m.values.get(TARGETS.learning)!).drafts).toEqual({});
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('complete');
});
test('verified matched owner can open with unowned cache/feedback presence only; source not copied or sent',async()=>{
 const s=source();s.retainedChatHistory=true;s.retainedFeedbackDraft=true;
 const before=canonical(s),b=bridge(s),m=memory();
 const result=await runLegacyBootstrap(b,m);
 expect(result).toEqual({status:'ready',retained:{chat:true,feedback:true}});
 expect(canonical(s)).toBe(before);
 expect(m.values.has('cutit_rn_chat_history_v1:'+owner)).toBe(false);
 expect(m.values.has('cutit_rn_feedback_draft_v1:'+owner)).toBe(false);
 const old=JSON.parse(m.values.get(ARCHIVE_PREFIX+owner)!);
 expect(old.archive.unownedRetained).toEqual({chat:true,feedback:true});
 expect(old.archive).not.toHaveProperty('becutit.feedback.draft');
 expect(JSON.parse(m.values.get(TARGETS.sync)!).outbox).toEqual(outbox);
 expect(JSON.parse(m.values.get(TARGETS.learning)!).xpByDay).toEqual({[day]:25});
 expect(b.stageAuth).toHaveBeenCalledTimes(1);expect(b.complete).toHaveBeenCalledTimes(1);
 const targets=[...m.values.entries()].filter(([k])=>k!==MIGRATION_JOURNAL);
 await acknowledgeRetainedNotice(m);
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'ready'});
 expect([...m.values.entries()].filter(([k])=>k!==MIGRATION_JOURNAL)).toEqual(targets);
 expect(b.stageAuth).toHaveBeenCalledTimes(1);
});

test('retained native completion metadata mismatch remains blocked',async()=>{
 const s=source();s.retainedChatHistory=true;const b=bridge(s),m=memory();
 await runLegacyBootstrap(b,m);
 b.change({status:'complete',ownerId:owner,retainedChatHistory:false});
 m.setItem.mockClear();
 expect(await runLegacyBootstrap(b,m)).toEqual({status:'blocked',reason:'legacy-journal-native-mismatch'});
 expect(m.setItem).not.toHaveBeenCalled();
});

test('honest retention note has stable controls and no content; dismiss opens verified App',async()=>{
 const bootstrap=jest.fn(async():Promise<BootstrapResult>=>({status:'ready',retained:{chat:true,feedback:true,draftCount:2}}));
 const acknowledge=jest.fn(async()=>{});
 const loadApp=jest.fn(()=>()=>null);
 let renderer!:ReactTestRenderer;
 await act(async()=>{renderer=create(<LegacyUpgradeGate bootstrap={bootstrap} loadApp={loadApp} acknowledge={acknowledge}/>);await Promise.resolve();});
 expect(renderer.root.findAllByProps({testID:'legacy-migration-retained'}).length).toBeGreaterThan(0);
 expect(loadApp).not.toHaveBeenCalled();
 const note=JSON.stringify(renderer.toJSON());
 expect(note).toContain('không nhập');
 expect(note).toContain('không hiển thị hoặc tự gửi');
 expect(renderer.root.findAll(n=>String(n.type)==='Text').some(n=>n.children.join('').includes('Có 2 bản nháp bài học hoặc bài kiểm tra cũ chưa xác minh được chủ'))).toBe(true);
 await act(async()=>{renderer.root.findAllByProps({testID:'legacy-migration-retained-dismiss'})[0].props.onPress();await Promise.resolve();});
 expect(acknowledge).toHaveBeenCalledTimes(1);expect(loadApp).toHaveBeenCalledTimes(1);
 await act(async()=>renderer.unmount());
});

const cid='77777777-7777-4777-8777-777777777777';
const textId='88888888-8888-4888-8888-888888888888';
const mediaId='99999999-9999-4999-8999-999999999999';
const ref={ref:'fixture_media',sha256:'a'.repeat(64),size:140000,type:'image/png',name:'fixture.png'};
function ownedSocial():LegacySocialOutboxEnvelope{
 return {version:1,ownerId:owner,storeKey:'items:'+owner,retainedUnknownCount:0,retainedUnownedCount:2,rows:[
  {cid,clientMsgId:textId,kind:'text',body:'fixture saved text',status:'pending',attempts:0,createdAt:Date.now()-100},
  {cid,clientMsgId:mediaId,kind:'image',mediaRef:ref,meta:{width:400,height:350},status:'failed',error:'offline',attempts:2,createdAt:Date.now()},
 ]};
}
function verifiedMedia(){
 const resolveOutboxMedia=jest.fn(async(..._args:Parameters<LegacyMediaVerifier['resolveOutboxMedia']>)=>({uri:'file:///private/fixture.png',name:ref.name,type:ref.type,size:ref.size}));
 return {resolveOutboxMedia};
}
test('owner social ledger is written and read back before auth; media reopened under verified owner before complete',async()=>{
 const s=source();const envelope=ownedSocial();s.legacySocialOutbox=envelope;
 const before=canonical(s),b=bridge(s),m=memory(),media=verifiedMedia();
 const checkStage=b.stageAuth.getMockImplementation()!,checkComplete=b.complete.getMockImplementation()!;
 const key=socialOutboxKey(owner);
 b.stageAuth.mockImplementationOnce(async id=>{
  expect(id).toBe(owner);expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('verified');
  const ledger=JSON.parse(m.values.get(key)!);expect(ledger.ownerId).toBe(owner);expect(ledger.items).toHaveLength(2);
  expect(ledger.items.every((r:unknown)=>Boolean((r as {requiresConfirmation?:boolean}).requiresConfirmation))).toBe(true);
  expect(media.resolveOutboxMedia).not.toHaveBeenCalled();await checkStage(id);
 });
 b.complete.mockImplementationOnce(async id=>{
  expect(media.resolveOutboxMedia).toHaveBeenCalledTimes(1);expect(media.resolveOutboxMedia).toHaveBeenCalledWith(owner,cid,mediaId,ref.ref,ref.sha256,ref.size,ref.type);await checkComplete(id);
 });
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'ready',retained:{socialCount:2}});
 expect(canonical(s)).toBe(before);
 const ledger=JSON.parse(m.values.get(key)!);
 expect(ledger.items.map((r:{clientMsgId:string})=>r.clientMsgId)).toEqual([textId,mediaId]);
 expect(ledger.items[0]).toMatchObject({body:'fixture saved text',status:'failed',requiresConfirmation:true,legacyStatus:'pending'});
 expect(ledger.items[1]).toMatchObject({mediaRef:ref,status:'failed',requiresConfirmation:true,legacyStatus:'failed',legacyError:'offline',attempts:2});
 expect(m.values.has(socialOutboxKey(other))).toBe(false);
 expect(JSON.stringify(m.values.get(ARCHIVE_PREFIX+owner))).not.toContain('fixture saved text');
 expect(JSON.stringify([...m.values.values()])).not.toContain('file:///private/fixture.png');
 expect(JSON.parse(m.values.get(TARGETS.sync)!).outbox).toEqual(outbox);
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'ready',retained:{socialCount:2}});
 expect(b.stageAuth).toHaveBeenCalledTimes(1);expect(media.resolveOutboxMedia).toHaveBeenCalledTimes(1);
 await acknowledgeRetainedNotice(m);
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'ready'});
 b.change({status:'complete',ownerId:owner,retainedUnownedSocialCount:3});
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'blocked',reason:'legacy-journal-native-mismatch'});
});
test('media verification failure blocks startup; same exact source retry, no auto send or duplicate IDs',async()=>{
 const s=source();s.legacySocialOutbox=ownedSocial();
 const b=bridge(s),m=memory(),media=verifiedMedia();
 media.resolveOutboxMedia.mockRejectedValueOnce(Error('native checksum mismatch'));
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'blocked',reason:'legacy-social-media-unavailable'});
 expect(b.complete).not.toHaveBeenCalled();expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('verified');
 const before=m.values.get(socialOutboxKey(owner));const sourceBefore=canonical(s);
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'ready',retained:{socialCount:2}});
 expect(m.values.get(socialOutboxKey(owner))).toBe(before);expect(canonical(s)).toBe(sourceBefore);
 expect(b.complete).toHaveBeenCalledTimes(1);expect(media.resolveOutboxMedia).toHaveBeenCalledTimes(2);
});
test('native complete before JS commit re-verifies exact staged media with original owner',async()=>{
 const s=source();s.legacySocialOutbox=ownedSocial();
 const b=bridge(s),m=memory(),media=verifiedMedia();
 const set=m.setItem.getMockImplementation()!;
 m.setItem.mockImplementation(async(k,v)=>{
  if(k===MIGRATION_JOURNAL&&JSON.parse(v).phase==='complete')throw Error('interrupted before JS complete');
  await set(k,v);
 });
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'blocked',reason:'legacy-storage-unavailable'});
 expect(b.complete).toHaveBeenCalledTimes(1);
 expect(JSON.parse(m.values.get(MIGRATION_JOURNAL)!).phase).toBe('verified');
 m.setItem.mockImplementation(set);
 media.resolveOutboxMedia.mockResolvedValueOnce({uri:'file:///private/fixture.png',name:ref.name,type:ref.type,size:1});
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'blocked',reason:'legacy-social-media-unavailable'});
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'ready',retained:{socialCount:2}});
 expect(b.stageAuth).toHaveBeenCalledTimes(1);expect(b.complete).toHaveBeenCalledTimes(1);
 expect(media.resolveOutboxMedia).toHaveBeenCalledTimes(3);
});
test.each([
 ['wrong owner',()=>({...ownedSocial(),ownerId:other})],
 ['unresolved owned row',()=>({...ownedSocial(),retainedUnknownCount:1})],
 ['unexpected raw unowned data',()=>({...ownedSocial(),unownedRows:['fixture only']})],
 ['missing staged media',()=>({...ownedSocial(),rows:[{cid,clientMsgId:mediaId,kind:'image',attempts:0,status:'pending',createdAt:1}]})],
])('invalid social envelope %s blocks before any target/auth writes',async(_label,getEnvelope)=>{
 const s=source();s.legacySocialOutbox=getEnvelope();const b=bridge(s),m=memory();
 expect(await runLegacyBootstrap(b,m,verifiedMedia())).toEqual({status:'blocked',reason:'legacy-social-recovery-required'});
 expect(m.setItem).not.toHaveBeenCalled();expect(b.stageAuth).not.toHaveBeenCalled();
});
test('count-only unowned queue never imports raw rows; auth-only owner provenance still blocks',async()=>{
 const s=source();s.legacySocialOutbox={...ownedSocial(),rows:[]};
 const m=memory(),b=bridge(s),media=verifiedMedia();
 expect(await runLegacyBootstrap(b,m,media)).toEqual({status:'ready',retained:{socialCount:2}});
 expect(JSON.parse(m.values.get(socialOutboxKey(owner))!).items).toEqual([]);
 expect(media.resolveOutboxMedia).not.toHaveBeenCalled();
 const authOnly:Source={status:'ready',ownerId:owner,kind:'account',authOnly:true,legacy:{},legacySocialOutbox:s.legacySocialOutbox};
 const m2=memory(),b2=bridge(authOnly);
 expect(await runLegacyBootstrap(b2,m2,media)).toEqual({status:'blocked',reason:'legacy-owner-unconfirmed'});
 expect(m2.setItem).not.toHaveBeenCalled();expect(b2.stageAuth).not.toHaveBeenCalled();
});
test('existing owner-specific RN social ledger never overwritten on first migration',async()=>{
 const s=source();s.legacySocialOutbox=ownedSocial();
 const key=socialOutboxKey(owner),m=memory({[key]:'already present'}),b=bridge(s);
 expect(await runLegacyBootstrap(b,m,verifiedMedia())).toEqual({status:'blocked',reason:'legacy-target-exists'});
 expect(m.setItem).not.toHaveBeenCalled();expect(m.values.get(key)).toBe('already present');
});
