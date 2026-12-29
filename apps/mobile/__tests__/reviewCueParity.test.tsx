import React from 'react';
import ReactTestRenderer,{act,type ReactTestRenderer as Tree,type ReactTestInstance} from 'react-test-renderer';
import { NativeModules } from 'react-native';
import { CardReview } from '../src/lesson/ReviewScreen';
import { addCard,getDueCards,getLearningState,resetLearningState,waitForLearningHydration } from '../src/lesson/learningStore';

const mockStorage = new Map<string,string>();
let mockOwner:string|null='owner-A';
let mockBlocked:string|null=null;
let mockDeleting=false;
let mockPrefsWait:Promise<number>|null=null;
const mockListeners=new Set<(e:{userId:string|null;reason:string})=>void>();
const mockEnd=new Set<()=>Promise<void>>();
const mockLock=new Set<()=>void>();
const mockPlay=jest.fn(async(_text:string)=>undefined);
const mockStop=jest.fn();
const mockAlert=jest.fn();
const mockEnglish=jest.fn<Promise<void>,[string,number]>(async()=>undefined);
const mockNativeStop=jest.fn(async()=>undefined);
const mockGenericNative=jest.fn();
const mockVietnamese=jest.fn();
jest.mock('@react-native-async-storage/async-storage',()=>({__esModule:true,default:{
 getItem:async(k:string)=>mockStorage.get(k)??null,setItem:async(k:string,v:string)=>{mockStorage.set(k,v);},removeItem:async(k:string)=>{mockStorage.delete(k);},
}}));
jest.mock('../src/more/deviceSettings',()=>({useDeviceSettings:()=>({uiLanguage:'vi'}),getDeviceSettings:()=>({uiLanguage:'vi'}),useReduceMotion:()=>true,useDeviceSettingsReady:()=>true}));
jest.mock('../src/audio/playSample',()=>({playSample:(text:string)=>mockPlay(text),stopSample:()=>mockStop(),getSpeechPreferences:async()=>({dialect:'north',speed:mockPrefsWait?await mockPrefsWait:1.2})}));
jest.mock('../src/auth/session',()=>({session:{info:async()=>mockOwner?{userId:mockOwner}:null,blockedReason:()=>mockBlocked,onUserChange:(fn:(e:{userId:string|null;reason:string})=>void)=>{mockListeners.add(fn);return()=>mockListeners.delete(fn);},onBeforeEnd:(fn:()=>Promise<void>)=>{mockEnd.add(fn);return()=>mockEnd.delete(fn);}},onAccountLocked:(fn:()=>void)=>{mockLock.add(fn);return()=>mockLock.delete(fn);}}));
jest.mock('../src/auth/deleteAccount',()=>({isDeletingAccount:()=>mockDeleting}));
jest.mock('../src/ui/appAlert',()=>({appAlert:(...args:unknown[])=>mockAlert(...args)}));
jest.mock('../src/lesson/SessionRunner',()=>({SessionRunner:()=>null}));
jest.mock('../src/audio/appAudio',()=>({playSfx:jest.fn(),triggerHaptic:jest.fn()}));
let tree:Tree|undefined;
const oldNative=NativeModules.CuTitPlayback;
const ac=globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT?:boolean};
beforeEach(async()=>{
 ac.IS_REACT_ACT_ENVIRONMENT=true;mockOwner='owner-A';mockBlocked=null;mockDeleting=false;mockPrefsWait=null;
 mockListeners.clear();mockEnd.clear();mockLock.clear();mockPlay.mockClear();mockStop.mockClear();mockAlert.mockClear();mockEnglish.mockReset().mockResolvedValue(undefined);mockNativeStop.mockClear();mockGenericNative.mockClear();mockVietnamese.mockClear();
 NativeModules.CuTitPlayback={speakOfflineEnglish:mockEnglish,stop:mockNativeStop,speak:mockGenericNative,speakOffline:mockVietnamese};
 await waitForLearningHydration();await resetLearningState();
});
afterEach(async()=>{await act(async()=>tree?.unmount());tree=undefined;NativeModules.CuTitPlayback=oldNative;delete ac.IS_REACT_ACT_ENVIRONMENT;});
async function mount(ref:string,front:string,back:string){
 addCard({itemRef:ref,front,back,source:'drill'});
 const close=jest.fn();await act(async()=>{tree=ReactTestRenderer.create(<CardReview cards={getDueCards(getLearningState().srs)} onClose={close} onGoHome={()=>{}}/>);await Promise.resolve();});return close;
}
function text(n:ReactTestInstance):string{return n.children.map(c=>typeof c==='string'?c:text(c)).join('');}
function listen(){const n=tree!.root.findAll(x=>typeof x.props.onPress==='function'&&x.props.accessibilityLabel==='Nghe thẻ này')[0];if(n)return n.props.onPress as()=>void;const f=tree!.root.findAll(x=>typeof x.props.onPress==='function'&&/Nghe/.test(x.props.accessibilityLabel??''))[0];expect(f).toBeDefined();return f.props.onPress as()=>void;}
async function pressListen(){const cb=listen();await act(async()=>{cb();await Promise.resolve();});}
function pressText(value:string){const n=tree!.root.findAll(x=>typeof x.props.onPress==='function'&&text(x)===value)[0];expect(n).toBeDefined();act(()=>n.props.onPress());}

test('P1 ordinary dictation card reads actual back answer exactly as public Web, not its prompt',async()=>{
 await mount('path:assemble:q1','Ghép thành tiếng','quả');await pressListen();expect(mockPlay).toHaveBeenCalledWith('quả');expect(mockPlay).not.toHaveBeenCalledWith('Ghép thành tiếng');
});
test('P1 ordinary English translation front uses only local explicit English bridge with real rate',async()=>{
 await mount('sentence:s1','I study Vietnamese.','Tôi học tiếng Việt.');await pressListen();expect(mockEnglish).toHaveBeenCalledTimes(1);expect(mockEnglish.mock.calls[0][0]).toBe('I study Vietnamese.');expect(mockEnglish.mock.calls[0][1]).toBeCloseTo(1.2*.85);expect(mockPlay).not.toHaveBeenCalled();expect(mockGenericNative).not.toHaveBeenCalled();expect(mockVietnamese).not.toHaveBeenCalled();
});
test('P1 absent English voice/bridge is reported honestly rather than sending an English sentence to Vietnamese/provider fallback',async()=>{
 delete NativeModules.CuTitPlayback.speakOfflineEnglish;await mount('sentence:s1','I study Vietnamese.','Tôi học tiếng Việt.');await pressListen();expect(mockAlert).toHaveBeenCalled();expect(mockPlay).not.toHaveBeenCalled();expect(mockGenericNative).not.toHaveBeenCalled();expect(mockVietnamese).not.toHaveBeenCalled();
});


test('owner switch during pending preference read prevents any late English or generic playback',async()=>{
 let resolvePrefs!:(v:number)=>void;mockPrefsWait=new Promise<number>(r=>{resolvePrefs=r;});
 const close=await mount('sentence:s1','A public English cue','Nghĩa A');const stale=listen();await pressListen();
 await act(async()=>{mockOwner='owner-B';mockListeners.forEach(fn=>fn({userId:mockOwner,reason:'signed-in'}));resolvePrefs(1.2);await Promise.resolve();});
 expect(close).toHaveBeenCalledTimes(1);expect(mockEnglish).not.toHaveBeenCalled();expect(mockPlay).not.toHaveBeenCalled();
 await act(async()=>{stale();await Promise.resolve();});expect(mockEnglish).not.toHaveBeenCalled();expect(mockAlert).not.toHaveBeenCalled();
});

test('in-flight English cue stops on actual owner event and a late old error never reaches B',async()=>{
 let reject!: (e:Error)=>void;mockEnglish.mockImplementationOnce(()=>new Promise<void>((_,r)=>{reject=r;}));
 const close=await mount('sentence:s1','Old English cue','Nghĩa A');await pressListen();expect(mockEnglish).toHaveBeenCalledTimes(1);
 await act(async()=>{mockOwner='owner-B';mockListeners.forEach(fn=>fn({userId:mockOwner,reason:'signed-out'}));reject(Error('cannot-speak'));await Promise.resolve();});
 expect(close).toHaveBeenCalledTimes(1);expect(mockNativeStop).toHaveBeenCalledTimes(1);expect(mockAlert).not.toHaveBeenCalled();expect(mockPlay).not.toHaveBeenCalled();
});

test('English cue remains actual installed-local only when native rejects, and unmount stops a live turn',async()=>{
 mockEnglish.mockRejectedValueOnce(Error('no-offline-english-voice'));await mount('sentence:s1','English cue','Nghĩa');await pressListen();expect(mockAlert).toHaveBeenCalledTimes(1);expect(mockPlay).not.toHaveBeenCalled();
 mockAlert.mockClear();let resolve!:()=>void;mockEnglish.mockImplementationOnce(()=>new Promise<void>(r=>{resolve=r;}));await pressListen();
 await act(async()=>{tree!.unmount();});tree=undefined;expect(mockNativeStop).toHaveBeenCalledTimes(1);
 await act(async()=>{resolve();await Promise.resolve();});expect(mockAlert).not.toHaveBeenCalled();expect(mockGenericNative).not.toHaveBeenCalled();
});

test('same known owner keeps ordinary review XP rule; duplicate stale tap cannot double-grade',async()=>{
 await mount('dialect:d3','dứa','pineapple');pressText('Lật thẻ');const grade=tree!.root.findAll(x=>typeof x.props.onPress==='function'&&text(x)==='Nhớ')[0].props.onPress as()=>void;
 act(()=>{mockListeners.forEach(fn=>fn({userId:'owner-A',reason:'password-changed'}));grade();grade();});
 expect(getLearningState().srs['dialect:d3'].repetitions).toBe(1);
 expect(Object.values(getLearningState().xpByDay).reduce((a,b)=>a+b,0)).toBe(1);
});

test('old ordinary grade callback after owner switch never changes new owner card or awards XP',async()=>{
 const ref='path:assemble:q1';await mount(ref,'Ghép thành tiếng','quả');pressText('Lật thẻ');const grade=tree!.root.findAll(x=>typeof x.props.onPress==='function'&&text(x)==='Nhớ')[0].props.onPress as()=>void;
 await act(async()=>{mockOwner='owner-B';mockListeners.forEach(fn=>fn({userId:'owner-B',reason:'signed-in'}));await resetLearningState();addCard({itemRef:ref,front:'B',back:'B',source:'drill'});grade();});
 expect(getLearningState().srs[ref].repetitions).toBe(0);expect(getLearningState().xpByDay).toEqual({});
});
