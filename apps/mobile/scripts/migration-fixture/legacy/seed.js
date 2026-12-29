// Test-only offline seed, running in the actual Capacitor BridgeActivity WebView.
// Native Preferences calls use Capacitor's own injected Promise bridge and actual plugin.
const OWNER = '11111111-1111-4111-8111-111111111111';
const OTHER = '44444444-4444-4444-8444-444444444444';
const DAY = '2026-12-28';
const AT = '2026-12-28T00:01:00.000Z';
const DUE = '2026-12-28T00:00:00.000Z';
const TOKEN = 'synthetic-offline-test-refresh-000000';
const profile = {onboarded:true,skipIntro:false,level:2,goal:'daily',nativeLang:'en',dialect:'north'};
const preferences = {voiceId:'vi-VN-Standard-A',speed:1,dialect:'north',correctionLevel:'gentle',persona:'be_cu_tit',uiLanguage:'vi'};
const card = {itemRef:'fixture-word',front:'xin chào',back:'hello',source:'drill',ease:250,intervalDays:0,repetitions:0,dueAt:DUE};
const attempt = {skill:'drill',correct:false,score:40,at:AT};
const learner = {version:4,state:{profile,preferences,languageChosen:true,srs:{'fixture-word':card},attempts:[attempt],activity:{[DAY]:600},consents:{},cameraConsentNeedsRefresh:false}};
const progress = {version:1,state:{xpByDay:{[DAY]:25},lessons:{},lessonsDone:0,testedOut:{},freezes:0,frozenDays:[],dailyGoal:10,reminder:{enabled:false,hour:19,minute:0},mistakes:[],toneStats:{},badges:{},lessonsByDay:{},knownAt:{},toneWeek:null}};
const sync = {owner:OWNER,outbox:[{type:'xp.add',clientEventId:'22222222-2222-4222-8222-222222222222',at:'2026-12-28T00:02:00.000Z',source:'path',amount:10,day:DAY},{type:'attempt.add',clientEventId:'33333333-3333-4333-8333-333333333333',at:AT,attempt}],shadow:{profile,preferences,srs:{'fixture-word':JSON.stringify(['xin chào','hello','drill',250,0,0,DUE])},activity:{[DAY]:600},consents:[],attemptCursor:AT},progressShadow:{xpByDay:{[DAY]:25},lessons:{},testedOut:[],frozenDays:[],goalDays:[],badges:[],scalars:'[0,0,10]'},lastSyncAt:'2026-12-27T00:00:00.000Z'};
function openDb(name, make, put) {
  return new Promise((resolve,reject) => {
    const req=indexedDB.open(name,1);
    req.onupgradeneeded=()=>make(req.result);
    req.onerror=()=>reject(Error('fixture database'));
    req.onsuccess=()=>{
      const db=req.result;
      try { const tx=put(db);tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>{db.close();reject(Error('fixture database'))}; }
      catch (_) {db.close();reject(Error('fixture database'));}
    };
  });
}
async function actualSyntheticPng(){
  // Deterministic noise produces a real PNG exceeding one 128 KiB chunk; no downloaded media.
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;
  const ctx=canvas.getContext('2d');const image=ctx.createImageData(256,256);let seed=0x12345678;
  for(let i=0;i<image.data.length;i+=4){for(let j=0;j<3;j++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;image.data[i+j]=seed&255;}image.data[i+3]=255;}
  ctx.putImageData(image,0,0);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob||blob.size<=131072||blob.size>2*1024*1024)throw Error('actual multi-chunk PNG fixture');
  const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())),b=>b.toString(16).padStart(2,'0')).join('');
  await Capacitor.nativePromise('Preferences','set',{key:'cutit.fixture.expectedMediaSha',value:`${sha}:${blob.size}`});
  return blob;
}
let seeding=false;
async function seed(mode) {
  if(seeding)return;
  seeding=true;
  const status=document.getElementById('status');
  status.textContent='Seeding isolated fixture';
  try {
    if(location.origin !== 'https://localhost'||!window.Capacitor||typeof Capacitor.nativePromise!=='function')throw Error('origin or plugin');
    if(['ownerless-device','ownerless-private','ownerless-draft','rich-owner'].includes(mode)){
      const {auth,deviceOnly,rich,chat}=globalThis.__CUTIT_RICH_FIXTURE;
      if(await Capacitor.nativePromise('Preferences','get',{key:'becutit.auth'}).then(r=>r.value!==null))throw Error('fixture must start without auth');
      const withChat=mode==='ownerless-private'||mode==='rich-owner';
      const values=mode==='ownerless-device'?deviceOnly:mode==='ownerless-draft'?Object.fromEntries(Object.entries(rich).filter(([key])=>key.startsWith('cutit:phien-do:v1:'))):rich;
      // Exact bytes from actual old Web store operations; these are only synthetic fixture rows.
      for(const [key,value] of Object.entries(values))localStorage.setItem(key,value);
      if(withChat)await openDb('becutit.chat',db=>{
        db.createObjectStore('conversations',{keyPath:'id'}).createIndex('byUpdated','updatedAt');
        db.createObjectStore('messages',{keyPath:'id'}).createIndex('byConv',['conversationId','id']);
      },db=>{
        const tx=db.transaction(['conversations','messages'],'readwrite');
        for(const name of ['conversations','messages'])for(const value of chat[name])tx.objectStore(name).put(value);
        return tx;
      });
      if(mode==='rich-owner'){
        await Capacitor.nativePromise('Preferences','set',{key:'becutit.auth',value:JSON.stringify(auth)});
        if((await Capacitor.nativePromise('Preferences','get',{key:'becutit.auth'})).value!==JSON.stringify(auth))throw Error('actual native Preferences rich auth');
      }
      // This private fixture-only key contains synthetic expected values and no auth of any kind.
      await Capacitor.nativePromise('Preferences','set',{key:'cutit.fixture.richExpected',value:JSON.stringify({values,chat:withChat?chat:null})});
      status.textContent=`READY ${mode}`;
      for(const button of document.querySelectorAll('button'))button.disabled=true;
      return;
    }
    const auth={userId:OWNER,refreshToken:TOKEN,recoveryCode:null,kind:'account',providers:[]};
    if(mode==='retained-cache'||mode==='auth-only'){
      // Old Web storage is not owner-scoped for these keys. Simulate an actual A session
      // leaving drafts, then B replacing auth/owned sync below without touching them.
      const oldA={...auth,userId:OTHER,refreshToken:'synthetic-prior-owner-fixture-refresh'};
      await Capacitor.nativePromise('Preferences','set',{key:'becutit.auth',value:JSON.stringify(oldA)});
      const prior=await Capacitor.nativePromise('Preferences','get',{key:'becutit.auth'});
      if(prior?.value!==JSON.stringify(oldA))throw Error('fixture prior owner');
      localStorage.setItem('cutit:phien-do:v1:bai:u0al1',JSON.stringify({fp:'synthetic-A-lesson-fingerprint',seedKey:'u0al1',answers:['synthetic-A-lesson-answer'],at:1}));
      localStorage.setItem('cutit:phien-do:v1:kiem-tra:u1',JSON.stringify({fp:'synthetic-A-test-fingerprint',seedKey:'u1-test-3',answers:['synthetic-A-test-answer'],at:2}));
    }
    await Capacitor.nativePromise('Preferences','set',{key:'becutit.auth',value:JSON.stringify(auth)});
    const checked=await Capacitor.nativePromise('Preferences','get',{key:'becutit.auth'});
    if(checked?.value!==JSON.stringify(auth))throw Error('real Preferences plugin');
    localStorage.setItem('becutit.device',JSON.stringify({version:1,state:{theme:'light',sfx:false,haptics:false,music:false,musicTrack:'rotate',musicVolume:0.5,reducedMotion:false,seenBubbleIntro:true,lastHomeReminderDay:null,listeningExercises:true,speakingExercises:true}}));
    localStorage.setItem('becutit.welcome','1');
    if(!['auth-only','orphan-chat'].includes(mode)){
      localStorage.setItem('becutit.learner',JSON.stringify(learner));
      localStorage.setItem('becutit.progress',JSON.stringify(progress));
      localStorage.setItem('becutit.sync',JSON.stringify({...sync,owner:mode==='mismatch'?OTHER:OWNER}));
    }
    if(mode==='pending'||mode==='other-owner'||mode==='supported-pending'){
      const good=mode==='supported-pending';
      const blob=good?await actualSyntheticPng():new Blob(['synthetic invalid attachment'],{type:'image/png'});
      await openDb('becutit-social',db=>db.createObjectStore('outbox'),db=>{
        const tx=db.transaction('outbox','readwrite');
        const item={cid:'55555555-5555-4555-8555-555555555555',clientMsgId:'66666666-6666-4666-8666-666666666666',kind:'image',blob,status:'pending',attempts:0,createdAt:1,...(good?{meta:{width:256,height:256}}:{})};
        const text={cid:item.cid,clientMsgId:'77777777-7777-4777-8777-777777777777',kind:'text',body:'synthetic owned pending text',status:'pending',attempts:0,createdAt:2};
        tx.objectStore('outbox').put(good?[item,text]:[item],`items:${mode==='other-owner'?OTHER:OWNER}`);return tx;
      });
    }
    if(mode==='orphan-chat'||mode==='retained-cache'){
      await openDb('becutit.chat',db=>{db.createObjectStore('conversations',{keyPath:'id'}).createIndex('byUpdated','updatedAt');db.createObjectStore('messages',{keyPath:'id'}).createIndex('byConv',['conversationId','id']);},db=>{
        const tx=db.transaction('messages','readwrite');tx.objectStore('messages').put({id:'synthetic-orphan',conversationId:'old',role:'user',kind:'text',text:'synthetic retained only',at:AT,status:'sent'});return tx;
      });
    }
    if(mode==='retained-cache')localStorage.setItem('becutit.feedback.draft',JSON.stringify({kind:'idea',body:'synthetic retained feedback only'}));
    // Prove a persisted older worker cannot substitute its response for the offline migration HTML.
    if(mode==='match'){
      if(!navigator.serviceWorker)throw Error('fixture requires WebView service worker');
      await navigator.serviceWorker.register('/service-worker.js',{scope:'/'});
      await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('worker readiness')),10000))]);
    }
    status.textContent=`READY ${mode}`;
    for(const button of document.querySelectorAll('button'))button.disabled=true;
  }catch(_){status.textContent='FIXTURE SEED FAILED';}
}
for(const button of document.querySelectorAll('button'))button.addEventListener('click',()=>void seed(button.id));
// The actual old app config uses launchAutoHide:false. Its normal Host Shell hides SplashScreen
// when React has rendered; our offline fixture must invoke the same real native plugin itself.
window.addEventListener('load',()=>requestAnimationFrame(()=>{
  if(!window.Capacitor||typeof Capacitor.nativePromise!=='function'){
    document.getElementById('status').textContent='FIXTURE SEED FAILED';return;
  }
  void Capacitor.nativePromise('SplashScreen','hide',{fadeOutDuration:0}).catch(()=>{
    document.getElementById('status').textContent='FIXTURE SEED FAILED';
  });
}));
