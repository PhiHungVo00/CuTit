import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { startWs } from './ws-helpers.mjs';
import { testDbProvider } from './helpers.mjs';
import { WsServerFrameSchema } from '@vietlearning/contracts/api/chat-social';

test('actual owner read advancement invalidates both devices, never peers except consented receipt, never revoked or replay', {timeout:60_000}, async t=>{
  const e=await startWs({dbProvider:testDbProvider(),env:{CHAT_ENABLED:'true',PUSH_PROVIDER:'none',AI_PROVIDER:'none',TTS_PROVIDER:'none',TURN_PROVIDER:'none',AUTH_LOGIN_SLOWDOWN_MS:'0'}});
  t.after(()=>e.close());
  const pass='synthetic-own-read-pass-9x';
  const req=async(method,path,token,body,status=200)=>{
    const r=await fetch('http://127.0.0.1:'+e.port+path,{method,headers:{...(token?{authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'content-type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)})});
    assert.equal(r.status,status,method+' '+path);
    return r.status===204?null:await r.json();
  };
  async function member(name){
    const s=await req('POST','/v1/auth/register',null,{username:name,password:pass});
    await req('PUT','/v1/friends/profile',s.accessToken,{displayName:name});
    await req('PUT','/v1/chat/handle',s.accessToken,{handle:name});
    return s;
  }
  const a=await member('ownreadqa'),b=await member('peerreadqa'),c=await member('otherreadqa');
  const a2=await req('POST','/v1/auth/login',null,{username:'ownreadqa',password:pass});
  assert.equal(a2.userId,a.userId);
  assert.notEqual(e.app.jwt.decode(a.accessToken).fam,e.app.jwt.decode(a2.accessToken).fam);
  const clients=await Promise.all([a,a2,b,c].map(u=>e.ready(u.userId,{token:u.accessToken})));
  const [w1,w2,peer,other]=clients;
  const clear=()=>clients.forEach(w=>{w.frames.length=0;});
  const req0=await req('POST','/v1/friends/requests',b.accessToken,{handle:'ownreadqa'});
  const pair=await req('POST','/v1/friends/requests/'+req0.requestId+'/accept',a.accessToken);
  const conv=await req('POST','/v1/chat/conversations',b.accessToken,{peerFriendshipId:pair.id});
  const cid=conv.id;
  const send=body=>req('POST','/v1/chat/conversations/'+cid+'/messages',b.accessToken,{clientMsgId:randomUUID(),kind:'text',body});
  const unread=u=>req('GET','/v1/chat/conversations/unread',u.accessToken);
  const read=(u,seq,status=204)=>req('POST','/v1/chat/conversations/'+cid+'/read',u.accessToken,{seq},status);
  const hint=f=>f.t==='conv'&&f.cid===cid&&f.change==='unread';
  const receipt=f=>f.t==='read'&&f.cid===cid;
  const counts=async()=>{
    await new Promise(r=>setTimeout(r,250));
    return clients.map(w=>({hints:w.frames.filter(hint).length,receipts:w.frames.filter(receipt).length}));
  };
  const none={hints:0,receipts:0};
  const own={hints:1,receipts:0};
  const ownFrame={t:'conv',cid,change:'unread'};
  const bothHints=async()=>{
    for(const w of [w1,w2]){
      const actual=await w.waitFrame(hint);
      assert.deepEqual(actual,ownFrame,'no peer IDs/private count in owner hint');
      assert.deepEqual(WsServerFrameSchema.parse(actual),ownFrame);
    }
  };
  const m1=await send('synthetic message one'),m2=await send('synthetic message two');
  await w1.waitFrame(f=>f.t==='msg'&&f.message.id===m2.id);
  await w2.waitFrame(f=>f.t==='msg'&&f.message.id===m2.id);
  assert.equal((await unread(a2)).total,2);

  await req('PUT','/v1/chat/settings',a.accessToken,{showReadReceipts:false});clear();
  await read(a,m1.seq);
  await bothHints();
  assert.equal((await unread(a2)).total,1);
  assert.deepEqual(await counts(),[own,own,none,none],'reader opted out, but its own devices still refresh');
  await req('PUT','/v1/chat/settings',a.accessToken,{showReadReceipts:true});clear();
  await read(a,m2.seq);
  await bothHints();
  assert.equal((await unread(a2)).total,0);
  const peerReceipt=await peer.waitFrame(f=>receipt(f)&&f.seq===m2.seq);
  assert.deepEqual(peerReceipt,{t:'read',cid,userId:a.userId,seq:m2.seq});
  assert.deepEqual(await counts(),[own,own,{hints:0,receipts:1},none]);

  clear();await read(a,m2.seq);await read(a,m1.seq);await read(c,m2.seq,403);
  assert.deepEqual(await counts(),[none,none,none,none],'replay, lower and unrelated read emit nothing');
  await req('PUT','/v1/chat/settings',b.accessToken,{showReadReceipts:false});
  const m3=await send('synthetic message three'),m4=await send('synthetic message four');
  await w1.waitFrame(f=>f.t==='msg'&&f.message.id===m4.id);
  await w2.waitFrame(f=>f.t==='msg'&&f.message.id===m4.id);
  assert.ok(m4.seq>m3.seq);
  assert.equal((await unread(a2)).total,2);
  clear();
  await Promise.all([read(a,m4.seq),read(a2,m4.seq)]);
  await bothHints();
  assert.equal((await unread(a2)).total,0);
  assert.deepEqual(await counts(),[own,own,none,none],'simultaneous same read advances once; peer opt-out respected');

  await req('POST','/v1/auth/logout',null,{refreshToken:a2.refreshToken},204);
  assert.equal((await w2.waitClosed()).code,4401);
  const m5=await send('synthetic after revoke');
  await w1.waitFrame(f=>f.t==='msg'&&f.message.id===m5.id);
  clear();
  await read(a2,m5.seq,401);
  assert.equal((await unread(a)).total,1);
  assert.deepEqual(await counts(),[none,none,none,none],'revoked session cannot mutate or trigger owner hint');
  await read(a,m5.seq);
  assert.deepEqual(await w1.waitFrame(hint),ownFrame);
  assert.equal((await unread(a)).total,0);
  assert.deepEqual(await counts(),[own,none,none,none],'active owner device alone receives owner-only hint after sibling revoked');
  assert.equal((await unread(b)).total,0);
  assert.equal((await unread(c)).total,0);
  assert.deepEqual(e.uncaught,[]);
});
