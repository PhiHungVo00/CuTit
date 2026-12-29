/** Test-only generated synthetic fixture using actual publicly released store code.
 * The source build is from a checkout whose state/shared/account schema and referenced Web helpers
 * are byte-identical to release source226267604c7a18d7cc2de4e286bba98da1f262ad.
 * In-memory storage/IDB are fixture boundaries; the generated data is inserted by actual old Capacitor WebView later.
 */
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
// This node-only fixture exercises pure old persistence functions; stylesheet imports
// from shared visual components are unrelated to state serialization.
registerHooks({load(url,ctx,next){if(url.endsWith('.css'))return {format:'module',source:'export default {}',shortCircuit:true};return next(url,ctx);}});
import { resolve } from 'node:path';
import { writeFileSync } from 'node:fs';
const root = process.argv[2], out=process.argv[3];
const url=(rel)=>pathToFileURL(resolve(root,rel)).href;
const entries = new Map();
Object.defineProperty(globalThis,'localStorage',{value:{getItem:k=>entries.get(k)??null,setItem:(k,v)=>entries.set(k,String(v)),removeItem:k=>entries.delete(k),clear:()=>entries.clear()},configurable:true});
const { learnerStore, setDeviceSettings }=await import(url('packages/state/dist/index.js'));
const { progressStore, QUEST_REVIEW }=await import(url('packages/state/dist/progress.js'));
const { shadowOf, progressShadowOf }=await import(url('packages/state/dist/sync/shadow.js'));
const { startSync, SYNC_STORAGE_KEY, CONSENT_VERSIONS }=await import(url('packages/state/dist/sync.js'));
const {markWelcomeSeen,markTourSeen}=await import(url('apps/host-shell/src/shell/welcomeFlag.ts'));
const {saveDraft}=await import(url('apps/mfe-learner/src/feedback/feedbackDraft.ts'));
const {indexedDB:fakeIndexedDB,IDBKeyRange,IDBRequest,IDBOpenDBRequest,IDBDatabase,IDBTransaction,IDBObjectStore,IDBIndex,IDBCursor,IDBCursorWithValue}=await import(url('packages/state/node_modules/fake-indexeddb/build/esm/index.js'));
Object.assign(globalThis,{indexedDB:fakeIndexedDB,IDBKeyRange,IDBRequest,IDBOpenDBRequest,IDBDatabase,IDBTransaction,IDBObjectStore,IDBIndex,IDBCursor,IDBCursorWithValue});
const {createConversation,appendMessage,listConversations,recentMessages}=await import(url('packages/state/dist/chatHistory/store.js'));
const oldAuth={userId:'11111111-1111-4111-8111-111111111111',kind:'account',refreshToken:'synthetic-offline-test-refresh-000000',recoveryCode:null,providers:[]};
const at=new Date('2026-12-28T00:01:00.000Z');
setDeviceSettings({theme:'light',sfx:false,haptics:false,music:false,musicVolume:.5,listeningExercises:false,speakingExercises:true});
markWelcomeSeen();markTourSeen();
const deviceOnly=Object.fromEntries(entries);
if(Object.keys(deviceOnly).some(k=>!['becutit.device','becutit.welcome','becutit.learner-tour'].includes(k)))throw Error('unexpected ownerless fixture key');
// Anchor an already signed-in synthetic owner with previously established empty sync shadow.
// Do not claim a server session: the actual old offline sync engine below generates the pending events.
entries.set(SYNC_STORAGE_KEY,JSON.stringify({owner:oldAuth.userId,outbox:[],shadow:shadowOf(learnerStore.getState()),progressShadow:progressShadowOf(progressStore.getState(),[]),lastSyncAt:'2026-12-27T00:00:00.000Z',cameraConsentVersion:CONSENT_VERSIONS.camera}));
const engine=startSync({ now:()=>at, hasAccount:async()=>false, debounceMs:10**6, transport:{push:async()=>{throw Error('synthetic actual offline boundary');}}});
learnerStore.getState().completeOnboarding({level:2,goal:'daily',nativeLang:'en',dialect:'north'});
learnerStore.getState().setPreferences({uiLanguage:'vi',speed:.75,voiceId:'vi-VN-Standard-B'});
learnerStore.getState().addCard({itemRef:'fixture-word',front:'xin chào',back:'hello',source:'drill'},at);
learnerStore.getState().reviewCard('fixture-word',4,at);
learnerStore.getState().recordAttempt('drill',false,40,at);
learnerStore.getState().addStudyTime(960,at);
const progress=progressStore.getState();
progress.setDailyGoal(15);
progress.setReminder({enabled:true,hour:19,minute:25});
progress.completeLesson('u0al1',{total:5,firstTryCorrect:4},at,{unit:'u0a',epoch:progress.questEpoch});
progress.completeLesson('u0al1',{total:5,firstTryCorrect:5},at,{unit:'u0a',epoch:progress.questEpoch});
progress.passTestOut('u1',at);
progress.recordQuest(QUEST_REVIEW,progress.questEpoch,at);
progress.recordMistake('fixture-word',at);
progress.recordTone('huyen',75,at);
progress.recordTone('huyen',100,at);
engine.stop();
const {startSession,answer}=await import(url('apps/mfe-path/src/session/lessonSession.ts'));
const {saveSession,fingerprint}=await import(url('apps/mfe-path/src/session/savedSession.ts'));
const refs=[{type:'meaning',word:'w1',dir:'vi-en'},{type:'meaning',word:'w2',dir:'vi-en'}];
const half=answer(startSession(refs),{key:'meaning:w1:vi-en',correct:true,skipped:false});
saveSession('bai:u0al7',{fp:fingerprint(refs),seedKey:'u0al7',state:half,answers:[]},+at);
saveSession('kiem-tra:u2',{fp:fingerprint(refs),seedKey:'u2-test-1',state:answer(startSession(refs,0),{key:'meaning:w1:vi-en',correct:false,skipped:false}),answers:[]},+at);
const feedback={kind:'idea',body:'synthetic rich retained feedback only'};
saveDraft(feedback);
const conv=await createConversation({scenarioId:'synthetic-rich'});
await appendMessage({conversationId:conv.id,role:'user',kind:'text',text:'synthetic rich retained old chat',status:'sent'});
const conversations=await listConversations();
// recentMessages is the actual old read API; no owner field existed on conversations/messages.
const messages=await recentMessages(conv.id,20);
const rich=Object.fromEntries(entries);
const record=JSON.parse(rich[SYNC_STORAGE_KEY]);
if(record.owner!==oldAuth.userId||record.outbox.length<5||!record.outbox.some(e=>e.type==='lesson.progress'&&e.lessonId==='testout:u1'))throw Error('actual sync did not serialize rich progress');
if(new Set(record.outbox.map(e=>e.clientEventId)).size!==record.outbox.length)throw Error('duplicate actual event ids');
const shape={provenance:{publicCommit:'226267604c7a18d7cc2de4e286bba98da1f262ad',generator:'actual old progress/learner/device/welcome/sync/chat/feedback stores; synthetic offline memory/IDB only'},auth:oldAuth,deviceOnly,rich,chat:{conversations,messages}};
writeFileSync(out,JSON.stringify(shape,null,2)+'\n');
console.log('actual old store generated',Object.keys(deviceOnly),Object.keys(rich),record.outbox.map(e=>e.type),'chat',conversations.length,messages.length);
