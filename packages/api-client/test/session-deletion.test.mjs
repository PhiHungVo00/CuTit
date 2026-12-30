import test from 'node:test';
import assert from 'node:assert/strict';
import {createAuthSession} from '../dist/session.js';
import {createNativeAuthSession, AUTH_STORAGE_KEY} from '../dist/sessionNative.js';

const originalFetch=globalThis.fetch;
test.afterEach(()=>{globalThis.fetch=originalFetch;});
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
const owner={userId:a,kind:'account'};
const account=(id=a)=>({userId:id,kind:'account',refreshToken:'fixture-refresh-token-xxxxxxxx',recoveryCode:null,providers:['password']});
const tokens=(id=a)=>({userId:id,accessToken:'fixture-access-'+id,refreshToken:'fixture-refresh-next-'+id,expiresIn:900});
const signed=(id=b)=>({...tokens(id),status:'signed_in',isGuest:false,providers:['password']});
const json=(data,status=200)=>new Response(JSON.stringify(data),{status});
function session(initial=account()){
 const map=new Map(initial?[[AUTH_STORAGE_KEY,JSON.stringify(initial)]]:[]);
 const store={get:async k=>map.get(k)??null,set:async(k,v)=>{map.set(k,v);},remove:async k=>{map.delete(k);}};
 const s=createNativeAuthSession({storage:store,baseUrl:()=> 'http://fixture.test',now:()=>0,locks:null});
 const calls=[],events=[];
 s.onUserChange(e=>events.push(e));
 return {s,map,store,calls,events};
}
function gateway(x,routes){
 globalThis.fetch=async(url,init)=>{
  const path=new URL(url).pathname;
  x.calls.push({path,method:init?.method,authorization:init?.headers?.Authorization});
  const f=routes[path];
  return f?f(init):json({error:'not_found'},404);
 };
}
test('actual confirmed same-owner delete fences active scope and runs cleanup while exact secure credential remains',async()=>{
 const x=session(),order=[];
 gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':()=>{order.push('server-ack');return json({deleteAt:null});}});
 x.s.onUserChange(e=>{if(e.reason==='deletion-confirmed')order.push('invalidate');if(e.reason==='deleted')order.push('removed');});
 x.s.onConfirmedOwnerDeletion(async ctx=>{
  order.push('cleanup');
  assert.deepEqual(ctx,{...owner,reason:'deleted',deleteAt:null});
  assert.equal(JSON.parse(x.map.get(AUTH_STORAGE_KEY)).userId,a);
  assert.equal(await x.s.info(),null);assert.equal(await x.s.hasStoredOwner(a),true);
  await assert.rejects(x.s.getUserToken(owner),e=>e.code==='account_deleted');
 });
 assert.deepEqual(await x.s.deleteAccount('now',owner),{deleteAt:null});
 assert.deepEqual(order,['server-ack','invalidate','cleanup','removed']);
 assert.equal(x.calls.at(-1).authorization,'Bearer '+tokens().accessToken);
 assert.equal(x.map.has(AUTH_STORAGE_KEY),false);
 assert.deepEqual(x.events,[{reason:'deletion-confirmed',userId:null,deletedOwnerId:a},{reason:'deleted',userId:null,deletedOwnerId:a}]);
});
test('explicit account_deleted 401 alone is a confirmed deletion; unrelated 401 does not clean',async()=>{
 for(const error of ['invalid_token','account_locked','account_pending_deletion','account_deleted']){
  const x=session();let cleared=0;
  gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':()=>json({error},401)});
  x.s.onConfirmedOwnerDeletion(async ctx=>{assert.equal(ctx.userId,a);cleared++;});
  if(error==='account_deleted'){
   assert.deepEqual(await x.s.deleteAccount('now',owner),{deleteAt:null});assert.equal(cleared,1);assert.equal(x.map.has(AUTH_STORAGE_KEY),false);
  }else{
   await assert.rejects(x.s.deleteAccount('now',owner),e=>e.code===error);
   assert.equal(cleared,0);assert.equal(x.map.has(AUTH_STORAGE_KEY),true);assert.deepEqual(x.events,[]);
  }
 }
});
test('offline or malformed success response never authorizes cleanup',async()=>{
 for(const reply of [()=>{throw Error('offline');},()=>json({}),()=>json({deleted:false})]){
  const x=session();let cleared=0;
  gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':reply});
  x.s.onConfirmedOwnerDeletion(async()=>{cleared++;});
  await assert.rejects(x.s.deleteAccount('now',owner));
  assert.equal(cleared,0);assert.equal(x.map.has(AUTH_STORAGE_KEY),true);assert.deepEqual(x.events,[]);
 }
});
test('stale expected owner and owner changed by beforeEnd never sends a DELETE or clears anything',async()=>{
 for(const switchInsideHook of [false,true]){
  const x=session();let cleared=0;
  gateway(x,{'/v1/auth/refresh':()=>json(tokens())});
  x.s.onConfirmedOwnerDeletion(async()=>{cleared++;});
  if(switchInsideHook)x.s.onBeforeEnd(async()=>{await x.store.set(AUTH_STORAGE_KEY,JSON.stringify(account(b)));});
  await assert.rejects(x.s.deleteAccount('now',switchInsideHook?owner:{userId:b,kind:'account'}),e=>e.code==='signed_out');
  assert.deepEqual(x.calls,[]);assert.equal(cleared,0);assert.equal(JSON.parse(x.map.get(AUTH_STORAGE_KEY)).userId,switchInsideHook?b:a);
 }
});
test('owner switch during actual DELETE response preserves newer owner and never invokes cleanup as B',async()=>{
 const x=session();let release;let reached;const sent=new Promise(r=>reached=r);let cleared=0;
 gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':()=>{reached();return new Promise(r=>release=r);},'/v1/auth/login':()=>json(signed(b))});
 x.s.onConfirmedOwnerDeletion(async()=>{cleared++;});
 const deleting=x.s.deleteAccount('now',owner);
 await sent;await x.s.login('fixture-user','fixture-password');
 release(json({deleteAt:null}));await assert.rejects(deleting,e=>e.code==='signed_out');
 assert.equal(cleared,0);assert.equal((await x.s.info()).userId,b);
 assert.equal(JSON.parse(x.map.get(AUTH_STORAGE_KEY)).userId,b);
});
test('cleanup failure never restores revoked identity; result honestly reports local pending',async()=>{
 const x=session();
 gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':()=>json({deleteAt:'2026-12-30T00:00:00.000Z'})});
 x.s.onConfirmedOwnerDeletion(async()=>{throw Error('local receipt failed');});
 assert.deepEqual(await x.s.deleteAccount('grace',owner),{deleteAt:'2026-12-30T00:00:00.000Z',localCleanupPending:true});
 assert.equal(await x.s.info(),null);assert.equal(x.map.has(AUTH_STORAGE_KEY),false);
 assert.equal(x.events.at(-1).deletedOwnerId,a);
});
test('remote account_deleted refresh gives exact owner cleanup; invalid refresh has no confirmation',async()=>{
 for(const error of ['account_deleted','invalid_refresh_token']){
  const x=session();const cleaned=[];
  gateway(x,{'/v1/auth/refresh':()=>json({error},401)});
  x.s.onConfirmedOwnerDeletion(async ctx=>{assert.equal(await x.s.info(),null);assert.equal(JSON.parse(x.map.get(AUTH_STORAGE_KEY)).userId,a);cleaned.push(ctx);});
  await assert.rejects(x.s.getUserToken(owner));
  assert.equal(cleaned.length,error==='account_deleted'?1:0);
  if(error==='account_deleted'){assert.deepEqual(cleaned,[{...owner,reason:'remote-deleted',deleteAt:null}]);assert.equal(x.map.has(AUTH_STORAGE_KEY),false);}
  else assert.equal(x.map.has(AUTH_STORAGE_KEY),true);
 }
});
test('regular logout and empty unbound device never call confirmed deletion hook',async()=>{
 const x=session();let cleaned=0;
 gateway(x,{'/v1/auth/logout':()=>new Response(null,{status:204})});
 x.s.onConfirmedOwnerDeletion(async()=>{cleaned++;});
 await x.s.logout();assert.equal(cleaned,0);
 assert.deepEqual(await x.s.deleteAccount(),{deleteAt:null});
 assert.equal(cleaned,0);
 assert.deepEqual(x.events,[{reason:'signed-out',userId:null},{reason:'deleted',userId:null}]);
});
test('no-hook Web old successful response remains compatible, no new lifecycle event',async()=>{
 const map=new Map([[AUTH_STORAGE_KEY,JSON.stringify(account())]]);
 const store={get:async k=>map.get(k)??null,set:async(k,v)=>{map.set(k,v);},remove:async k=>{map.delete(k);}};
 const s=createAuthSession({storage:store,baseUrl:()=> 'http://fixture.test',now:()=>0,locks:null});
 const calls=[],events=[];s.onUserChange(e=>events.push(e));
 const x={s,map,store,calls,events};
 gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':()=>json({deleted:true})});
 assert.deepEqual(await x.s.deleteAccount(),{deleteAt:null});assert.deepEqual(x.events,[{reason:'deleted',userId:null}]);
});

test('metadata-only exact stored owner proof recovers crash after credential removal, never infers corrupt storage absence',async()=>{
 const x=session();
 gateway(x,{});
 assert.equal(await x.s.hasStoredOwner(a),true);assert.equal(await x.s.hasStoredOwner(b),false);
 await x.store.remove(AUTH_STORAGE_KEY);assert.equal(await x.s.hasStoredOwner(a),false);
 await x.store.set(AUTH_STORAGE_KEY,'malformed');
 await assert.rejects(x.s.hasStoredOwner(a),e=>e.kind==='contract');assert.deepEqual(x.calls,[]);
});

test('throwing deletion subscriber cannot stop the other actual owner fences or credential removal',async()=>{
 const x=session();let fenced=0,cleaned=0;
 gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':()=>json({deleteAt:null})});
 x.s.onUserChange(()=>{throw Error('subscriber failed');});
 x.s.onUserChange(e=>{if(e.reason==='deletion-confirmed')fenced++;});
 x.s.onConfirmedOwnerDeletion(async()=>{cleaned++;});
 assert.deepEqual(await x.s.deleteAccount('now',owner),{deleteAt:null,localCleanupPending:true});
 assert.equal(fenced,1);assert.equal(cleaned,1);assert.equal(x.map.has(AUTH_STORAGE_KEY),false);
});
test('actual secure removal failure after server ACK is reported, identity remains logically revoked',async()=>{
 const x=session();
 x.store.remove=async()=>{throw Error('secure storage failed');};
 gateway(x,{'/v1/auth/refresh':()=>json(tokens()),'/v1/me':()=>json({deleteAt:null})});
 x.s.onConfirmedOwnerDeletion(async()=>{});
 await assert.rejects(x.s.deleteAccount('now',owner),e=>e.code==='account_deleted_local_cleanup');
 assert.equal(await x.s.info(),null);assert.equal(await x.s.hasStoredOwner(a),true);
 await assert.rejects(x.s.getUserToken(owner),e=>e.code==='account_deleted');
});
