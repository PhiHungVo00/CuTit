let mockSession:AuthSession;
jest.mock('@react-native-async-storage/async-storage',()=>{
 const values = new Map<string,string>();
 return {__esModule:true,__fixtureValues:values,default:{
  getItem:async(k:string)=>values.get(k)??null,
  setItem:async(k:string,v:string)=>{values.set(k,v);},
  removeItem:async(k:string)=>{values.delete(k);},
 }};
});
jest.mock('../src/auth/session',()=>({get session(){return mockSession;},onAccountLocked:()=>()=>{}}));
jest.mock('../src/auth/deleteAccount',()=>({isDeletingAccount:()=>false}));
jest.mock('../src/auth/localAccountData',()=>({clearLocalAccountData:async()=>undefined}));
jest.mock('../src/auth/accountExport',()=>({clearAccountExports:async()=>undefined}));
jest.mock('../src/auth/ownerDeletionCleanup',()=>({markOwnerLearningCleanup:async()=>undefined}));
jest.mock('../src/chat/historyStore',()=>({clearLocalChatHistory:async()=>undefined}));
jest.mock('../src/audio/playSample',()=>({
  getSpeechPreferences:async()=>({dialect:'north',voiceId:'north',speed:1}),
  getCachedSpeechPreferences:()=>({dialect:'north',voiceId:'north',speed:1}),
  setSpeechPreferences:()=>undefined, subscribeSpeechPreferences:()=>()=>undefined,
  playSample:jest.fn(async()=>undefined),stopSample:jest.fn(),
}));
jest.mock('../src/audio/appAudio',()=>({playSfx:jest.fn(),triggerHaptic:jest.fn()}));
jest.mock('../src/lesson/DailyQuestReview',()=>({DAILY_QUEST_PREVIEW:false,DailyQuestPanel:()=>null}));

import React from 'react';
import ReactTestRenderer,{act,type ReactTestRenderer as Tree} from 'react-test-renderer';
import { request as httpRequest } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createAuthSession,type AuthSession } from '@vietlearning/api-client/session';
import { configureGateway,request } from '@vietlearning/api-client';
import { SyncResponseSchema,type SyncEvent } from '@vietlearning/contracts/api';
import { calculateSM2 } from '@vietlearning/shared';
import { ProgressSubScreen } from '../src/more/ProgressSubScreen';
import { addCard,getLearningState,retryLearningSave,waitForLearningHydration } from '../src/lesson/learningStore';
import { readDeviceSettings } from '../src/more/deviceSettings';
import * as sync from '../src/sync/syncEngine';


const mockStorage:Map<string,string>=jest.requireMock('@react-native-async-storage/async-storage').__fixtureValues;
const BASE=process.env.RN_CONTENT_TEST_GATEWAY;
const wire:{events:SyncEvent[];accepted:string[];owner?:string;status:number}[]=[];
async function loopbackFetch(url:string|URL,init?:RequestInit):Promise<Response>{
 if(!BASE||!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE)||new URL(String(url)).origin!==BASE)throw Error('isolated Gateway only');
 const payload=typeof init?.body==='string'?init.body:undefined;
 return new Promise((resolve,reject)=>{
  const q=httpRequest(String(url),{method:init?.method??'GET',headers:{...(init?.headers as Record<string,string>|undefined),...(payload?{'Content-Length':String(Buffer.byteLength(payload))}:{})}},res=>{
   const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('end',()=>{
    const text=Buffer.concat(chunks).toString('utf8'),status=res.statusCode??500;
    if(new URL(String(url)).pathname==='/v1/sync'&&text){const data=JSON.parse(text);wire.push({events:payload?JSON.parse(payload).events:[],accepted:data.accepted??[],owner:data.snapshot?.userId,status});}
    resolve({ok:status>=200&&status<300,status,json:async()=>JSON.parse(text),text:async()=>text} as Response);
   });
  });q.on('error',reject);q.end(payload);
 });
}
function press(tree:Tree,id:string){
 const node=tree.root.findAllByProps({testID:id}).find(n=>typeof n.props.onPress==='function');
 expect(node).toBeDefined();act(()=>node!.props.onPress());
}

(BASE?test:test.skip)('real rendered Progress grade4 -> persisted SM2 -> actual owner-bound Gateway SRS ACK, no XP/attempt',async()=>{
 const originalFetch=globalThis.fetch;
 (globalThis as unknown as {fetch:typeof loopbackFetch}).fetch=loopbackFetch;
 const credentials=new Map<string,string>();let tree:Tree|undefined;
 try{
  mockSession=createAuthSession({storage:{get:async k=>credentials.get(k)??null,set:async(k,v)=>{credentials.set(k,v);},remove:async k=>{credentials.delete(k);}},baseUrl:()=>BASE!,locks:null});
  configureGateway({baseUrl:BASE!,timeoutMs:10000});
  await waitForLearningHydration();await readDeviceSettings();
  await mockSession.register('review'+randomUUID().replace(/-/g,'').slice(0,9),'Fixture-'+randomUUID()+'-a1!');
  const owner=await mockSession.info();if(owner?.kind!=='account')throw Error('actual fixture account required');
  expect(await sync.flush({pull:true})).toBe(true);
  const id='drill:review-'+randomUUID();
  const at=new Date(Date.now()-86_400_000);
  addCard({itemRef:id,front:'ngô',back:'corn',source:'drill'},at);
  expect(await sync.flush({pull:true})).toBe(true);
  const before=getLearningState().srs[id];
  const grade4=calculateSM2(before.ease,before.intervalDays,before.repetitions,4,new Date());
  const grade5=calculateSM2(before.ease,before.intervalDays,before.repetitions,5,new Date());
  expect(grade4.ease).not.toBe(grade5.ease);
  const start=wire.length;
  await act(async()=>{tree=ReactTestRenderer.create(<ProgressSubScreen open={()=>{}} onBack={()=>{}}/>);await Promise.resolve();});
  press(tree!,'progress-review-due');press(tree!,'progress-review-flip');press(tree!,'progress-review-grade-4');
  const local=getLearningState().srs[id];
  expect(local).toMatchObject({ease:grade4.ease,intervalDays:grade4.intervalDays,repetitions:grade4.repetitions});
  expect(local.ease).not.toBe(grade5.ease);
  expect(getLearningState().xpByDay).toEqual({});
  expect(getLearningState().attempts).toEqual([]);
  await retryLearningSave();
  const disk=JSON.parse(mockStorage.get('cutit_rn_learning_v1')!);
  expect(disk.srs[id]).toEqual(local);
  await act(async()=>{expect(await sync.flush({pull:true})).toBe(true);});
  const gradeWire=wire.slice(start).filter(x=>x.owner===owner.userId&&x.status===200);
  const updates=gradeWire.flatMap(x=>x.events.map(e=>({event:e,accepted:x.accepted.includes(e.clientEventId)}))).filter(x=>x.event.type==='srs.upsert'&&x.event.card.itemRef===id);
  expect(updates).toHaveLength(1);
  expect(updates[0]).toMatchObject({accepted:true,event:{type:'srs.upsert',card:{itemRef:id,ease:local.ease,intervalDays:local.intervalDays,repetitions:local.repetitions,dueAt:local.dueAt}}});
  expect(gradeWire.flatMap(x=>x.events).some(e=>e.type==='xp.add'||e.type==='attempt.add')).toBe(false);
  const final=await request('/v1/sync',{method:'POST',schema:SyncResponseSchema,body:{events:[]},getToken:()=>mockSession.getAccountToken(owner.userId)});
  expect(final?.snapshot.userId).toBe(owner.userId);
  expect(final?.snapshot.srs.find(c=>c.itemRef===id)).toMatchObject({ease:local.ease,intervalDays:local.intervalDays,repetitions:local.repetitions,dueAt:local.dueAt});
  expect(final?.snapshot.xp.total).toBe(0);expect(final?.snapshot.attempts).toEqual([]);
  expect(getLearningState().srs[id]).toEqual(local);
 }finally{
  if(tree) act(()=>tree!.unmount());
  sync.stopAccountSync();globalThis.fetch=originalFetch;
 }
},60000);
