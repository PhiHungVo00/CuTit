import test from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { schema } from '../dist/db/client.js';
import { randomUUID } from 'node:crypto';
import { FriendRequestSchema } from '@vietlearning/contracts/api';
import { startWs } from './ws-helpers.mjs';
import { testDbProvider } from './helpers.mjs';
import { ADMIN_ENV, createAdmin, enrollFully } from './admin-helpers.mjs';

const fresh = (s,name) => s.user({name,handle:'qa.'+name.toLowerCase()});
async function call(s,u,method,path,body) {
  const res=await fetch('http://127.0.0.1:'+s.port+'/v1'+path,{method,headers:{...(u?{authorization:'Bearer '+s.token(u.id)}:{}),...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
  return {status:res.status,body:await res.json(),cache:res.headers.get('cache-control')};
}
async function ok(s,u,method,path,body) {
  const r=await call(s,u,method,path,body);assert.equal(r.status,200,JSON.stringify(r.body));return r.body;
}
async function lists(s,u) {
  const r=await call(s,u,'GET','/friends/requests');
  assert.equal(r.status,200);assert.equal(r.cache,'private, no-store');return r.body;
}
const emptyOutgoing = async (s,u) => assert.deepEqual((await lists(s,u)).outgoing,[]);
const send=(s,a,b)=>ok(s,a,'POST','/friends/requests',{handle:'qa.'+b.toLowerCase()});
async function befriend(s,a,b) {
  const inv=await ok(s,a,'POST','/friends/invite');
  await ok(s,b,'POST','/friends/accept',{code:inv.code});
}
const suggestion=(s,a)=>ok(s,a,'GET','/friends/suggestions');
const fakeOldContract=z.object({requests:z.array(FriendRequestSchema)});

test('owner-only pending sent list supports cross-device real cancellation, privacy label gating, decline and acceptance', async()=>{
  const s=await startWs({dbProvider:testDbProvider(),env:{...ADMIN_ENV,CHAT_ENABLED:'true'}});
  try{
    const A=await fresh(s,'Alpha'),B=await fresh(s,'Beta'),C=await fresh(s,'Gamma');
    await befriend(s,A,C);await befriend(s,B,C);
    const [candidate]=(await suggestion(s,A)).suggestions;assert.equal(candidate.displayName,'Beta');
    const invite=await ok(s,A,'POST','/friends/suggestions/'+candidate.id+'/invite');
    const current=await lists(s,A);
    assert.equal(current.requests.length,0);
    assert.deepEqual(current.outgoing,[{requestId:invite.requestId,createdAt:current.outgoing[0].createdAt,displayName:'Beta',suggestionId:candidate.id}]);
    // Old client schema still parses original incoming list and ignores optional new field.
    assert.deepEqual(fakeOldContract.parse(current),{requests:[]});
    const received=await lists(s,B);
    assert.equal(received.requests[0].id,invite.requestId);assert.deepEqual(received.outgoing,[]);
    assert.deepEqual(await lists(s,C),{requests:[],outgoing:[]});
    assert.equal((await call(s,null,'GET','/friends/requests')).status,401);
    assert.equal((await call(s,C,'DELETE','/friends/requests/'+invite.requestId)).status,404);
    assert.equal((await call(s,B,'DELETE','/friends/requests/'+invite.requestId)).status,404);
    assert.ok(!JSON.stringify(current.outgoing).includes(B.id),'no peer identifier');
    assert.ok(!JSON.stringify(current.outgoing).includes('qa.beta'),'no handle');
    assert.ok(!JSON.stringify(current.outgoing).includes('Gamma'),'no mutual names');
    assert.equal((await suggestion(s,A)).suggestions.length,0,'pending still excluded from discoverable suggestions');
    // Real owner settings pause only suggestions; outgoing cancellation remains available, labels suppressed.
    const ctx={app:s.app,db:async()=>s.db,clock:()=>new Date(),state:{now:Date.now()},invites:{}};
    await createAdmin(ctx,'qa.owner');
    const {accessToken}=await enrollFully(ctx,'qa.owner');
    const set=patch=>s.app.inject({method:'PUT',url:'/admin/v1/settings',headers:{authorization:'Bearer '+accessToken},payload:patch});
    const off=await set({friendSuggestions:false});assert.equal(off.statusCode,200);assert.equal(off.json().effective.friendSuggestions,false);
    assert.deepEqual((await lists(s,A)).outgoing,[{requestId:invite.requestId,createdAt:current.outgoing[0].createdAt}]);
    const on=await set({friendSuggestions:null});assert.equal(on.statusCode,200);assert.equal(on.json().effective.friendSuggestions,true);
    assert.deepEqual((await lists(s,A)).outgoing,current.outgoing);
    // Preserve owner cancellation without newly exposing the target's name after privacy change.
    await ok(s,B,'PUT','/chat/settings',{suggestible:false});
    await ok(s,B,'PUT','/friends/profile',{displayName:'Private new name'});
    assert.deepEqual((await lists(s,A)).outgoing,[{requestId:invite.requestId,createdAt:current.outgoing[0].createdAt}]);
    await ok(s,A,'DELETE','/friends/requests/'+invite.requestId);
    await emptyOutgoing(s,A);assert.deepEqual((await lists(s,B)).requests,[]);
    await ok(s,B,'PUT','/chat/settings',{suggestible:true});
    const [again]=(await suggestion(s,A)).suggestions;
    assert.equal(again.id,candidate.id);
    const invite2=await ok(s,A,'POST','/friends/suggestions/'+again.id+'/invite');
    await ok(s,B,'POST','/friends/requests/'+invite2.requestId+'/decline');
    await emptyOutgoing(s,A);assert.deepEqual((await lists(s,B)).requests,[]);
    // Declined history cannot be used to discover via suggestion even when direct handle re-invite is allowed.
    const direct=await send(s,A,'Beta');
    const [generic]=(await lists(s,A)).outgoing;
    assert.deepEqual(generic,{requestId:direct.requestId,createdAt:generic.createdAt});
    await ok(s,B,'POST','/friends/requests/'+direct.requestId+'/accept');
    await emptyOutgoing(s,A);assert.deepEqual((await lists(s,B)).requests,[]);
    assert.deepEqual(await lists(s,C),{requests:[],outgoing:[]});
  }finally{await s.close()}
});

test('direct handle pending request without shared friend path has generic cancel row only; both owners isolated',async()=>{
  const s=await startWs({dbProvider:testDbProvider(),env:{CHAT_ENABLED:'true'}});
  try{
    const A=await fresh(s,'Delta'),B=await fresh(s,'Echo'),C=await fresh(s,'Foxtrot');
    assert.equal((await suggestion(s,A)).suggestions.length,0);
    const req=await send(s,A,'Echo');const [row]=(await lists(s,A)).outgoing;
    assert.deepEqual(row,{requestId:req.requestId,createdAt:row.createdAt});
    await ok(s,B,'PUT','/chat/settings',{discoverable:false});
    assert.deepEqual((await lists(s,A)).outgoing,[row]);
    assert.deepEqual(await lists(s,C),{requests:[],outgoing:[]});
    assert.equal((await call(s,C,'DELETE','/friends/requests/'+row.requestId)).status,404);
    await ok(s,A,'DELETE','/friends/requests/'+row.requestId);
    await emptyOutgoing(s,A);assert.deepEqual((await lists(s,B)).requests,[]);
    await ok(s,B,'PUT','/chat/settings',{discoverable:true});
    const second=await send(s,A,'Echo');assert.equal((await lists(s,A)).outgoing[0].requestId,second.requestId);
    await ok(s,B,'PUT','/chat/blocks/'+A.id);
    await emptyOutgoing(s,A);assert.deepEqual((await lists(s,B)).requests,[]);
    assert.equal((await call(s,A,'DELETE','/friends/requests/'+second.requestId)).status,404);
    assert.equal((await call(s,A,'POST','/friends/requests',{handle:'qa.echo'})).status,404);
  }finally{await s.close()}
});

test('over 100 legitimate historical pending rows: owner-only stable cursor, no duplicate, oldest row cancellable after cursor resolved',async()=>{
  const s=await startWs({dbProvider:testDbProvider(),env:{CHAT_ENABLED:'true'}});
  try{
    const A=await fresh(s,'LongHistory'), B=await fresh(s,'Unrelated');
    // Seed synthetic pending rows across six days (under 20 sends/day), no real data.
    const ids=Array.from({length:105},()=>randomUUID());
    const users=await s.db.insert(schema.users).values(ids.map(id=>({id,isGuest:false,isAdult:true,ageDeclaredAt:new Date()}))).returning({id:schema.users.id});
    const requestRows=await s.db.insert(schema.friendRequests).values(users.map((u,i)=>({
      fromUserId:A.id,toUserId:u.id,createdAt:new Date(Date.UTC(2026,10,1+Math.floor(i/20)))
    }))).returning({id:schema.friendRequests.id});
    const nowFirst=await lists(s,A);assert.equal(nowFirst.outgoing.length,100);assert.ok(nowFirst.outgoingNext);
    assert.equal(nowFirst.outgoing.at(-1).requestId,nowFirst.outgoingNext);
    const wrong=await call(s,B,'GET','/friends/requests?outgoingBefore='+nowFirst.outgoingNext);
    const missing=await call(s,B,'GET','/friends/requests?outgoingBefore='+randomUUID());
    assert.deepEqual(wrong,missing);assert.equal(wrong.status,404);
    assert.equal((await call(s,A,'GET','/friends/requests?outgoingBefore=invalid')).status,400);
    assert.deepEqual(await lists(s,B),{requests:[],outgoing:[]});
    // A real cancel resolves the cursor item after page 1; page 2 must still be traversable.
    await ok(s,A,'DELETE','/friends/requests/'+nowFirst.outgoingNext);
    const next=await ok(s,A,'GET','/friends/requests?outgoingBefore='+nowFirst.outgoingNext);
    assert.equal(next.outgoing.length,5);assert.equal(next.outgoingNext,undefined);
    const seen=[...nowFirst.outgoing,...next.outgoing].map(x=>x.requestId);
    assert.equal(new Set(seen).size,105);
    assert.deepEqual(new Set(seen),new Set(requestRows.map(x=>x.id)));
    assert.ok([...nowFirst.outgoing,...next.outgoing].every(x=>!x.displayName&&!x.suggestionId),'no hidden target data');
    const oldest=next.outgoing.at(-1).requestId;
    assert.equal((await call(s,B,'DELETE','/friends/requests/'+oldest)).status,404);
    await ok(s,A,'DELETE','/friends/requests/'+oldest);
    assert.equal((await ok(s,A,'GET','/friends/requests?outgoingBefore='+nowFirst.outgoingNext)).outgoing.length,4);
    console.log('actual104 pending after cursor cancellation: 100 first-page pre-resolution + 5 older, no duplicates, foreign cursor404, oldest cancel200');
  }finally{await s.close()}
});
