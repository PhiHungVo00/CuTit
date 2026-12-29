import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {NativeModules,PermissionsAndroid,Platform} from 'react-native';
import {usePcmRecorder,type PcmResult} from '../src/record/usePcmRecorder';

const mockRelease=jest.fn();
jest.mock('@vietlearning/shared/audio/focus',()=>({acquireAudio:()=>mockRelease}));
jest.mock('../src/audio/playSample',()=>({stopSample:jest.fn()}));
jest.mock('../src/i18n',()=>({getUiLanguage:()=> 'vi'}));

let renderer:ReactTestRenderer|undefined;
let recorder:ReturnType<typeof usePcmRecorder>;
let complete:(value:PcmResult)=>void;
let started:()=>void;
const fixture=(endpointReason?:PcmResult['endpointReason']):PcmResult=>({
 path:'/synthetic/record.wav',sampleRate:16000,channels:1,bitsPerSample:16,durationMs:1600,bytes:51200,rms:.1,peak:.4,endpointReason,
});
const startNative=(_id:string,cb:()=>void)=>new Promise<PcmResult>(resolve=>{complete=resolve;started=cb;cb();});
const native={start:jest.fn(startNative),startWithSpeechEnd:jest.fn(startNative),stop:jest.fn(),discard:jest.fn()};
const originalNative=NativeModules.CuTitRecord;
const originalPlatform=Platform.OS;
const flush=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
function Harness({endpoint,discard=true,guard}:{endpoint:boolean;discard?:boolean;guard?:()=>Promise<boolean>}){
 recorder=usePcmRecorder({speechEndpoint:endpoint,discardAfterUse:discard,beforeNativeStart:guard});
 return null;
}
async function render(endpoint=true,discard=true,guard?:()=>Promise<boolean>){
 await act(async()=>{renderer=create(<Harness endpoint={endpoint} discard={discard} guard={guard}/>);await flush();});
}
async function begin(){await act(async()=>{await recorder.start();});}
async function end(reason?:PcmResult['endpointReason']){await act(async()=>{complete(fixture(reason));await flush();});}
beforeEach(()=>{
 jest.clearAllMocks();
 NativeModules.CuTitRecord=native;
 (Platform as {OS:string}).OS='android';
 jest.spyOn(PermissionsAndroid,'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
});
afterEach(async()=>{
 await act(async()=>{renderer?.unmount();renderer=undefined;await flush();});
 NativeModules.CuTitRecord=originalNative;
 (Platform as {OS:string}).OS=originalPlatform;
 jest.restoreAllMocks();
});

test('actual hook opts into native endpoint only when explicitly requested and discards complete clip once',async()=>{
 await render();await begin();
 expect(recorder.endpointSupported).toBe(true);
 expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);expect(native.start).not.toHaveBeenCalled();
 expect(recorder.state).toBe('recording');
 await end('speech-end');expect(recorder.result).toMatchObject({endpointReason:'speech-end'});
 await act(async()=>{await recorder.cancel();});
 expect(recorder.result).toBeNull();expect(recorder.state).toBe('idle');
 expect(native.discard).toHaveBeenCalledTimes(1);expect(native.stop).not.toHaveBeenCalled();
});
test('generic recorder still uses existing native start; manual repeated Stop sends once',async()=>{
 await render(false);await begin();
 expect(recorder.endpointSupported).toBe(false);expect(native.start).toHaveBeenCalledTimes(1);
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 await act(async()=>{void recorder.stop();void recorder.stop();await flush();});
 expect(native.stop).toHaveBeenCalledTimes(1);
 await end();expect(recorder.state).toBe('done');expect(recorder.result?.endpointReason).toBeUndefined();
});
test('older native bridge falls back to regular manual recording without claiming endpoint support',async()=>{
 NativeModules.CuTitRecord={start:native.start,stop:native.stop,discard:native.discard};
 await render();await begin();
 expect(recorder.endpointSupported).toBe(false);
 expect(native.start).toHaveBeenCalledTimes(1);expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 await act(async()=>void recorder.stop());await end();
});
test('permission denial never opens microphone; cancelling before permission grant prevents late start',async()=>{
 jest.mocked(PermissionsAndroid.request).mockResolvedValueOnce(PermissionsAndroid.RESULTS.DENIED);
 await render();await begin();expect(recorder.state).toBe('error');
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();
 let permission!:(x:Awaited<ReturnType<typeof PermissionsAndroid.request>>)=>void;
 jest.mocked(PermissionsAndroid.request).mockImplementationOnce(()=>new Promise(r=>permission=r));
 await act(async()=>{void recorder.start();await flush();});
 await act(async()=>{await recorder.cancel();permission(PermissionsAndroid.RESULTS.GRANTED);await flush();});
 expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(recorder.result).toBeNull();
});
test('cancel active capture rejects late result and discards exactly once; no stale recorded clip',async()=>{
 await render();await begin();
 await act(async()=>{void recorder.cancel();await flush();});
 expect(native.stop).toHaveBeenCalledTimes(1);
 await end('speech-end');
 expect(recorder.state).toBe('idle');expect(recorder.result).toBeNull();
 expect(native.discard).toHaveBeenCalledTimes(1);
});
test('cancel a queued start while previous native capture is finishing',async()=>{
 await render();await begin();
 await act(async()=>{void recorder.cancel();void recorder.start();await flush();});
 await act(async()=>{await recorder.cancel();});
 await end('manual');
 expect(native.startWithSpeechEnd).toHaveBeenCalledTimes(1);
 expect(recorder.result).toBeNull();expect(native.discard).toHaveBeenCalledTimes(1);
});
test('unmount stops native exactly once and discards a late automatic result',async()=>{
 await render();await begin();
 await act(async()=>{renderer!.unmount();renderer=undefined;await flush();});
 expect(native.stop).toHaveBeenCalledTimes(1);
 complete(fixture('speech-end'));await flush();
 expect(native.discard).toHaveBeenCalledTimes(1);
});

test('opt-in external proof checked only AFTER OS permission; remote revoke prevents native opening',async()=>{
 let permission!:(x:Awaited<ReturnType<typeof PermissionsAndroid.request>>)=>void;
 jest.mocked(PermissionsAndroid.request).mockImplementationOnce(()=>new Promise(r=>permission=r));
 let allowed=true;
 const guard=jest.fn(async()=>allowed);
 await render(true,true,guard);
 await act(async()=>{void recorder.start();await flush();});
 expect(guard).not.toHaveBeenCalled();allowed=false;
 await act(async()=>{permission(PermissionsAndroid.RESULTS.GRANTED);await flush();});
 expect(guard).toHaveBeenCalledTimes(1);expect(native.startWithSpeechEnd).not.toHaveBeenCalled();expect(recorder.state).toBe('error');
});
test('owner invalidation while async post-permission proof pending never opens native capture',async()=>{
 let answer!:(v:boolean)=>void;
 const guard=jest.fn(()=>new Promise<boolean>(r=>answer=r));await render(false,true,guard);
 await act(async()=>{void recorder.start();await flush();});
 expect(guard).toHaveBeenCalledTimes(1);await act(async()=>{await recorder.cancel();answer(true);await flush();});
 expect(native.start).not.toHaveBeenCalled();expect(recorder.result).toBeNull();
});
