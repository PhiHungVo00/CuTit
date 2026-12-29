import React from 'react';
import { Buffer } from 'buffer';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const A = { userId: '00000000-0000-4000-8000-000000000001', kind: 'account' as const };
const B = { userId: '00000000-0000-4000-8000-000000000002', kind: 'account' as const };
type ProbeOwner = {userId:string; kind:'account'|'guest'};
let mockOwner:ProbeOwner = A;
const mockOwnerListeners = new Set<(e: { reason: string; userId: string })=>void>();
const mockSettingsListeners = new Set<(source: 'local'|'remote')=>void>();
let mockDevice = { uiLanguage:'vi', aiProvidersAck:3, voiceConsent:true, cameraConsent:true };
const mockGetToken = jest.fn(async (owner: typeof A) => {
  if (owner.userId !== mockOwner.userId) throw Error('wrong owner');
  return 'synthetic-owner-token';
});
let mockVersion: string | undefined = '2';
let mockSnapshotOwner: string | undefined;
const mockRequest = jest.fn(async (path: string, opts: any) => {
  if (opts?.getToken) await opts.getToken();
  if (path === '/v1/sync') return {
    accepted:[], duplicates:[], snapshot:{
      userId:mockSnapshotOwner ?? mockOwner.userId,
      consents:mockVersion === undefined ? [] : [{key:'camera', version:mockVersion}],
    }
  };
  if(path === '/v1/vision/label') return {mock:false,items:[{vi:'cái cốc',en:'cup'}]};
  throw Error('unexpected path');
});
const mockFlush = jest.fn(async () => true);
const mockImage = { base64:Buffer.concat([Buffer.from([0xff,0xd8,0xff,0xe0]),Buffer.alloc(200,7)]).toString('base64'), uri:'file:///synthetic.jpg' };
const mockNativePhoto = jest.fn(async () => ({base64:mockImage.base64}));
const mockCapture = jest.fn(async () => mockImage);
const mockSend = jest.fn(async () => ({ mock:false, reply:'Đáp thật', newWords:[] }));
const mockStorage = new Map<string,string>();
let mockReadyCommit: Promise<void> | undefined;
const mockUpdateSettings = jest.fn(async (patch: object, guard?:()=>boolean) => {
  if(mockReadyCommit) await mockReadyCommit;
  if (!guard || guard()) {mockDevice = {...mockDevice, ...patch}; mockSettingsListeners.forEach(f=>f('local'));}
});
function owner(next: ProbeOwner) {
  mockOwner=next;
  mockOwnerListeners.forEach(f=>f({reason:'signed-in',userId:next.userId}));
}
function cameraConsent(value:boolean) {
  mockDevice={...mockDevice,cameraConsent:value};
  mockSettingsListeners.forEach(f=>f('local'));
}
jest.mock('react-native',()=>({
  NativeModules:{CuTitStudyPhoto:{pickStudyPhoto: (...args: unknown[])=>(mockNativePhoto as jest.Mock)(...args)}},
  PermissionsAndroid:{PERMISSIONS:{CAMERA:'camera'},RESULTS:{GRANTED:'granted'},request:async()=> 'granted'},
  Platform:{OS:'android'},Linking:{openSettings:jest.fn()},
  Modal:'Modal',Pressable:'Pressable',ScrollView:'ScrollView',Text:'Text',View:'View',Image:'Image',TextInput:'TextInput',KeyboardAvoidingView:'KeyboardAvoidingView',
  Keyboard:{addListener:()=>({remove(){}}),dismiss:jest.fn()},useWindowDimensions:()=>({width:390}),
  StyleSheet:{create:(x:object)=>x,absoluteFill:{}}
}));
jest.mock('@react-native-async-storage/async-storage',()=>({__esModule:true,default:{
  getItem:async(k:string)=>mockStorage.get(k)??null,setItem:async(k:string,v:string)=>void mockStorage.set(k,v),
  removeItem:async(k:string)=>void mockStorage.delete(k),getAllKeys:async()=>[...mockStorage.keys()]
}}));
jest.mock('@vietlearning/api-client',()=>({...jest.requireActual('@vietlearning/api-client'),request:(...a: unknown[])=>(mockRequest as jest.Mock)(...a)}));
jest.mock('../src/auth/session',()=>({session:{
  info:async()=>mockOwner, getToken:async()=> 'synthetic-owner-token',getUserToken:(...a: unknown[])=>(mockGetToken as jest.Mock)(...a),
  blockedReason:()=>null,onUserChange:(fn:any)=>{mockOwnerListeners.add(fn);return()=>mockOwnerListeners.delete(fn);}
}}));
jest.mock('../src/sync/syncEngine',()=>({flush:(...a:unknown[])=>(mockFlush as jest.Mock)(...a),syncNow:(...a:unknown[])=>(mockFlush as jest.Mock)(...a)}));
jest.mock('../src/more/deviceSettings',()=>({
  getDeviceSettings:()=>mockDevice,readDeviceSettings:async()=>mockDevice,
  subscribeDeviceSettingsChanges:(fn:any)=>{mockSettingsListeners.add(fn);return()=>mockSettingsListeners.delete(fn);},
  useDeviceSettings:()=>jest.requireActual('react').useSyncExternalStore((fn:any)=>{mockSettingsListeners.add(fn);return()=>mockSettingsListeners.delete(fn);},()=>mockDevice),
  updateDeviceSettings:(...a:unknown[])=>(mockUpdateSettings as jest.Mock)(...a),useReduceMotion:()=>true,
}));
jest.mock('../src/chat/chatGateway',()=>({chatOwner:async()=>mockOwner,sendTurn:(...a:unknown[])=>(mockSend as jest.Mock)(...a),summarize:jest.fn()}));
jest.mock('../src/audio/playSample',()=>({playSample:jest.fn(),getSpeechPreferences:async()=>({dialect:'north'})}));
jest.mock('../src/lesson/learningStore',()=>({useLearningState:()=>({srs:{}}),addCard:jest.fn()}));
jest.mock('../src/ui/CuIcon',()=>({CuIcon:'CuIcon'}));jest.mock('../src/chat/ChatIcon',()=>({ChatIcon:'ChatIcon'}));
jest.mock('../src/lesson/LessonIcons',()=>({SpeakerIcon:'SpeakerIcon'}));
jest.mock('../src/more/DetailParts',()=>({DetailPage:'DetailPage'}));jest.mock('../src/more/WebControls',()=>({PrimaryButton:'PrimaryButton',QuietButton:'QuietButton'}));
jest.mock('../src/shell/serviceStatus',()=>({serviceMessages:{t:(x:string)=>x}}));
jest.mock('../src/chat/useChatVoice',()=>({useChatVoice:()=>({recording:false,uploading:false,note:'',clearNote:jest.fn(),toggle:jest.fn(),toggleBound:jest.fn(),showFailure:jest.fn()})}));
jest.mock('react-native-svg',()=>({__esModule:true,default:'Svg',Path:'Path'}));
jest.mock('react-native-safe-area-context',()=>({SafeAreaInsetsContext:jest.requireActual('react').createContext(null)}));
jest.mock('../src/ui/appAlert',()=>({appAlert:jest.fn()}));

import { CameraStudyPage } from '../src/more/CameraStudyPage';
import { ChatScreen } from '../src/chat/ChatScreen';
import { studyPhotoMessages } from '../src/chat/studyPhoto';
import { conversationMessages } from '../src/i18n/tools';

let renderer:ReactTestRenderer|undefined;
const tick=async()=>{for(let i=0;i<24;i++) await Promise.resolve();await new Promise<void>(r=>setTimeout(r,0));};
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return{promise,resolve};}
const requests=(p:string)=>mockRequest.mock.calls.filter(a=>a[0]===p);
const text=()=>renderer!.root.findAll(n=>String(n.type)==='Text').map(n=>n.props.children).flat().join(' ');
async function mountCamera(){await act(async()=>{renderer=create(<CameraStudyPage onBack={jest.fn()} />);await tick();});}
async function choose(){await act(async()=>{renderer!.root.findByProps({label:studyPhotoMessages.t('pick')}).props.onPress();await tick();});}
async function mountChat(){await act(async()=>{renderer=create(<ChatScreen capturePhoto={mockCapture} />);await tick();});}
async function pressChat(label:string){await act(async()=>{renderer!.root.findAllByProps({accessibilityLabel:label}).find(n=>typeof n.props.onPress==='function')!.props.onPress();await tick();});}

beforeEach(()=>{
  jest.clearAllMocks();mockOwner=A;mockStorage.clear();
  cameraConsent(true);mockDevice={uiLanguage:'vi',aiProvidersAck:3,voiceConsent:true,cameraConsent:true};mockVersion='2';mockSnapshotOwner=undefined;mockReadyCommit=undefined;
  mockNativePhoto.mockResolvedValue({base64:mockImage.base64});mockCapture.mockResolvedValue(mockImage);
  mockSend.mockResolvedValue({mock:false,reply:'Đáp thật',newWords:[]});
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
});
afterEach(async()=>{await act(async()=>{renderer?.unmount();renderer=undefined;await tick();});});

test('old camera consent version cannot open picker or send an image',async()=>{
  mockVersion='1';await mountCamera();await choose();
  expect(mockNativePhoto).not.toHaveBeenCalled();
  expect(requests('/v1/vision/label')).toHaveLength(0);
});
test('a different snapshot owner cannot open picker or send an image',async()=>{
  mockSnapshotOwner=B.userId;await mountCamera();await choose();
  expect(mockNativePhoto).not.toHaveBeenCalled();
  expect(requests('/v1/vision/label')).toHaveLength(0);
});
test('camera A picker resolves after identity changes to B: no upload or preview',async()=>{
  const picked=deferred<{base64:string}>();
  mockNativePhoto.mockReturnValueOnce(picked.promise);
  await mountCamera();await choose();expect(mockNativePhoto).toHaveBeenCalledTimes(1);
  await act(async()=>{owner(B);picked.resolve({base64:mockImage.base64});await tick();});
  expect(requests('/v1/vision/label')).toHaveLength(0);
  expect(renderer!.root.findAllByProps({accessibilityLabel:studyPhotoMessages.t('photoAlt')})).toHaveLength(0);
});
test('camera consent revoked while photo is pending, regrant cannot resurrect the old image',async()=>{
  const picked=deferred<{base64:string}>();
  mockNativePhoto.mockReturnValueOnce(picked.promise);
  await mountCamera();await choose();expect(mockNativePhoto).toHaveBeenCalledTimes(1);
  await act(async()=>{cameraConsent(false);cameraConsent(true);picked.resolve({base64:mockImage.base64});await tick();});
  expect(requests('/v1/vision/label')).toHaveLength(0);
  expect(renderer!.root.findAllByProps({accessibilityLabel:studyPhotoMessages.t('photoAlt')})).toHaveLength(0);
});
test('valid owner+v2 requires server ACK and owner-bound image request, then stale result disappears on revoke',async()=>{
  await mountCamera();await choose();
  expect(requests('/v1/sync').length).toBeGreaterThanOrEqual(2);
  expect(requests('/v1/vision/label')).toHaveLength(1);
  expect(typeof requests('/v1/vision/label')[0][1].getToken).toBe('function');
  expect(text()).toContain('cái cốc');
  await act(async()=>{cameraConsent(false);await tick();});
  expect(text()).not.toContain('cái cốc');
  expect(renderer!.root.findAllByProps({accessibilityLabel:studyPhotoMessages.t('photoAlt')})).toHaveLength(0);
});
test('chat A photo revoked and regranted while capture pending never sends stale image',async()=>{
  const picked=deferred<typeof mockImage>();mockCapture.mockReturnValueOnce(picked.promise);
  await mountChat();await pressChat(conversationMessages.t('takePhoto'));
  expect(mockCapture).toHaveBeenCalledTimes(1);
  await act(async()=>{cameraConsent(false);cameraConsent(true);picked.resolve(mockImage);await tick();});
  expect(mockSend).not.toHaveBeenCalled();
});
test('chat old camera grant cannot invoke picker or send',async()=>{
  mockVersion='1';await mountChat();await pressChat(conversationMessages.t('takePhoto'));
  expect(mockCapture).not.toHaveBeenCalled();
  expect(mockSend).not.toHaveBeenCalled();
});

test('chat image retry after revoke cannot resend bytes, and prior image is removed',async()=>{
  mockSend.mockRejectedValueOnce(new Error('synthetic offline'));
  await mountChat();await pressChat(conversationMessages.t('takePhoto'));
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(renderer!.root.findAllByProps({accessibilityLabel:conversationMessages.t('imageSent')}).length).toBeGreaterThan(0);
  const retryButtons=()=>renderer!.root.findAll(n=>String(n.type)==='Pressable' && n.findAll(c=>String(c.type)==='Text'&&c.props.children===conversationMessages.t('resend')).length>0);
  expect(retryButtons()).toHaveLength(1);
  const staleRetry=retryButtons()[0].props.onPress;
  await act(async()=>{cameraConsent(false);cameraConsent(true);await tick();});
  expect(renderer!.root.findAllByProps({accessibilityLabel:conversationMessages.t('imageSent')})).toHaveLength(0);
  expect(retryButtons()).toHaveLength(0);
  await act(async()=>{staleRetry();await tick();});
  expect(mockSend).toHaveBeenCalledTimes(1);
});
test('camera dialog approval delayed across owner switch cannot grant or open for owner B',async()=>{
  cameraConsent(false);await mountCamera();await choose();
  const prompt=renderer!.root.findByProps({label:studyPhotoMessages.t('consentAgree')});
  const saving=deferred<void>();mockReadyCommit=saving.promise;
  await act(async()=>{prompt.props.onPress();await tick();});
  await act(async()=>{owner(B);saving.resolve();await tick();});
  expect(mockDevice.cameraConsent).toBe(false);
  expect(mockNativePhoto).not.toHaveBeenCalled();
  expect(requests('/v1/vision/label')).toHaveLength(0);
});

test('actual native SSE sender rechecks exact server ACK before 401 retry', async()=>{
  const {beginCameraAccess}=jest.requireActual('../src/chat/cameraConsent') as typeof import('../src/chat/cameraConsent');
  const {sendTurn}=jest.requireActual('../src/chat/chatGateway') as typeof import('../src/chat/chatGateway');
  const access=await beginCameraAccess();
  expect(access).toBeDefined();
  const original=globalThis.XMLHttpRequest;
  let sends=0;
  class DeniedXHR {
    status=401;responseText='{"error":"invalid_token"}';onload?:()=>void;
    open(){}setRequestHeader(){}abort(){}
    send(){sends++;mockVersion=undefined;queueMicrotask(()=>this.onload?.());}
  }
  (globalThis as any).XMLHttpRequest=DeniedXHR;
  try{
    await expect(sendTurn(mockOwner,{
      sessionId:'00000000-0000-4000-8000-000000000009',userText:'Ảnh fixture',history:[],imageBase64:mockImage.base64,
    },()=>{},new AbortController().signal,access)).rejects.toMatchObject({code:'camera_consent_required'});
    expect(sends).toBe(1);
    expect(requests('/v1/sync').length).toBeGreaterThanOrEqual(2);
  }finally{globalThis.XMLHttpRequest=original;}
});

test('remote camera revoke during image response prevents partial output, preview and final labels',async()=>{
  const previous=mockRequest.getMockImplementation()!;
  const reply=deferred<{mock:boolean;items:Array<{vi:string;en:string}>}>();
  mockRequest.mockImplementation((async(path:string,opts:any)=>path==='/v1/vision/label'?reply.promise:previous(path,opts)) as any);
  try {
    await mountCamera();await choose();expect(requests('/v1/vision/label')).toHaveLength(1);
    expect(renderer!.root.findAllByProps({accessibilityLabel:studyPhotoMessages.t('photoAlt')})).toHaveLength(0);
    await act(async()=>{mockVersion=undefined;reply.resolve({mock:false,items:[{vi:'nhãn cũ',en:'old label'}]});await tick();});
    expect(text()).not.toContain('nhãn cũ');
    expect(renderer!.root.findAllByProps({accessibilityLabel:studyPhotoMessages.t('photoAlt')})).toHaveLength(0);
  }finally{mockRequest.mockImplementation(previous);}
});
test('image SSE tokens are not displayed before final ACK; revoked reply discarded',async()=>{
  const reply=deferred<{mock:boolean;reply:string;newWords:never[]}>();
  (mockSend as jest.Mock).mockImplementationOnce(async(_owner:any,_body:any,onEvent:any)=>{
    onEvent({type:'token',text:'Dòng ảnh tạm'});return reply.promise;
  });
  await mountChat();await pressChat(conversationMessages.t('takePhoto'));
  expect(mockSend).toHaveBeenCalledTimes(1);
  expect(text()).not.toContain('Dòng ảnh tạm');
  await act(async()=>{mockVersion=undefined;reply.resolve({mock:false,reply:'Kết quả ảnh cũ',newWords:[]});await tick();});
  expect(text()).not.toContain('Kết quả ảnh cũ');
  expect(renderer!.root.findAllByProps({accessibilityLabel:conversationMessages.t('imageSent')})).toHaveLength(0);
});
