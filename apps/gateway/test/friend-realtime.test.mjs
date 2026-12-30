import test from 'node:test';
import assert from 'node:assert/strict';
import { startWs } from './ws-helpers.mjs';
import { testDbProvider } from './helpers.mjs';
import { issueTokens } from '../dist/services/auth/tokens.js';
import { ADMIN_ENV, createAdmin, enrollFully } from './admin-helpers.mjs';

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const listen = async (s, u, opts = {}) => {
  const c = await s.ready(u.id, opts);
  c.send({ t: 'visibility', foreground: true });
  c.observed = [];
  c.ws.on('message', data => {
    const f = JSON.parse(data.toString());
    if (f.t === 'friend') c.observed.push({ f, at: performance.now() });
  });
  // Wait for the server to process visibility, not merely for client send.
  for (let i = 0; i < 50 && !s.app.realtime.isForeground(u.id); i++) await wait(20);
  assert.ok(s.app.realtime.isForeground(u.id));
  return c;
};
const call = async (s, u, method, path, body) => {
  const r = await fetch('http://127.0.0.1:' + s.port + '/v1' + path, {
    method, headers: { ...(u ? { authorization: 'Bearer ' + s.token(u.id) } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: r.status, body: r.status === 204 ? null : await r.json(), cache: r.headers.get('cache-control') };
};
const requests = async (s, u) => {
  const r = await call(s, u, 'GET', '/friends/requests');
  assert.equal(r.status, 200); assert.equal(r.cache, 'private, no-store');
  return r.body.requests;
};
const friends = async (s, u) => {
  const r = await call(s, u, 'GET', '/friends');
  assert.equal(r.status, 200); return r.body.friends;
};
const fresh = async (s, name) => s.user({ name, handle: 'qa.' + name.toLowerCase() });
const frame = change => ({ t: 'friend', change });
const clear = clients => clients.forEach(c => c.observed.length = 0);

async function transition(clients, recipients, change, perform, verify, label) {
  clear(clients);
  const start = performance.now();
  const r = await perform();
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const until = performance.now() + 3000;
  while (recipients.some(c => !c.observed.length) && performance.now() < until) await wait(15);
  await verify(r.body);
  await wait(100);
  const latency = recipients.map(c => Math.round(c.observed[0]?.at - start));
  for (const c of clients) assert.deepEqual(c.observed.map(o => o.f), recipients.includes(c) ? [frame(change)] : [], label);
  console.log('actual WS ' + label + ': ' + latency.join('/') + ' ms');
  return r.body;
}

test('real foreground sockets: request, duplicate, decline, cancel, accept, remove; owner-only, no push hints, stale/revoked excluded, reconnect REST', async () => {
  const s = await startWs({ dbProvider: testDbProvider(), env: { CHAT_ENABLED: 'true' } });
  try {
    const A = await fresh(s, 'Alpha'), B = await fresh(s, 'Beta'), C = await fresh(s, 'Gamma');
    const a = await listen(s, A), b = await listen(s, B), c = await listen(s, C);
    const hidden = await s.ready(B.id); hidden.observed = [];
    hidden.ws.on('message', raw => { const f = JSON.parse(raw.toString()); if (f.t === 'friend') hidden.observed.push({ f }); });
    const all = [a,b,c,hidden];
    const pushHints = [];
    const unsub = s.app.realtime.subscribe((_ids,f) => { if (f.t === 'friend') pushHints.push(f); });
    const send = () => call(s,A,'POST','/friends/requests',{handle:'qa.beta'});
    const sendStep = label => transition(all,[a,b],'request',send,async r => {
      assert.equal((await requests(s,B))[0].id,r.requestId); assert.deepEqual(await requests(s,C),[]);
    },label);
    let invite = await sendStep('request');
    clear(all);
    assert.equal((await send()).body.requestId,invite.requestId);
    assert.equal((await call(s,C,'POST','/friends/requests/'+invite.requestId+'/accept')).status,404);
    await wait(200); assert.ok(all.every(x=>!x.observed.length), 'duplicate and foreign action emit nothing');
    await transition(all,[a,b],'request',()=>call(s,B,'POST','/friends/requests/'+invite.requestId+'/decline'),async()=>assert.deepEqual(await requests(s,B),[]),'decline');
    invite = await sendStep('request again');
    await transition(all,[a,b],'request',()=>call(s,A,'DELETE','/friends/requests/'+invite.requestId),async()=>assert.deepEqual(await requests(s,B),[]),'cancel');
    clear(all); assert.equal((await call(s,A,'DELETE','/friends/requests/'+invite.requestId)).status,404);
    await wait(200); assert.ok(all.every(x=>!x.observed.length));
    invite = await sendStep('request for acceptance');
    const f = await transition(all,[a,b],'accepted',()=>call(s,B,'POST','/friends/requests/'+invite.requestId+'/accept'),async()=>{
      assert.equal((await friends(s,A)).length,1); assert.equal((await friends(s,B)).length,1); assert.deepEqual(await friends(s,C),[]);
    },'accept');
    await transition(all,[a,b],'removed',()=>call(s,A,'DELETE','/friends/'+f.id),async()=>{
      assert.deepEqual(await friends(s,A),[]); assert.deepEqual(await friends(s,B),[]);
    },'remove');
    clear(all); assert.equal((await call(s,C,'DELETE','/friends/'+f.id)).status,404); await wait(200); assert.ok(all.every(x=>!x.observed.length));
    b.terminate(); const newer = await listen(s,B); assert.deepEqual(await friends(s,B),[]);
    assert.deepEqual(newer.observed,[],'no stale frame replay on reconnect');
    const session = await issueTokens(s.app,s.db,B.id);
    const revoked = await listen(s,B,{token:session.accessToken});
    assert.equal((await call(s,null,'POST','/auth/logout',{refreshToken:session.refreshToken})).status,204);
    assert.equal((await revoked.waitClosed()).code,4401);
    const expired = await listen(s,B,{token:s.token(B.id,{expiresIn:2})});
    // Hub clock advanced without sweeping, prove otherwise-ready expired connection is excluded.
    s.clock.t += 3000;
    await transition([a,newer,c,hidden,revoked,expired],[a,newer],'request',send,async r=>assert.equal((await requests(s,B))[0].id,r.requestId),'expired and revoked sockets excluded');
    assert.deepEqual(pushHints,[], 'foreground invalidation must bypass push subscribers');
    unsub();
  } finally { await s.close(); }
});

test('real code and suggestion paths reuse same postcommit hint, cross accept and retries are idempotent', async () => {
  const s = await startWs({ dbProvider: testDbProvider(), env: { CHAT_ENABLED: 'true' } });
  try {
    const A=await fresh(s,'Delta'), B=await fresh(s,'Echo'), C=await fresh(s,'Foxtrot');
    const a=await listen(s,A),b=await listen(s,B),c=await listen(s,C); const all=[a,b,c];
    const befriend=async (x,y,clients,label)=>{
      const inv=await call(s,x,'POST','/friends/invite');assert.equal(inv.status,200);
      return transition(all,clients,'accepted',()=>call(s,y,'POST','/friends/accept',{code:inv.body.code}),async()=>assert.ok((await friends(s,y)).length),label);
    };
    await befriend(A,C,[a,c],'code A-C');
    await befriend(B,C,[b,c],'code B-C');
    const list=await call(s,A,'GET','/friends/suggestions');assert.equal(list.status,200);
    const suggestion=list.body.suggestions.find(x=>x.displayName==='Echo');assert.ok(suggestion);
    const inv=await transition(all,[a,b],'request',()=>call(s,A,'POST','/friends/suggestions/'+suggestion.id+'/invite'),async r=>assert.equal((await requests(s,B))[0].id,r.requestId),'suggestion');
    clear(all);
    assert.equal((await call(s,A,'POST','/friends/suggestions/'+suggestion.id+'/invite')).body.requestId,inv.requestId);
    await wait(200);assert.ok(all.every(x=>!x.observed.length));
    await transition(all,[a,b],'accepted',()=>call(s,B,'POST','/friends/requests',{handle:'qa.delta'}),async()=>{
      assert.deepEqual(await requests(s,B),[]);assert.equal((await friends(s,A)).length,2);
    },'cross invite');
  } finally { await s.close(); }
});

test('actual admin pause disables new chat sockets and friend requests, permits remove, emits no hidden chat signal', async () => {
  const s = await startWs({ dbProvider: testDbProvider(), env: { ...ADMIN_ENV, CHAT_ENABLED: 'true' } });
  try {
    const A=await fresh(s,'AdminAlpha'), B=await fresh(s,'AdminBeta');
    const a=await listen(s,A), b=await listen(s,B);
    const ctx={app:s.app, db:async()=>s.db, clock:()=>new Date(), state:{now:Date.now()}, invites:{}};
    await createAdmin(ctx,'qa.owner');
    const {accessToken}=await enrollFully(ctx,'qa.owner');
    const update=patch=>s.app.inject({method:'PUT',url:'/admin/v1/settings',headers:{authorization:'Bearer '+accessToken},payload:patch});
    const inv=await call(s,A,'POST','/friends/invite');assert.equal(inv.status,200);
    const fr=await transition([a,b],[a,b],'accepted',()=>call(s,B,'POST','/friends/accept',{code:inv.body.code}),async()=>assert.equal((await friends(s,A)).length,1),'before admin pause');
    const off=await update({chat:false});assert.equal(off.statusCode,200,off.body);assert.equal(off.json().effective.chat,false);
    const denied=s.connect(B.id);await denied.opened;assert.equal(denied.closed.http,404);
    assert.equal((await call(s,A,'GET','/friends')).status,404);
    assert.equal((await call(s,A,'POST','/friends/requests',{handle:'qa.adminbeta'})).status,404);
    clear([a,b]);
    const removed=await call(s,A,'DELETE','/friends/'+fr.id);assert.equal(removed.status,200);assert.equal(removed.body.removed,true);
    await wait(250);assert.deepEqual(a.observed,[]);assert.deepEqual(b.observed,[]);
    console.log('admin chat OFF: new WS 404, ordinary friend routes 404, actual removal 200, preexisting sockets receive zero friend hints');
    const on=await update({chat:null});assert.equal(on.statusCode,200);assert.equal(on.json().effective.chat,true);
    assert.deepEqual(await friends(s,A),[]);assert.deepEqual(await friends(s,B),[]);
  } finally { await s.close(); }
});

test('unconfigured chat keeps legacy friend actions available but actual websocket unavailable', async () => {
  const s=await startWs({dbProvider:testDbProvider(),env:{CHAT_ENABLED:'false'}});
  try {
    const A=await fresh(s,'LegacyAlpha'),B=await fresh(s,'LegacyBeta');
    const denied=s.connect(B.id);await denied.opened;assert.equal(denied.closed.http,404);
    const ret=await call(s,A,'POST','/friends/requests',{handle:'qa.legacybeta'});assert.equal(ret.status,200);assert.equal((await requests(s,B))[0].id,ret.body.requestId);
    const fr=await call(s,B,'POST','/friends/requests/'+ret.body.requestId+'/accept');assert.equal(fr.status,200);
    assert.equal((await call(s,A,'DELETE','/friends/'+fr.body.id)).status,200);
    assert.deepEqual(await friends(s,B),[]);
    console.log('CHAT_ENABLED=false: actual friend request/accept/remove still HTTP200, websocket404; independent realtime unavailable (not bypassed)');
  } finally { await s.close(); }
});
