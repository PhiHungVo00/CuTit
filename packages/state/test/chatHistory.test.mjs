import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as state from '../dist/index.js';
import { MAX_CONVERSATIONS, AI_PROVIDERS_VERSION, forOwner } from '../dist/chatHistory/index.js';
const {
  listConversations, createConversation, appendMessage, promoteFailedUser,
  recentMessages, renameConversation, setSummary, deleteConversation, deleteAll
} = forOwner('qa-history-default', () => true);

const msg = (conversationId, text, role = 'user') => ({ conversationId, role, kind: 'text', text, status: 'sent' });

test('hằng số', () => {
  assert.equal(MAX_CONVERSATIONS, 500);
  assert.equal(AI_PROVIDERS_VERSION, 3);
  assert.equal(state.AI_PROVIDERS_VERSION, AI_PROVIDERS_VERSION);
});

test('tạo 501 cuộc ⇒ còn 500, cuộc cũ nhất bị xóa', async () => {
  await deleteAll();
  const first = await createConversation({});
  for (let i = 0; i < 500; i++) await createConversation({});
  const list = await listConversations();
  assert.equal(list.length, 500);
  assert.ok(!list.some((c) => c.id === first.id));
});

test('xóa cuộc cũ nhất cũng xóa tin của nó', async () => {
  await deleteAll();
  const first = await createConversation({});
  await appendMessage(msg(first.id, 'xin chào'));
  for (let i = 0; i < 500; i++) await createConversation({});
  assert.deepEqual(await recentMessages(first.id, 10), []);
});

test('recentMessages trả đúng N tin cuối theo thứ tự thời gian', async () => {
  await deleteAll();
  const c = await createConversation({});
  for (let i = 0; i < 150; i++) await appendMessage(msg(c.id, `t${i}`, i % 2 ? 'tutor' : 'user'));
  const r = await recentMessages(c.id, 10);
  assert.deepEqual(r.map((m) => m.text), Array.from({ length: 10 }, (_, i) => `t${140 + i}`));
});

test('tiêu đề mặc định = 40 ký tự đầu tin người dùng đầu tiên', async () => {
  await deleteAll();
  const c = await createConversation({});
  await appendMessage(msg(c.id, 'Bé chào Cu Tít', 'tutor'));
  assert.equal((await listConversations())[0].title, '');
  const long = 'a'.repeat(60);
  await appendMessage(msg(c.id, long));
  await appendMessage(msg(c.id, 'tin thứ hai'));
  assert.equal((await listConversations())[0].title, 'a'.repeat(40));
});

test('đổi tên không bị tin mới ghi đè', async () => {
  await deleteAll();
  const c = await createConversation({});
  await renameConversation(c.id, 'Tên tôi đặt');
  await appendMessage(msg(c.id, 'tin đầu'));
  assert.equal((await listConversations())[0].title, 'Tên tôi đặt');
});

test('deleteAll ⇒ danh sách rỗng; deleteConversation xóa một cuộc', async () => {
  await deleteAll();
  const a = await createConversation({});
  const b = await createConversation({ scenarioId: 'k1' });
  assert.equal(b.scenarioId, 'k1');
  await deleteConversation(a.id);
  assert.deepEqual((await listConversations()).map((c) => c.id), [b.id]);
  await deleteAll();
  assert.equal((await listConversations()).length, 0);
});

test('userTurnsSinceSummary tăng theo tin user, về 0 khi setSummary', async () => {
  await deleteAll();
  const c = await createConversation({});
  await appendMessage(msg(c.id, 'a'));
  await appendMessage(msg(c.id, 'b', 'tutor'));
  await appendMessage(msg(c.id, 'c'));
  assert.equal((await listConversations())[0].userTurnsSinceSummary, 2);
  await setSummary(c.id, 'tóm tắt');
  const after = (await listConversations())[0];
  assert.equal(after.userTurnsSinceSummary, 0);
  assert.equal(after.summary, 'tóm tắt');
});

test('giữ tin chưa có AI thật, gửi lại thành công chỉ đổi đúng tin và đếm một lần', async () => {
  await deleteAll();
  const c = await createConversation({});
  const other = await createConversation({});
  const failed = await appendMessage({ ...msg(c.id, 'chữ người học'), status: 'failed' });
  const tutor = await appendMessage(msg(c.id, 'lời thật cũ', 'tutor'));
  const get = async () => (await listConversations()).find((x) => x.id === c.id);
  assert.equal((await get()).title, 'chữ người học');
  assert.equal((await get()).userTurnsSinceSummary, 0);
  assert.equal(await promoteFailedUser(other.id, failed.id), false);
  assert.equal(await promoteFailedUser(c.id, tutor.id), false);
  assert.equal(await promoteFailedUser(c.id, 'missing'), false);
  assert.equal((await get()).userTurnsSinceSummary, 0);
  assert.deepEqual(await Promise.all([promoteFailedUser(c.id, failed.id), promoteFailedUser(c.id, failed.id)]), [true, true]);
  const rows = await recentMessages(c.id, 10);
  assert.equal(rows.length, 2);
  const same = rows.find((x) => x.id === failed.id);
  assert.equal(same.text, 'chữ người học');
  assert.equal(same.status, 'sent');
  assert.equal((await get()).userTurnsSinceSummary, 1);
  await appendMessage(msg(c.id, 'tin mới thật'));
  assert.equal((await get()).userTurnsSinceSummary, 2);
  await setSummary(c.id, 'chỉ tóm tắt lượt thật');
  await appendMessage({ ...msg(c.id, 'chưa có AI'), status: 'failed' });
  assert.equal((await get()).userTurnsSinceSummary, 0);
  assert.equal((await get()).summary, 'chỉ tóm tắt lượt thật');
});

test('danh sách: cuộc mới cập nhật nhất trước', async () => {
  await deleteAll();
  const a = await createConversation({});
  await new Promise((r) => setTimeout(r, 5));
  const b = await createConversation({});
  await new Promise((r) => setTimeout(r, 5));
  await appendMessage(msg(a.id, 'mới'));
  assert.deepEqual((await listConversations()).map((c) => c.id), [a.id, b.id]);
});


test('owner-specific DB retains known A and B independently; unknown old DB remains untouched',async()=>{
  const request=indexedDB.open('becutit.chat',1);
  request.onupgradeneeded=()=>{request.result.createObjectStore('conversations',{keyPath:'id'}).createIndex('byUpdated','updatedAt');request.result.createObjectStore('messages',{keyPath:'id'}).createIndex('byConv',['conversationId','id']);};
  const legacy=await new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const tx=legacy.transaction(['conversations','messages'],'readwrite');
  const old={id:'legacy-unknown',title:'opaque old text',summary:'opaque old summary',updatedAt:'2026-12-28T00:00:00.000Z',createdAt:'2026-12-28T00:00:00.000Z',userTurnsSinceSummary:1};
  tx.objectStore('conversations').put(old);
  tx.objectStore('messages').put({id:'old-message',conversationId:old.id,text:'opaque old message',kind:'text',role:'user',at:old.createdAt,status:'sent'});
  await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});
  let current='A';const abortA=new AbortController();
  const a=forOwner('qa-owner-A',()=>current==='A',abortA.signal);
  const c=await a.createConversation({});await a.appendMessage(msg(c.id,'A known text'));await a.setSummary(c.id,'A known summary');
  current='B';abortA.abort();
  await assert.rejects(a.listConversations(),/chat_owner_changed/);
  await assert.rejects(a.setSummary(c.id,'stale A summary'),/chat_owner_changed/);
  const b=forOwner('qa-owner-B',()=>current==='B');
  assert.deepEqual(await b.listConversations(),[]);assert.deepEqual(await b.recentMessages(c.id,10),[]);
  assert.deepEqual(await b.recentMessages(old.id,10),[]);
  const bc=await b.createConversation({});await b.appendMessage(msg(bc.id,'B known text'));
  await b.deleteAll();assert.deepEqual(await b.listConversations(),[]);
  current='A';
  const a2=forOwner('qa-owner-A',()=>current==='A');
  assert.equal((await a2.listConversations())[0].summary,'A known summary');
  assert.equal((await a2.recentMessages(c.id,10))[0].text,'A known text');
  const read=legacy.transaction('conversations').objectStore('conversations').get(old.id);
  assert.deepEqual(await new Promise((resolve,reject)=>{read.onsuccess=()=>resolve(read.result);read.onerror=()=>reject(read.error);}),old);
  legacy.close();
});
