import {mapLegacy, TARGETS, ARCHIVE_PREFIX, type Source} from '../src/migration/legacyMap';
import {runLegacyBootstrap, type MigrationStorage} from '../src/migration/legacyBootstrap';
import rich from '../scripts/migration-fixture/legacy/rich-source.json';

const fixed=['becutit.learner','becutit.progress','becutit.device','becutit.sync','becutit.welcome','becutit.learner-tour','becutit.theme','becutit.toneGym'];
const old=rich.rich;
const owner=rich.auth.userId;
const src:Source={status:'ready',ownerId:owner,kind:'account',legacy:Object.fromEntries(Object.entries(old).filter(([k])=>fixed.includes(k))),retainedChatHistory:true,retainedFeedbackDraft:true,retainedUnownedDraftCount:2};
const day='2026-12-28';
test('actual old save-store output has real completed/repeated lesson, testout, quest, feedback, chat, drafts and 12 unique queued events',()=>{
 const progress=JSON.parse(old['becutit.progress']).state, sync=JSON.parse(old['becutit.sync']);
 expect(progress).toMatchObject({xpByDay:{[day]:73},lessons:{u0al1:{best:1,times:2}},lessonsDone:2,testedOut:{u1:expect.any(String)},dailyGoal:15,dailyQuest:{day,bits:7}});
 expect(sync.outbox).toHaveLength(12);
 expect(new Set(sync.outbox.map((e:{clientEventId:string})=>e.clientEventId)).size).toBe(12);
 expect(sync.outbox).toContainEqual(expect.objectContaining({type:'lesson.progress',lessonId:'testout:u1',score:100}));
 for(const k of ['cutit:phien-do:v1:bai:u0al7','cutit:phien-do:v1:kiem-tra:u2'] as const){
  expect(JSON.parse(old[k])).toMatchObject({state:{pos:1,done:false},fp:expect.any(String)});
 }
 expect(rich.chat.conversations).toHaveLength(1);
 expect(rich.chat.messages).toHaveLength(1);
 expect(rich.chat.messages[0]).toMatchObject({conversationId:rich.chat.conversations[0].id,kind:'text',role:'user'});
 expect(JSON.parse(old['becutit.feedback.draft'])).toMatchObject({kind:'idea'});
});
test('mapper preserves actual old rich owned progress/events, but never copies old unowned chat, feedback or draft content',()=>{
 const before=JSON.stringify(src);
 const plan=mapLegacy(src);
 const learning=JSON.parse(plan.records[TARGETS.learning]), sync=JSON.parse(plan.records[TARGETS.sync]), device=JSON.parse(plan.records[TARGETS.device]);
 expect(learning).toMatchObject({xpByDay:{[day]:73},lessons:{u0al1:{best:1,times:2}},lessonsDone:2,lessonsByDay:{[day]:2},
 testedOut:{u1:expect.any(String)},studySecondsByDay:{[day]:960},lessonQuestDay:day,reviewedQuestDay:day,advancedQuestDay:day,toneStats:{huyen:{n:2,sum:175}},drafts:{}});
 expect(device).toMatchObject({dailyGoal:15,studyReminder:1165,voiceConsent:false,cameraConsent:false,listening:false,sfx:false});
 expect(sync.owner).toBe(owner);
 expect(sync.outbox).toEqual(JSON.parse(old['becutit.sync']).outbox);
 expect(plan.unownedRetained).toEqual({chat:true,feedback:true,draftCount:2});
 const text=JSON.stringify(plan.records);
 expect(text).not.toContain('synthetic rich retained old chat');
 expect(text).not.toContain('synthetic rich retained feedback only');
 expect(text).not.toContain('cutit:phien-do:v1:');
 expect(text).not.toContain(rich.auth.refreshToken);
 expect(JSON.parse(plan.records[ARCHIVE_PREFIX+owner]).archive.unownedRetained).toEqual({chat:true,feedback:true,draftCount:2});
 expect(JSON.stringify(src)).toBe(before);
});
test('known device-only old source exists without auth or learner store; a native failure still leaves all RN stores untouched',async()=>{
 expect(Object.keys(rich.deviceOnly).sort()).toEqual(['becutit.device','becutit.learner-tour','becutit.welcome']);
 expect(JSON.parse(rich.deviceOnly['becutit.device']).state.sfx).toBe(false);
 // The bridge may still hold if native cannot prove safe key classification.
 // Regardless of the failure reason, the actual JS gate must not write or attach data.
 const bridge={read:async()=>({status:'blocked' as const,reason:'legacy-owner-unknown'}),stageAuth:jest.fn(),complete:jest.fn()};
 const storage:MigrationStorage={getItem:jest.fn(async()=>null),getAllKeys:jest.fn(async()=>[]),setItem:jest.fn()};
 expect(await runLegacyBootstrap(bridge,storage)).toEqual({status:'blocked',reason:'legacy-owner-unknown'});
 expect(storage.setItem).not.toHaveBeenCalled();
 expect(bridge.stageAuth).not.toHaveBeenCalled();
 expect(bridge.complete).not.toHaveBeenCalled();
});

test('device-only ownerless native none opens safely without inventing owner or writing migration data',async()=>{
 const bridge={read:async()=>({status:'none' as const}),stageAuth:jest.fn(),complete:jest.fn()};
 const storage:MigrationStorage={getItem:jest.fn(async()=>null),getAllKeys:jest.fn(async()=>[]),setItem:jest.fn()};
 expect(await runLegacyBootstrap(bridge,storage)).toEqual({status:'ready'});
 expect(storage.setItem).not.toHaveBeenCalled();expect(bridge.stageAuth).not.toHaveBeenCalled();expect(bridge.complete).not.toHaveBeenCalled();
});

const localGateway=process.env.RN_CONTENT_TEST_GATEWAY;
(localGateway?test:test.skip)('actual old rich event queue applied once to real isolated Gateway, lost ACK then migrated replay has zero new events',async()=>{
 const {request:httpRequest}=require('node:http') as typeof import('node:http');
 const {AuthGuestResponseSchema,SyncResponseSchema}=require('@vietlearning/contracts/api/account') as typeof import('@vietlearning/contracts/api/account');
 const base=new URL(localGateway!);
 expect(['127.0.0.1','localhost']).toContain(base.hostname);
 const post=(path:string,data:unknown,bearer?:string)=>new Promise<unknown>((resolve,reject)=>{
  const payload=JSON.stringify(data),req=httpRequest(new URL(path,base),{method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(payload),...(bearer?{Authorization:'Bearer '+bearer}:{})}},res=>{
   const chunks:Buffer[]=[];res.on('data',x=>chunks.push(x));res.on('error',reject);res.on('end',()=>{
    if(res.statusCode!==200&&res.statusCode!==201){reject(Error('Isolated HTTP '+res.statusCode));return;}
    try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('Invalid isolated response'));}
   });
  });req.on('error',reject);req.end(payload);
 });
 const guest=AuthGuestResponseSchema.parse(await post('/v1/auth/guest',{}));
 const oldQueue=JSON.parse(old['becutit.sync']);
 const source={...src,ownerId:guest.userId,kind:'guest' as const,legacy:{...src.legacy,'becutit.sync':JSON.stringify({...oldQueue,owner:guest.userId})}};
 const accepted=SyncResponseSchema.parse(await post('/v1/sync',{events:oldQueue.outbox},guest.accessToken));
 expect(new Set(accepted.accepted)).toEqual(new Set(oldQueue.outbox.map((e:{clientEventId:string})=>e.clientEventId)));
 expect(accepted.duplicates).toEqual([]);
 expect(accepted.snapshot).toMatchObject({userId:guest.userId,xp:{total:73,byDay:{[day]:73}},activity:{[day]:960},progressState:{lessonsDone:2,dailyGoal:15}});
 expect(accepted.snapshot.lessons).toEqual(expect.arrayContaining([expect.objectContaining({lessonId:'u0al1',bestScore:100,status:'completed'}),expect.objectContaining({lessonId:'testout:u1',bestScore:100,status:'completed'})]));
 expect(accepted.snapshot.attempts).toHaveLength(1);
 // The old server ACK is treated as lost: the original old owner-bound pending UUIDs remain.
 const mapped=JSON.parse(mapLegacy(source).records[TARGETS.sync]);
 const retry=SyncResponseSchema.parse(await post('/v1/sync',{events:mapped.outbox},guest.accessToken));
 expect(retry.accepted).toEqual([]);
 expect(new Set(retry.duplicates)).toEqual(new Set(accepted.accepted));
 expect(retry.snapshot).toEqual(accepted.snapshot);
},30000);
