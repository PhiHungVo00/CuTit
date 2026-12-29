/** Execute the actual Kotlin-embedded reader JS with only synthetic storage boundaries.
 * The Android WebView/instrumentation proof remains the separate AVD fixture.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
import {setTimeout as sleep} from 'node:timers/promises';
const here=new URL('./',import.meta.url);
const requireState=createRequire(new URL('../../../../packages/state/package.json',here));
const {IDBFactory}=requireState('fake-indexeddb');
const kotlin=name=>readFileSync(new URL('../../android/app/src/main/java/vn/edu/uit/becutit/rn/migration/'+name+'.kt',here),'utf8');
const policy=kotlin('LegacyMigrationPolicy'), reader=kotlin('LegacyWebViewReader');
const fixed=[...policy.match(/val fixedKeys = listOf\(([\s\S]*?)\)/)[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]);
const device=[...policy.match(/val deviceOnlyKeys = setOf\(([\s\S]*?)\)/)[1].matchAll(/"([^"]+)"/g)].map(m=>m[1]);
const constText=name=>policy.match(new RegExp('const val '+name+' = "([^"]+)"'))[1];
const constNumber=name=>Number(policy.match(new RegExp('const val '+name+' = ([0-9_]+)'))[1].replaceAll('_',''));
const origin=constText('ORIGIN'),base=constText('BASE_URL').replace('$ORIGIN',origin);
const rich=JSON.parse(readFileSync(new URL('legacy/rich-source.json',here),'utf8'));
function embedded(owner){
 let body=reader.match(/private fun readScript\(owner: String\?\): String = """([\s\S]*?)""".trimIndent\(\)/)[1];
 const pairs=[
  ['${JSONObject.quote(LegacyMigrationPolicy.ORIGIN)}',JSON.stringify(origin)],
  ['${owner?.let { JSONObject.quote(it) } ?: "null"}',JSON.stringify(owner)],
  ['${JSONArray(LegacyMigrationPolicy.fixedKeys)}',JSON.stringify(fixed)],
  ['${JSONArray(LegacyMigrationPolicy.deviceOnlyKeys.toList())}',JSON.stringify(device)],
  ['${JSONObject.quote(LegacyMigrationPolicy.DRAFT_PREFIX)}',JSON.stringify(constText('DRAFT_PREFIX'))],
  ['${LegacyMigrationPolicy.MAX_KEYS}',String(constNumber('MAX_KEYS'))],
  ['${LegacyMigrationPolicy.MAX_VALUE_CHARS}',String(constNumber('MAX_VALUE_CHARS'))],
  ['${LegacyMigrationPolicy.MAX_TOTAL_CHARS}',String(constNumber('MAX_TOTAL_CHARS'))],
  ['${JSONObject.quote(LegacyMigrationPolicy.BASE_URL)}',JSON.stringify(base)],
 ];
 for(const [from,to] of pairs)body=body.replaceAll(from,to);
 assert.ok(!body.includes('${'),'unexpected native interpolation; do not silently substitute');
 return body;
}
const createChat=(indexedDB)=>new Promise((resolve,reject)=>{
 const req=indexedDB.open('becutit.chat',1);
 req.onupgradeneeded=()=>{
  req.result.createObjectStore('conversations',{keyPath:'id'}).createIndex('byUpdated','updatedAt');
  req.result.createObjectStore('messages',{keyPath:'id'}).createIndex('byConv',['conversationId','id']);
 };
 req.onerror=()=>reject(Error('synthetic IDB open failure'));
 req.onsuccess=()=>{
  const db=req.result,tx=db.transaction(['conversations','messages'],'readwrite');
  for(const key of ['conversations','messages'])for(const row of rich.chat[key])tx.objectStore(key).put(row);
  tx.oncomplete=()=>{db.close();resolve();};tx.onabort=()=>{db.close();reject(Error('synthetic IDB transaction'));};
 };
});
async function readNativeScript({values,owner=null,chat=false}){
 const indexedDB=new IDBFactory();if(chat)await createChat(indexedDB);
 const keys=Object.keys(values),accessed=[];
 const localStorage={length:keys.length,key:i=>keys[i]??null,getItem:key=>{
  accessed.push(key);
  if(owner===null||!fixed.includes(key))throw Error('private-value-access');
  return values[key]??null;
 }};
 const window={};
 runInNewContext(embedded(owner),{window,location:{origin,href:base,protocol:'https:'},document:{getElementById:()=>true},localStorage,indexedDB},{timeout:2000});
 for(let i=0;i<1000;i++){if(window.__cutitLegacyMigrationResult!==undefined)return {snapshot:JSON.parse(window.__cutitLegacyMigrationResult),accessed};await sleep(4);}
 throw Error('reader did not finish');
}
test('actual embedded reader classifies device-only ownerless data by key name, never reading raw storage',async()=>{
 const r=await readNativeScript({values:rich.deviceOnly});
 assert.deepEqual(r.accessed,[]);
 assert.equal(r.snapshot.ok,true);
 assert.equal(r.snapshot.any,true);
 assert.equal(r.snapshot.ownerSensitive,false);
 assert.deepEqual(r.snapshot.values,{});
 assert.equal(r.snapshot.retainedUnownedDraftCount,0);
});
test('actual embedded reader distinguishes ownerless rich private source and retains only presence/count',async()=>{
 const r=await readNativeScript({values:rich.rich,chat:true});
 assert.deepEqual(r.accessed,[]);
 assert.equal(r.snapshot.ok,true);
 assert.equal(r.snapshot.any,true);
 assert.equal(r.snapshot.ownerSensitive,true);
 assert.deepEqual(r.snapshot.values,{});
 assert.equal(r.snapshot.retainedUnownedDraftCount,2);
 assert.equal(r.snapshot.retainedChatHistory,true);
 assert.equal(r.snapshot.retainedFeedbackDraft,true);
 const text=JSON.stringify(r.snapshot);
 assert.ok(!text.includes('synthetic rich retained')&&!text.includes('cutit:phien-do:v1:'));
});
test('draft-only ownerless source is counted even when no fixed owner keys exist; no body read',async()=>{
 const values=Object.fromEntries(Object.entries(rich.rich).filter(([key])=>key.startsWith('cutit:phien-do:v1:')));
 const r=await readNativeScript({values});
 assert.deepEqual(r.accessed,[]);
 assert.equal(r.snapshot.ok,true);
 assert.equal(r.snapshot.any,false);
 assert.equal(r.snapshot.ownerSensitive,false);
 assert.equal(r.snapshot.retainedUnownedDraftCount,2);
 assert.deepEqual(r.snapshot.values,{});
});
test('fresh empty ownerless source no raw read and no owner-sensitive/buried data',async()=>{
 const r=await readNativeScript({values:{}});
 assert.deepEqual(r.accessed,[]);
 assert.equal(r.snapshot.ok,true);
 assert.equal(r.snapshot.any,false);
 assert.equal(r.snapshot.ownerSensitive,false);
 assert.equal(r.snapshot.retainedUnownedDraftCount,0);
});
test('owned rich source keeps exact allowlisted raw bytes but never reads unowned drafts or feedback bodies',async()=>{
 const r=await readNativeScript({values:rich.rich,owner:rich.auth.userId,chat:true});
 assert.ok(r.accessed.every(k=>fixed.includes(k)));
 assert.equal(r.snapshot.ok,true);
 assert.equal(r.snapshot.ownerSensitive,true);
 assert.deepEqual(r.snapshot.values,Object.fromEntries(Object.entries(rich.rich).filter(([k])=>fixed.includes(k))));
 assert.equal(r.snapshot.retainedUnownedDraftCount,2);
 assert.equal(r.snapshot.retainedChatHistory,true);
 assert.equal(r.snapshot.retainedFeedbackDraft,true);
});
