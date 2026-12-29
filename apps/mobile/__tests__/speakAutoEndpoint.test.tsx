import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {NativeModules,PermissionsAndroid,Platform} from 'react-native';
import {request as httpRequest} from 'node:http';
import {randomUUID} from 'node:crypto';
import {AuthGuestResponseSchema,SyncResponseSchema} from '@vietlearning/contracts/api/account';
import {GatewayRequestError} from '@vietlearning/api-client';
import {SpeakExerciseView} from '../src/lesson/ExerciseViews';
import {buildItem,type ExerciseItem} from '../src/lesson/buildExercise';
import {getCourse} from '../src/lesson/contentData';
import type {PcmResult} from '../src/record/usePcmRecorder';
import {playSample} from '../src/audio/playSample';
import {applySyncedDeviceSettings,registerConsentAuthority,getDurableConsentIntents} from '../src/more/deviceSettings';
import {CONSENT_VERSIONS} from '../src/sync/consentProvenance';

const a={userId:'11111111-1111-4111-8111-111111111111',kind:'account' as const};
const b={userId:'22222222-2222-4222-8222-222222222222',kind:'account' as const};
const mockInfo=jest.fn();
const mockToken=jest.fn();
const mockRequest=jest.fn();
const mockConsentRequest=jest.fn();
const mockFlushVoice=jest.fn();
const mockServerVoice=new Map<string,boolean>();
const mockListeners=new Set<(event:{reason:string;userId:string|null})=>void>();
const mockBefore=new Set<()=>Promise<void>>();
const mockLocked=new Set<()=>void>();
jest.mock('../src/auth/session',()=>({session:{
 info:()=>mockInfo(),getUserToken:(...args:unknown[])=>mockToken(...args),blockedReason:()=>null,
 onUserChange:(cb:(event:{reason:string;userId:string|null})=>void)=>{mockListeners.add(cb);return()=>mockListeners.delete(cb);},
 onBeforeEnd:(cb:()=>Promise<void>)=>{mockBefore.add(cb);return()=>mockBefore.delete(cb);},
},onAccountLocked:(cb:()=>void)=>{mockLocked.add(cb);return()=>mockLocked.delete(cb);}}));
jest.mock('@vietlearning/api-client',()=>({...jest.requireActual('@vietlearning/api-client'),request:(...args:unknown[])=>args[0]==='/v1/sync'?mockConsentRequest(...args):mockRequest(...args)}));
jest.mock('../src/sync/syncEngine',()=>({flush:()=>mockFlushVoice(),syncNow:async()=>false}));
jest.mock('@vietlearning/shared/audio/focus',()=>({acquireAudio:()=>()=>{},isRecording:()=>false,isAudioBusy:()=>false,onAudioBusyChange:()=>()=>{}}));
jest.mock('../src/audio/playSample',()=>({stopSample:jest.fn(),playSample:jest.fn()}));
jest.mock('../src/ui/CuIcon',()=>({CuIcon:'CuIcon'}));
var mockDeviceDisk:Map<string,string>|undefined;
var mockConsentNoop:boolean|undefined;
var mockHoldConsentWrite:((commit:()=>void)=>Promise<void>)|undefined;
jest.mock('@react-native-async-storage/async-storage',()=>({__esModule:true,default:{
 getItem:async(k:string)=>mockDeviceDisk?.get(k)??null,
 setItem:async(k:string,v:string)=>{
  if(k==='cutit_rn_device_settings'&&mockConsentNoop)return;
  const commit=()=>{(mockDeviceDisk??=new Map()).set(k,v);};
  if(k==='cutit_rn_device_settings'&&mockHoldConsentWrite){const hold=mockHoldConsentWrite;mockHoldConsentWrite=undefined;await hold(commit);return;}
  commit();
 },
 removeItem:async(k:string)=>mockDeviceDisk?.delete(k),
}}));
// Render-only endpoint fixture supplies the same captured-owner condition as the
// real sync authority; the independent actual Gateway test covers production provenance.
registerConsentAuthority(async(changes,at,guard)=>{
 const captured=await mockInfo();if(!captured||guard&&!guard())return null;
 return {intents:changes.map(({key,allowed})=>({ownerId:captured.userId,event:allowed
  ? {type:'consent.grant' as const,key,version:CONSENT_VERSIONS[key],clientEventId:randomUUID(),at}
  : {type:'consent.revoke' as const,key,clientEventId:randomUUID(),at}})),
  isCurrent:async()=>{const current=await mockInfo();return current?.userId===captured.userId&&current.kind===captured.kind&&(!guard||guard());}};
});

const ref=getCourse().units.flatMap(u=>u.lessons).flatMap(l=>l.exercises).find(r=>r.type==='speak')!;
const actual=buildItem(ref,17,4,'north');
if(actual.kind!=='speak')throw Error('actual reviewed speech fixture unavailable');
const item:Extract<ExerciseItem,{kind:'speak'}>=actual;
let renderer:ReactTestRenderer|undefined;
let complete:(value:PcmResult)=>void;
let sequence=0;
let done:jest.Mock,skip:jest.Mock;
const nativeStart=(_id:string,started:()=>void)=>new Promise<PcmResult>(resolve=>{sequence++;complete=resolve;started();});
const native={start:jest.fn(nativeStart),startWithSpeechEnd:jest.fn(nativeStart),stop:jest.fn(),discard:jest.fn()};
const originalNative=NativeModules.CuTitRecord,originalPlatform=Platform.OS;
const clip=(reason?:PcmResult['endpointReason'],rms=.1,durationMs=1600):PcmResult=>({
 path:'/synthetic/sentence-'+sequence+'.wav',sampleRate:16000,channels:1,bitsPerSample:16,durationMs,bytes:durationMs*32,rms,peak:.4,endpointReason:reason,
});
const response=(score:number,mock=false,transcript=item.text)=>({score,mock,transcript,words:[],toneChecked:false,hints:[]});
const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
const btn=(id:string)=>renderer!.root.findAll(n=>n.props.testID===id&&typeof n.props.onPress==='function')[0];
const status=()=>renderer!.root.findAllByProps({testID:'lesson-speak-error'})[0]?.props.children;
async function render(){
 await act(async()=>{renderer=create(<SpeakExerciseView item={item} onDone={done} onSkip={skip}/>);await flush();});
}
async function tap(id:string){
 await act(async()=>{btn(id).props.onPress();await flush();});
}
async function record(){
 await tap('lesson-speak-record');
 if(btn('lesson-speak-consent-yes'))await tap('lesson-speak-consent-yes');
}
async function finish(reason?:PcmResult['endpointReason'],rms=.1,duration=1600){
 await act(async()=>{complete(clip(reason,rms,duration));await flush();});await act(flush);
}
async function advanceTimers(ms:number){await act(async()=>{jest.advanceTimersByTime(ms);await flush();});}
async function owner(value:typeof a|typeof b|null){
 mockInfo.mockResolvedValue(value);
 await act(async()=>{for(const cb of mockListeners)cb({reason:'signed-in',userId:value?.userId??null});await flush();});
}
beforeEach(async()=>{
 mockConsentNoop=false;mockHoldConsentWrite=undefined;
 await applySyncedDeviceSettings({voiceConsent:false});
 jest.useFakeTimers();jest.clearAllMocks();sequence=0;
 mockInfo.mockResolvedValue(a);mockToken.mockResolvedValue('fixture-token');
 mockServerVoice.clear();
 mockFlushVoice.mockImplementation(async()=>{
  const selected=await mockInfo();if(!selected)return false;
  // Render test fixture only: model the server applying this owner's real saved explicit intent.
  for(const {event} of getDurableConsentIntents().filter(i=>i.ownerId===selected.userId&&i.event.key==='voice')){
   mockServerVoice.set(selected.userId,event.type==='consent.grant');
  }
  return true;
 });
 mockConsentRequest.mockImplementation(async(_url,options)=>{
  await options.getToken();const selected=await mockInfo();if(!selected)throw Error('fixture owner missing');
  return {snapshot:{userId:selected.userId,consents:mockServerVoice.get(selected.userId)?[{key:'voice',version:'4',grantedAt:'2026-12-29T00:00:00.000Z'}]:[]}};
 });
 mockRequest.mockResolvedValue(response(90));
 done=jest.fn();skip=jest.fn();
 NativeModules.CuTitRecord=native;(Platform as {OS:string}).OS='android';
 jest.spyOn(PermissionsAndroid,'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
});
afterEach(async()=>{
 await act(async()=>{renderer?.unmount();renderer=undefined;await flush();});
 // Shared voiceConsent singleton keeps one authority watcher; all screen-scoped listeners must be removed.
 expect(mockListeners.size).toBeLessThanOrEqual(1);expect(mockBefore.size).toBe(0);expect(mockLocked.size).toBe(0);
 NativeModules.CuTitRecord=originalNative;(Platform as {OS:string}).OS=originalPlatform;
 jest.useRealTimers();jest.restoreAllMocks();
});

test('real rendered sentence capture opts into native endpoint; actual nonmock PASS response alone advances once',async()=>{
 const append=jest.spyOn(FormData.prototype,'append');
 let respond!:(value:unknown)=>void;mockRequest.mockImplementationOnce(()=>new Promise(resolve=>{respond=resolve;}));
 await render();await record();expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
 expect(native.start).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();
 const staleStop=btn('lesson-speak-record').props.onPress;
 await finish('speech-end');
 expect(mockRequest).toHaveBeenCalledTimes(1);expect(mockRequest.mock.calls[0][0]).toBe('/v1/speech/assess');
 const options=mockRequest.mock.calls[0][1];
 // Actual callback for an in-flight request is still bound to the captured owner.
 await options.getToken('rejected-fixture');
 expect(mockToken).toHaveBeenCalledWith(a,'rejected-fixture');
 expect(options.body).toBeInstanceOf(FormData);
 expect(append).toHaveBeenCalledWith('expectedText',item.text);
 expect(append).toHaveBeenCalledWith('voiceConsent','4');
 expect(append).toHaveBeenCalledWith('audio',{uri:'file:///synthetic/sentence-1.wav',name:'sentence.wav',type:'audio/wav'});
 await act(async()=>{respond(response(90));await flush();});await act(flush);
 // A late request callback after the one real assessment must not fetch a token.
 const tokens=mockToken.mock.calls.length;
 await expect(options.getToken('late-fixture')).rejects.toMatchObject({code:'voice_consent_required'});
 expect(mockToken).toHaveBeenCalledTimes(tokens);
 expect(done).not.toHaveBeenCalled();
 await act(async()=>{staleStop();await flush();});
 expect(mockRequest).toHaveBeenCalledTimes(1);expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
 await advanceTimers(599);expect(done).not.toHaveBeenCalled();
 await advanceTimers(1);expect(done).toHaveBeenCalledWith(expect.objectContaining({key:item.key,correct:true,score:90}));
 await advanceTimers(5000);expect(done).toHaveBeenCalledTimes(1);expect(native.discard).toHaveBeenCalledTimes(1);
});
test('manual Stop stays available and manual Next races automatic success without duplicate upload or outcome',async()=>{
 await render();await record();await tap('lesson-speak-record');await tap('lesson-speak-record');
 expect(native.stop).toHaveBeenCalledTimes(1);
 await finish('manual');expect(mockRequest).toHaveBeenCalledTimes(1);await tap('lesson-next');
 await advanceTimers(3000);expect(done).toHaveBeenCalledTimes(1);
});
test('actual below-pass response keeps honest false feedback, never auto-advances or awards a correct result',async()=>{
 mockRequest.mockResolvedValueOnce(response(35));
 await render();await record();await finish('speech-end');
 await advanceTimers(3000);expect(done).not.toHaveBeenCalled();expect(btn('lesson-next')).toBeDefined();
 await tap('lesson-next');expect(done).toHaveBeenCalledWith(expect.objectContaining({correct:false,score:35}));
});
test.each(['no-speech','short','mock','blank','network'] as const)('%s never completes a correct exercise; retry remains',async(kind)=>{
 if(kind==='mock')mockRequest.mockResolvedValueOnce(response(100,true,''));
 if(kind==='blank')mockRequest.mockResolvedValueOnce(response(100,false,' '));
 if(kind==='network')mockRequest.mockRejectedValueOnce(new Error('isolated fixture network'));
 await render();await record();await finish(kind==='no-speech'?'no-speech':'speech-end',.1,kind==='short'?300:1600);
 await advanceTimers(3000);expect(done).not.toHaveBeenCalled();expect(btn('lesson-next')).toBeUndefined();
 expect(mockRequest).toHaveBeenCalledTimes(['no-speech','short'].includes(kind)?0:1);
 expect(status()).toBeTruthy();expect(native.discard).toHaveBeenCalledTimes(1);
 await record();expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(2);
});
test('A→B during capture stops/discards stale microphone result, no request and no completion',async()=>{
 await render();await record();await owner(b);
 expect(native.stop).toHaveBeenCalledTimes(1);
 await finish('speech-end');await advanceTimers(3000);
 expect(mockRequest).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();expect(native.discard).toHaveBeenCalledTimes(1);
});
test('A→B→A during actual assessment preserves bound owner and aborts late positive response',async()=>{
 let respond!:(v:unknown)=>void;mockRequest.mockImplementationOnce(()=>new Promise(r=>respond=r));
 await render();await record();await finish('speech-end');
 const opts=mockRequest.mock.calls[0][1];expect(opts.signal.aborted).toBe(false);
 await owner(b);await owner(a);expect(opts.signal.aborted).toBe(true);
 await act(async()=>{respond(response(100));await flush();});await advanceTimers(3000);
 expect(mockRequest).toHaveBeenCalledTimes(1);expect(done).not.toHaveBeenCalled();expect(btn('lesson-next')).toBeUndefined();
});
test.each(['lock','before-end'] as const)('%s after true score hides pending callback and clears exact clip',async(event)=>{
 await render();await record();await finish('speech-end');
 await act(async()=>{if(event==='lock')for(const cb of mockLocked)cb();else for(const cb of mockBefore)await cb();await flush();});
 await advanceTimers(3000);expect(done).not.toHaveBeenCalled();expect(btn('lesson-next')).toBeUndefined();
});
test('no confirmed session or cancelled consent prevents microphone and upload',async()=>{
 mockInfo.mockResolvedValue(null);await render();await record();
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();
 await act(async()=>{await applySyncedDeviceSettings({voiceConsent:false});});
 mockInfo.mockResolvedValue(a);await tap('lesson-speak-record');const stale=btn('lesson-speak-consent-yes').props.onPress;
 await owner(b);
 await act(async()=>{stale();await flush();});
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
});
test('permission denied never uploads; fallback old native has manual or 8s stop only and silence is not submitted',async()=>{
 jest.mocked(PermissionsAndroid.request).mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);
 await render();await record();expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();
 await act(async()=>{renderer!.unmount();renderer=undefined;await flush();});
 NativeModules.CuTitRecord={start:native.start,stop:native.stop,discard:native.discard};
 await render();await record();expect(native.start).toHaveBeenCalledTimes(1);expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 await advanceTimers(7999);expect(native.stop).not.toHaveBeenCalled();await advanceTimers(1);expect(native.stop).toHaveBeenCalledTimes(1);
 await finish(undefined,.001,8000);expect(mockRequest).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();
});

test('đồng ý một lần thì câu sau không hỏi lại; Để sau thì không mở micro',async()=>{
 await render();await tap('lesson-speak-record');await tap('lesson-speak-consent-no');
 expect(btn('lesson-speak-consent-yes')).toBeUndefined();expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 await tap('lesson-speak-record');await tap('lesson-speak-consent-yes');expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
 await act(async()=>{renderer!.unmount();renderer=undefined;await flush();});
 await render();await tap('lesson-speak-record');
 expect(btn('lesson-speak-consent-yes')).toBeUndefined();expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(2);
});
test('kết quả chấm tô riêng từng tiếng đúng, sai thanh, sai và thiếu',async()=>{
 mockRequest.mockResolvedValueOnce({...response(40),transcript:'má la',words:[
  {expected:'ma',heard:'má',status:'tone',expectedTone:'ngang',heardTone:'sac'},
  {expected:'lá',heard:'la',status:'wrong'},{expected:'cà',heard:null,status:'missing'},
  {expected:'ba',heard:'ba',status:'correct'},{expected:null,heard:'ơ',status:'extra'}]});
 await render();await record();await finish('speech-end');
 const text=JSON.stringify(renderer!.toJSON());
 for(const status of ['tone','wrong','missing','correct'])expect(text).toContain('speak-word-'+status);
 expect(text).toContain('Bạn nói thêm: ơ');expect(text).toContain('“ma”: cần');
});

const sampleButton=(label:string)=>renderer!.root.findAll(n=>n.props.accessibilityLabel===label&&typeof n.props.onPress==='function')[0];

test('queued sample button callback cannot play into an active microphone',async()=>{
 await render();
 const queued=sampleButton('Nghe mẫu').props.onPress;
 const queuedSlow=sampleButton('Nghe chậm').props.onPress;
 await record();
 expect(sampleButton('Nghe mẫu').props.disabled).toBe(true);
 await act(async()=>{queued();queuedSlow();await flush();});
 expect(playSample).not.toHaveBeenCalled();
});

test('sample and slow playback remain disabled during the actual single assessment',async()=>{
 let resolve!:(value:unknown)=>void;
 mockRequest.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 await render();const queued=sampleButton('Nghe mẫu').props.onPress;
 await record();await finish('speech-end');
 expect(mockRequest).toHaveBeenCalledTimes(1);
 expect(sampleButton('Nghe mẫu').props.disabled).toBe(true);
 expect(sampleButton('Nghe chậm').props.disabled).toBe(true);
 await act(async()=>{queued();await flush();});
 expect(playSample).not.toHaveBeenCalled();
 await act(async()=>{resolve(response(35));await flush();});
 expect(sampleButton('Nghe mẫu').props.disabled).toBe(false);
 await act(async()=>{sampleButton('Nghe mẫu').props.onPress();await flush();});
 expect(playSample).toHaveBeenCalledTimes(1);
});

test('owner event in final owner-resolution microtask cannot deliver stale correct result',async()=>{
 await render();await record();await finish('speech-end');
 let resolveOwner!:(value:typeof a)=>void;
 mockInfo.mockImplementationOnce(()=>new Promise(r=>resolveOwner=r));
 await advanceTimers(600);
 expect(done).not.toHaveBeenCalled();
 await act(async()=>{
  resolveOwner(a);
  // owns() resumes first and observes A. The owner transition is queued
  // before advanceOnce() resumes from that resolved boolean.
  void Promise.resolve().then(()=>{mockInfo.mockResolvedValue(b);for(const cb of mockListeners)cb({reason:'signed-in',userId:b.userId});});
  await flush();
 });
 expect(done).not.toHaveBeenCalled();
});

const secondRef=getCourse().units.flatMap(u=>u.lessons).flatMap(l=>l.exercises)
 .find(r=>r.type==='speak'&&r.sentence!==ref.sentence)!;
const second=buildItem(secondRef,18,4,'north');
if(second.kind!=='speak')throw Error('second actual sentence unavailable');
// Simulate a revised same-position/key question, not a remount by parent.
const revisedItem={...item,text:second.text,translation:second.translation};
async function reviseQuestion(callback:jest.Mock){
 await act(async()=>{renderer!.update(<SpeakExerciseView item={revisedItem} onDone={callback} onSkip={skip}/>);await flush();});
}

test('same-mounted revised question discards old capture rather than sending its audio for new text',async()=>{
 await render();await record();
 const replacementDone=jest.fn();
 await reviseQuestion(replacementDone);
 expect(native.stop).toHaveBeenCalledTimes(1);
 await finish('speech-end');
 await advanceTimers(2000);
 expect(mockRequest).not.toHaveBeenCalled();
 expect(native.discard).toHaveBeenCalledTimes(1);
 expect(done).not.toHaveBeenCalled();expect(replacementDone).not.toHaveBeenCalled();
});

test('same-mounted revised question invalidates old assessment and pending auto-next',async()=>{
 let resolve!:(v:unknown)=>void;
 mockRequest.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 await render();await record();await finish('speech-end');
 const options=mockRequest.mock.calls[0][1];
 const replacementDone=jest.fn();
 await reviseQuestion(replacementDone);
 expect(options.signal.aborted).toBe(true);
 await act(async()=>{resolve(response(100));await flush();});await advanceTimers(2000);
 expect(done).not.toHaveBeenCalled();expect(replacementDone).not.toHaveBeenCalled();
 expect(btn('lesson-next')).toBeUndefined();
});

// Real HTTP negative, with deterministic generated PCM in place of microphone
// data. The isolated Gateway fixture explicitly has stt/sttConsent4=null.
const base=process.env.RN_CONTENT_TEST_GATEWAY;
function isolatedHttp(path:string,body:Buffer,headers:Record<string,string>){
 if(!base||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Loopback-only fixture');
 return new Promise<{status:number;data:Record<string,unknown>}>((resolve,reject)=>{
  const q=httpRequest(base+path,{method:'POST',headers:{...headers,'Content-Length':String(body.length)}},res=>{
   const parts:Buffer[]=[];res.on('data',x=>parts.push(Buffer.from(x)));res.on('error',reject);
   res.on('end',()=>{try{resolve({status:res.statusCode!,data:JSON.parse(Buffer.concat(parts).toString('utf8'))});}catch{reject(Error('Invalid isolated response'));}});
  });q.on('error',reject);q.end(body);
 });
}
function syntheticWave(){
 const sampleRate=16000,samples=sampleRate,bytes=samples*2;
 const wav=Buffer.alloc(44+bytes);
 wav.write('RIFF',0);wav.writeUInt32LE(36+bytes,4);wav.write('WAVEfmt ',8);
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);
 wav.writeUInt32LE(sampleRate,24);wav.writeUInt32LE(sampleRate*2,28);
 wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(bytes,40);
 for(let i=0;i<samples;i++)wav.writeInt16LE(Math.round(1200*Math.sin(2*Math.PI*170*i/sampleRate)),44+i*2);
 return wav;
}
(base?test:test.skip)('actual provider-free Gateway refuses real multipart assess; rendered sentence never shows fake correct score',async()=>{
 jest.useRealTimers();
 const guestResponse=await isolatedHttp('/v1/auth/guest',Buffer.from('{}'),{'Content-Type':'application/json'});
 expect(guestResponse.status).toBe(200);
 const guest=AuthGuestResponseSchema.parse(guestResponse.data);
 mockInfo.mockResolvedValue({userId:guest.userId,kind:'guest'});
 mockToken.mockResolvedValue(guest.accessToken);
 // This actual Gateway case must prove the actual owner's durable explicit v4 event before mic/upload.
 mockFlushVoice.mockImplementation(async()=>{
  const events=getDurableConsentIntents().filter(i=>i.ownerId===guest.userId).map(i=>i.event);
  const r=await isolatedHttp('/v1/sync',Buffer.from(JSON.stringify({events})),{'Content-Type':'application/json',Authorization:'Bearer '+guest.accessToken});
  expect(r.status).toBe(200);const result=SyncResponseSchema.parse(r.data);
  expect(result.snapshot.userId).toBe(guest.userId);
  expect(result.snapshot.consents).toContainEqual(expect.objectContaining({key:'voice',version:'4'}));
  expect(result.accepted).toEqual(expect.arrayContaining(events.map(e=>e.clientEventId)));return true;
 });
 mockConsentRequest.mockImplementation(async(path,options)=>{
  const token=await options.getToken();const r=await isolatedHttp(path,Buffer.from(JSON.stringify(options.body)),{'Content-Type':'application/json',Authorization:'Bearer '+token});
  expect(r.status).toBe(200);return SyncResponseSchema.parse(r.data);
 });
 let actualStatus:number|undefined;
 const append=jest.spyOn(FormData.prototype,'append');
 mockRequest.mockImplementationOnce(async(path,opts)=>{
  const token=await opts.getToken();
  // Same exact RN form fields; bytes are synthetic fixture PCM only.
  expect(opts.body).toBeInstanceOf(FormData);
  const fields=append.mock.calls as unknown as Array<[string,string|{uri:string}]>;
  const boundary='cutit-rn-speak-endpoint-actual-fixture';
  const pieces:Buffer[]=[];
  for(const [key,value] of fields){
   if(key==='audio'){
    expect(value).toMatchObject({uri:'file:///synthetic/sentence-1.wav'});
    pieces.push(Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="audio"; filename="synthetic.wav"\r\nContent-Type: audio/wav\r\n\r\n'),syntheticWave(),Buffer.from('\r\n'));
   }else{
    expect(typeof value).toBe('string');
    pieces.push(Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="'+key+'"\r\n\r\n'+value+'\r\n'));
   }
  }
  pieces.push(Buffer.from('--'+boundary+'--\r\n'));
  const r=await isolatedHttp(path,Buffer.concat(pieces),{'Content-Type':'multipart/form-data; boundary='+boundary,Authorization:'Bearer '+token});
  actualStatus=r.status;
  expect(r.status).toBe(503);expect(['llm_busy','stt_disabled']).toContain(r.data.error);
  expect(r.data).not.toHaveProperty('score');
  throw new GatewayRequestError('unavailable','isolated provider disabled',r.status,String(r.data.error));
 });
 await render();await record();
 // Real HTTP grant + current owner snapshot must finish before the mic callback exists.
 for(let i=0;i<100&&!native.startWithSpeechEnd.mock.calls.length;i++)await act(async()=>{await new Promise<void>(r=>setTimeout(r,20));});
 expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
 await finish('speech-end');
 for(let i=0;i<100&&actualStatus===undefined;i++)await act(async()=>{await new Promise<void>(r=>setTimeout(r,20));});
 await act(flush);
 expect(actualStatus).toBe(503);expect(mockRequest).toHaveBeenCalledTimes(1);
 expect(done).not.toHaveBeenCalled();expect(btn('lesson-next')).toBeUndefined();expect(status()).toBeTruthy();
},30000);


test('acknowledged no-op consent never opens the sentence microphone or posts assessment; a real verified retry can',async()=>{
 await render();mockConsentNoop=true;await record();
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();expect(status()).toBeTruthy();
 mockConsentNoop=false;await record();expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
 await finish('speech-end');expect(mockRequest).toHaveBeenCalledTimes(1);
});
test('remote withdrawal while capturing discards exact sentence clip and never revives stale local consent',async()=>{
 await render();await record();expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
 await act(async()=>{await applySyncedDeviceSettings({voiceConsent:false});await flush();});
 expect(native.stop).toHaveBeenCalledTimes(1);
 await finish('speech-end');await advanceTimers(3000);
 expect(mockRequest).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();expect(native.discard).toHaveBeenCalledTimes(1);
 await tap('lesson-speak-record');expect(btn('lesson-speak-consent-yes')).toBeDefined();expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
});
test('owner switches during exact consent persistence; no old or new owner microphone starts',async()=>{
 await render();await tap('lesson-speak-record');
 let release!:()=>void;
 mockHoldConsentWrite=commit=>new Promise<void>(resolve=>{release=()=>{commit();resolve();};});
 await act(async()=>{btn('lesson-speak-consent-yes').props.onPress();await flush();});
 expect(release).toBeDefined();expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 await owner(b);await act(async()=>{release();await flush();});
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();
});


(base?test:test.skip)('actual Gateway B mounts before local handover reset: A voice flag cannot open B microphone',async()=>{
 jest.useRealTimers();
 const createGuest=async()=>{const r=await isolatedHttp('/v1/auth/guest',Buffer.from('{}'),{'Content-Type':'application/json'});expect(r.status).toBe(200);return AuthGuestResponseSchema.parse(r.data);};
 const first=await createGuest(),second=await createGuest();expect(first.userId).not.toBe(second.userId);
 const grant={type:'consent.grant',key:'voice',version:'4',at:new Date().toISOString(),clientEventId:randomUUID()};
 const firstRow=await isolatedHttp('/v1/sync',Buffer.from(JSON.stringify({events:[grant]})),{'Content-Type':'application/json',Authorization:'Bearer '+first.accessToken});
 expect(firstRow.status).toBe(200);expect(SyncResponseSchema.parse(firstRow.data).snapshot.consents).toContainEqual(expect.objectContaining({key:'voice',version:'4'}));
 // Simulate persisted/visible A projection still true in the handover window, not a new B action.
 mockInfo.mockResolvedValue({userId:first.userId,kind:'guest'});
 await applySyncedDeviceSettings({voiceConsent:true});
 const secondOwner={userId:second.userId,kind:'guest' as const};
 mockInfo.mockResolvedValue(secondOwner);
 await act(async()=>{for(const cb of mockListeners)cb({reason:'signed-in',userId:second.userId});await flush();});
 mockToken.mockImplementation(async(owner:{userId:string})=>owner.userId===second.userId?second.accessToken:first.accessToken);
 let actualSnapshot:ReturnType<typeof SyncResponseSchema.parse>|undefined;
 mockConsentRequest.mockImplementation(async(path,options)=>{
  const token=await options.getToken();expect(token).toBe(second.accessToken);
  const r=await isolatedHttp(path,Buffer.from(JSON.stringify(options.body)),{'Content-Type':'application/json',Authorization:'Bearer '+token});
  expect(r.status).toBe(200);actualSnapshot=SyncResponseSchema.parse(r.data);return actualSnapshot;
 });
 await render();await tap('lesson-speak-record');
 for(let i=0;i<100&&!actualSnapshot;i++)await act(async()=>{await new Promise<void>(r=>setTimeout(r,15));});
 expect(actualSnapshot?.snapshot.userId).toBe(second.userId);expect(actualSnapshot?.snapshot.consents).toEqual([]);
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();
 expect(mockFlushVoice).not.toHaveBeenCalled();
});

test('remote revoke during pending Android permission must stop native sentence capture before start',async()=>{
 let allow!:(v:Awaited<ReturnType<typeof PermissionsAndroid.request>>)=>void;
 jest.spyOn(PermissionsAndroid,'request').mockImplementation(()=>new Promise(resolve=>allow=resolve));
 await render();await record();expect(PermissionsAndroid.request).toHaveBeenCalledTimes(1);
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 mockFlushVoice.mockResolvedValue(true);mockServerVoice.delete(a.userId);
 await act(async()=>{allow(PermissionsAndroid.RESULTS.GRANTED);await flush();});
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 expect(mockRequest).not.toHaveBeenCalled();
});
test('remote revoke after reply before UI sees score must not advance native sentence',async()=>{
 let reply!:(v:unknown)=>void;mockRequest.mockImplementationOnce(()=>new Promise(resolve=>reply=resolve));
 await render();await record();await finish('speech-end');
 expect(mockRequest).toHaveBeenCalledTimes(1);
 mockFlushVoice.mockResolvedValue(true);mockServerVoice.delete(a.userId);
 await act(async()=>{reply(response(90));await flush();});await act(flush);
 await advanceTimers(700);
 expect(done).not.toHaveBeenCalled();expect(btn('lesson-next')).toBeUndefined();
});
test('remote revoke after visible score but before manual/automatic advancement must not complete',async()=>{
 await render();await record();await finish('speech-end');expect(btn('lesson-next')).toBeDefined();
 mockFlushVoice.mockResolvedValue(true);mockServerVoice.delete(a.userId);
 await tap('lesson-next');await advanceTimers(700);
 expect(done).not.toHaveBeenCalled();
 expect(btn('lesson-next')).toBeUndefined();
});
test('fresh retry token after remote revoke must fail before retransmitting sentence',async()=>{
 let reply!:(v:unknown)=>void;mockRequest.mockImplementationOnce(()=>new Promise(resolve=>reply=resolve));
 await render();await record();await finish('speech-end');
 expect(mockRequest).toHaveBeenCalledTimes(1);const options=mockRequest.mock.calls[0][1];
 mockFlushVoice.mockResolvedValue(true);mockServerVoice.delete(a.userId);
 await act(async()=>{await expect(options.getToken('fixture-rejected')).rejects.toMatchObject({code:'voice_consent_required'});await flush();});
 await act(async()=>{reply(response(90));await flush();});
 expect(done).not.toHaveBeenCalled();
});

test('iOS old bridge fails closed for external sentence only; ordinary start is not used',async()=>{
 (Platform as {OS:string}).OS='ios';
 await render();await record();
 expect(native.start).not.toHaveBeenCalled();expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 expect(mockRequest).not.toHaveBeenCalled();expect(status()).toBeTruthy();
});
test('iOS permission-only preflight: remotely revoked before permission returns never starts the authorized recorder',async()=>{
 (Platform as {OS:string}).OS='ios';let allow!:(v:boolean)=>void;
 const requestMicPermission=jest.fn(()=>new Promise<boolean>(r=>allow=r));
 const startWithSpeechEndAuthorized=jest.fn(nativeStart);
 NativeModules.CuTitRecord={...native,requestMicPermission,startWithSpeechEndAuthorized};
 await render();await record();expect(requestMicPermission).toHaveBeenCalledTimes(1);
 expect(startWithSpeechEndAuthorized).not.toHaveBeenCalled();
 mockFlushVoice.mockResolvedValue(true);mockServerVoice.delete(a.userId);
 await act(async()=>{allow(true);await flush();});
 expect(startWithSpeechEndAuthorized).not.toHaveBeenCalled();expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 expect(mockRequest).not.toHaveBeenCalled();
});
test('iOS permission-only preflight: owner switch during pending permission never starts authorized recorder',async()=>{
 (Platform as {OS:string}).OS='ios';let allow!:(v:boolean)=>void;
 const requestMicPermission=jest.fn(()=>new Promise<boolean>(r=>allow=r));
 const startWithSpeechEndAuthorized=jest.fn(nativeStart);
 NativeModules.CuTitRecord={...native,requestMicPermission,startWithSpeechEndAuthorized};
 await render();await record();expect(requestMicPermission).toHaveBeenCalledTimes(1);
 await owner(b);await act(async()=>{allow(true);await flush();});
 expect(startWithSpeechEndAuthorized).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();
});
test('iOS virtual authorized entry after permission and v4 ACK only; manual Stop remains',async()=>{
 (Platform as {OS:string}).OS='ios';
 const requestMicPermission=jest.fn(async()=>true),startWithSpeechEndAuthorized=jest.fn(nativeStart);
 NativeModules.CuTitRecord={...native,requestMicPermission,startWithSpeechEndAuthorized};
 await render();await record();
 expect(requestMicPermission).toHaveBeenCalledTimes(1);expect(startWithSpeechEndAuthorized).toHaveBeenCalledTimes(1);
 expect(native.start).not.toHaveBeenCalled();expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 await tap('lesson-speak-record');expect(native.stop).toHaveBeenCalledTimes(1);
 await finish('manual');expect(mockRequest).toHaveBeenCalledTimes(1);
 await advanceTimers(600);expect(done).toHaveBeenCalledTimes(1);
});
test('owner changes without a notification between shown prompt and Agree: no new-owner grant',async()=>{
 await render();await tap('lesson-speak-record');expect(btn('lesson-speak-consent-yes')).toBeDefined();
 mockInfo.mockResolvedValue(b);await tap('lesson-speak-consent-yes');
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();
 expect(getDurableConsentIntents().some(i=>i.ownerId===b.userId&&i.event.type==='consent.grant')).toBe(false);
});
