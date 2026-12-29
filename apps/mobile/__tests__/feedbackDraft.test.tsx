import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {request as httpRequest} from 'node:http';
import { AuthGuestResponseSchema, FeedbackCreateMetaSchema, FeedbackCreateResponseSchema, MyFeedbackListSchema } from '@vietlearning/contracts/api';

const a='11111111-1111-4111-8111-111111111111', b='22222222-2222-4222-8222-222222222222';
type Owner={userId:string;kind:'guest'|'account'};
let mockOwner:Owner|null={userId:a,kind:'guest'};
const mockChange=new Set<(event?:{reason:string})=>void>();
const mockCreateGuest=jest.fn(async():Promise<string>=>{throw Error('signed-out');});
const mockBefore=new Set<()=>Promise<void>>();
const mockLocked=new Set<()=>void>();
const mockValues=new Map<string,string>();
const mockGetToken=jest.fn(async(owner:Owner,rejected?:string):Promise<string>=>{
  if(mockOwner?.userId!==owner.userId||mockOwner.kind!==owner.kind)throw Error('session-changed');
  return rejected?'fixture-refresh':'fixture-bearer';
});
const mockRequest=jest.fn();
const mockUpload=jest.fn();
const mockVideo={pick:jest.fn(),drop:jest.fn()};
const mockSessionInfo=jest.fn(async()=>mockOwner);
let mockVersion='1.0.71',mockBuild=117;
let mockPlatformOS: 'android' | 'ios' = 'android';
const mockPicker={pickImage:jest.fn(),cleanup:jest.fn()};
jest.mock('react-native',()=>({
 Platform:{get OS(){return mockPlatformOS;},get Version(){return mockPlatformOS==='ios'?'26.5':35;}},NativeModules:{get CuTitMediaPicker(){return mockPicker;}},
 Image:'Image',View:'View',Text:'Text',Pressable:'Pressable',StyleSheet:{create:(s:object)=>s},
}));
jest.mock('../src/more/uploadFeedback',()=>({uploadFeedback:(...args:unknown[])=>mockUpload(...args)}));
jest.mock('../src/more/feedbackVideo',()=>({
 ...jest.requireActual('../src/more/feedbackVideo'),canPickFeedbackVideo:true,
 pickFeedbackVideo:()=>mockVideo.pick(),dropFeedbackVideo:(video:unknown)=>mockVideo.drop(video),
}));
jest.mock('../src/more/DetailParts',()=>({DetailPage:'DetailPage'}));
jest.mock('../src/more/WebControls',()=>({
 MockHeroArt:'MockHeroArt',PrefRadioGroup:'PrefRadioGroup',PrimaryButton:'PrimaryButton',
 QuietButton:'QuietButton',SettingPaper:'SettingPaper',WebField:'WebField',
 WebMockCard:({children,actions}:React.PropsWithChildren<{actions?:React.ReactNode}>)=><>{actions}{children}</>,
}));
jest.mock('../src/more/deviceSettings',()=>({
 useDeviceSettings:()=>({uiLanguage:'vi'}),getDeviceSettings:()=>({uiLanguage:'vi'}),
}));
jest.mock('../src/update/appInfo',()=>({getAppVersion:()=>mockVersion,getNativeAppBuild:()=>mockBuild}));
jest.mock('@react-native-async-storage/async-storage',()=>({
 getItem:jest.fn(async(k:string)=>mockValues.get(k)??null),
 setItem:jest.fn(async(k:string,v:string)=>{mockValues.set(k,v);}),
 removeItem:jest.fn(async(k:string)=>{mockValues.delete(k);}),
}));
jest.mock('@vietlearning/api-client',()=>({request:(...args:unknown[])=>mockRequest(...args)}));
jest.mock('@vietlearning/api-client/feedback',()=>({markFeedbackRead:jest.fn()}));
jest.mock('../src/auth/session',()=>({
 authErrorMessage:()=> 'Chưa xác nhận gửi.',
 onAccountLocked:(cb:()=>void)=>{mockLocked.add(cb);return()=>mockLocked.delete(cb);},
 session:{
  info:()=>mockSessionInfo(),getToken:()=>mockCreateGuest(),getUserToken:(owner:Owner,rejected?:string)=>mockGetToken(owner,rejected),
  onUserChange:(cb:(event?:{reason:string})=>void)=>{mockChange.add(cb);return()=>mockChange.delete(cb);},
  onBeforeEnd:(cb:()=>Promise<void>)=>{mockBefore.add(cb);return()=>mockBefore.delete(cb);},
 },
}));
import {FeedbackPage} from '../src/more/FeedbackPages';
import {feedbackDraftKey,readFeedbackDraft,saveFeedbackDraft,beginFeedbackSend,acknowledgeFeedbackSend,clearLocalFeedbackDraft} from '../src/more/feedbackDraftStore';
class FixtureFormData{
 parts:Array<[string,unknown]>=[];
 append(name:string,value:unknown){this.parts.push([name,value]);}
}
const original=globalThis.FormData;
let renderer:ReactTestRenderer|undefined;
const bodyA='Góp ý thực tế của khách A.';
const bodyB='Góp ý riêng của khách B.';
const tick=()=>new Promise<void>(r=>setImmediate(r));
const ack={id:'33333333-3333-4333-8333-333333333333'};
const props={onBack:()=>{},open:()=>{},previousRoute:'/tro-giup'};
async function mount(){
 await act(async()=>{renderer=create(<FeedbackPage {...props}/>);await tick();});
}
const field=()=>renderer!.root.findAll(x=>String(x.type)==='WebField')[0];
const button=()=>renderer!.root.findAll(x=>String(x.type)==='PrimaryButton')[0];
async function edit(body:string){await act(async()=>{field().props.onChangeText(body);await tick();});}
async function send(){await act(async()=>{button().props.onPress();await tick();});}
async function switchTo(owner:Owner|null){
 await act(async()=>{for(const cb of mockBefore)await cb();mockOwner=owner;for(const cb of mockChange)cb();await tick();});
}
beforeEach(()=>{
 jest.clearAllMocks();mockRequest.mockReset();mockUpload.mockReset();mockValues.clear();mockOwner={userId:a,kind:'guest'};mockVersion='1.0.71';mockBuild=117;mockPlatformOS='android';
 mockGetToken.mockImplementation(async(owner,rejected)=>{if(mockOwner?.userId!==owner.userId||mockOwner.kind!==owner.kind)throw Error('session-changed');return rejected?'fixture-refresh':'fixture-bearer';});
 mockUpload.mockResolvedValue(undefined);
 mockRequest.mockImplementation(async(_path,opts)=>{await opts.getToken();return opts.schema.parse(ack);});
 (globalThis as unknown as {FormData:typeof FixtureFormData}).FormData=FixtureFormData;
});
afterEach(async()=>{await act(async()=>{renderer?.unmount();renderer=undefined;await tick();});globalThis.FormData=original;});

test('actual Compose saves and reloads only its owner; new owner cannot see old draft',async()=>{
 await mount();await edit(bodyA);
 expect(await readFeedbackDraft(a)).toMatchObject({body:bodyA,kind:'bug',ownerId:a});
 await switchTo({userId:b,kind:'guest'});expect(field().props.value).toBe('');
 await edit(bodyB);await switchTo({userId:a,kind:'guest'});
 expect(field().props.value).toBe(bodyA);expect(await readFeedbackDraft(b)).toMatchObject({body:bodyB});
 expect(mockRequest).not.toHaveBeenCalled();
});

test('no session and no way to get one: typed input stays, nothing is sent or attributed',async()=>{
 mockOwner=null;await mount();await edit(bodyA);await send();
 expect(field().props.value).toBe(bodyA);expect(mockRequest).not.toHaveBeenCalled();expect(mockGetToken).not.toHaveBeenCalled();
 expect(mockValues.size).toBe(0);
 await switchTo({userId:b,kind:'guest'});expect(field().props.value).toBe('');expect(mockValues.size).toBe(0);
});

test('chưa có phiên: bấm Gửi thì tạo khách như web, bài đang viết và ảnh đi theo khách đó, gửi đúng một lần',async()=>{
 mockOwner=null;
 mockCreateGuest.mockImplementationOnce(async()=>{mockOwner={userId:b,kind:'guest'};for(const cb of mockChange)cb({reason:'guest'});return 'fixture-bearer';});
 await mount();await edit(bodyA);
 mockPicker.pickImage.mockResolvedValueOnce({uri:'file:///cache/g.jpg',name:'g.jpg',type:'image/jpeg',width:10,height:10,size:1000});
 await act(async()=>{renderer!.root.findByProps({testID:'feedback-photo-add'}).props.onPress();await tick();});
 await send();await act(async()=>{await tick();await tick();});
 expect(mockCreateGuest).toHaveBeenCalledTimes(1);expect(mockUpload).toHaveBeenCalledTimes(1);
 const parts=mockUpload.mock.calls[0][0].parts;
 expect(JSON.parse(parts[0][1]).body).toBe(bodyA);expect(parts).toHaveLength(2);
 expect(await readFeedbackDraft(b)).toBeNull();
 expect(JSON.stringify(renderer!.toJSON())).toContain('Cảm ơn bạn!');
});

test('real version/build, durable attempt before request, 401 owner callback and exact ACK',async()=>{
 await mount();await edit(bodyA);
 mockRequest.mockImplementationOnce(async(path,opts)=>{
  expect(path).toBe('/v1/feedback');
  expect(await readFeedbackDraft(a)).toMatchObject({body:bodyA,attempt:expect.any(String)});
  expect(opts.body.parts).toEqual([['meta',JSON.stringify({kind:'bug',body:bodyA,context:{appVersion:'1.0.71',build:'117',platform:'android',osVersion:'35',locale:'vi',route:'/tro-giup',recentRoutes:['/tro-giup']}})]]);
  expect(await opts.getToken()).toBe('fixture-bearer');expect(await opts.getToken('fixture-bearer')).toBe('fixture-refresh');
  return opts.schema.parse(ack);
 });
 await send();expect(mockRequest).toHaveBeenCalledTimes(1);expect(await readFeedbackDraft(a)).toBeNull();
 expect(JSON.stringify(renderer!.toJSON())).toContain('Cảm ơn bạn!');
});

test('iOS offers genuine text feedback, exact native metadata and no unverified attachment actions',async()=>{
 mockPlatformOS='ios';await mount();await edit(bodyA);
 expect(button().props.disabled).toBe(false);
 expect(renderer!.root.findAllByProps({testID:'feedback-photo-add'})).toHaveLength(0);
 expect(renderer!.root.findAllByProps({testID:'feedback-video-add'})).toHaveLength(0);
 mockRequest.mockImplementationOnce(async(path,opts)=>{
  expect(path).toBe('/v1/feedback');
  const meta=FeedbackCreateMetaSchema.parse(JSON.parse(opts.body.parts[0][1]));
  expect(meta.context).toEqual({appVersion:'1.0.71',build:'117',platform:'ios',osVersion:'26.5',locale:'vi',route:'/tro-giup',recentRoutes:['/tro-giup']});
  expect(opts.body.parts).toHaveLength(1);expect(await opts.getToken()).toBe('fixture-bearer');
  return opts.schema.parse(ack);
 });
 await send();expect(mockRequest).toHaveBeenCalledTimes(1);expect(mockUpload).not.toHaveBeenCalled();
 expect(await readFeedbackDraft(a)).toBeNull();expect(JSON.stringify(renderer!.toJSON())).toContain('Cảm ơn bạn!');
});

test('iOS network failure retains text and never shows fake success; explicit retry sends once and real ACK clears',async()=>{
 mockPlatformOS='ios';await mount();await edit(bodyA);
 mockRequest.mockRejectedValueOnce(Object.assign(Error('offline'),{kind:'offline'}));
 await send();expect(mockRequest).toHaveBeenCalledTimes(1);
 expect(await readFeedbackDraft(a)).toMatchObject({body:bodyA,attempt:expect.any(String)});
 expect(JSON.stringify(renderer!.toJSON())).not.toContain('Cảm ơn bạn!');
 expect(field().props.value).toBe(bodyA);
 await send();expect(mockRequest).toHaveBeenCalledTimes(2);expect(await readFeedbackDraft(a)).toBeNull();
 expect(JSON.stringify(renderer!.toJSON())).toContain('Cảm ơn bạn!');
});

test('iOS owner switch cancels the old send and ignores late ACK, preserving both drafts',async()=>{
 mockPlatformOS='ios';await mount();await edit(bodyA);let release!:(v:unknown)=>void;let options:any;
 mockRequest.mockImplementationOnce(async(_path,opts)=>{options=opts;await opts.getToken();return new Promise(r=>release=r);});
 await send();for(let i=0;i<20&&!options;i++)await act(async()=>{await tick();});expect(options).toBeDefined();await switchTo({userId:b,kind:'guest'});
 expect(options.signal.aborted).toBe(true);await expect(options.getToken('fixture-bearer')).rejects.toThrow('session-changed');
 await edit(bodyB);await act(async()=>{release(ack);await tick();});
 expect(field().props.value).toBe(bodyB);expect(await readFeedbackDraft(a)).toMatchObject({body:bodyA,attempt:expect.any(String)});
 expect(await readFeedbackDraft(b)).toMatchObject({body:bodyB});expect(JSON.stringify(renderer!.toJSON())).not.toContain('Cảm ơn bạn!');
});

test('an unsupported file state cannot silently send text alone on iOS',async()=>{
 await mount();await edit(bodyA);
 const staleAdd=renderer!.root.findByProps({testID:'feedback-photo-add'}).props.onPress;
 mockPicker.pickImage.mockResolvedValueOnce({uri:'file:///cache/f.jpg',name:'f.jpg',type:'image/jpeg',width:10,height:10,size:1000});
 await act(async()=>{staleAdd();await tick();});
 mockPlatformOS='ios';await edit(bodyA+' Updated.');
 expect(button().props.disabled).toBe(true);
 await send();expect(mockUpload).not.toHaveBeenCalled();expect(mockRequest).not.toHaveBeenCalled();
 expect(await readFeedbackDraft(a)).toMatchObject({body:bodyA+' Updated.'});
});

test('failure persists actual draft and unresolved marker, reopening never sends again',async()=>{
 await mount();await edit(bodyA);mockRequest.mockRejectedValueOnce(Error('offline'));await send();
 const persisted=await readFeedbackDraft(a);expect(persisted).toMatchObject({body:bodyA,attempt:expect.any(String)});
 expect(field().props.value).toBe(bodyA);
 await act(async()=>renderer!.unmount());renderer=undefined;await mount();
 expect(field().props.value).toBe(bodyA);expect(JSON.stringify(renderer!.toJSON())).toContain('Chưa xác nhận lần gửi trước');
 expect(mockRequest).toHaveBeenCalledTimes(1);
});

test('owner change during in-flight send aborts response and rejects refresh, never clears A or modifies B',async()=>{
 await mount();await edit(bodyA);let release!:(v:unknown)=>void;let options:any;
 mockRequest.mockImplementationOnce(async(_path,opts)=>{options=opts;await opts.getToken();return new Promise(r=>release=r);});
 await send();for(let i=0;i<20&&!options;i++)await act(async()=>{await tick();});expect(options).toBeDefined();
 await switchTo({userId:b,kind:'guest'});expect(options.signal.aborted).toBe(true);
 await expect(options.getToken('fixture-bearer')).rejects.toThrow('session-changed');
 await edit(bodyB);await act(async()=>{release(ack);await tick();});
 expect(field().props.value).toBe(bodyB);expect(await readFeedbackDraft(a)).toMatchObject({body:bodyA,attempt:expect.any(String)});
 expect(await readFeedbackDraft(b)).toMatchObject({body:bodyB});expect(mockGetToken).toHaveBeenCalledTimes(1);
});

test('ảnh đính kèm đi sau phần chữ, tối đa 3 ảnh, gửi xong thì xóa bản tạm',async()=>{
 await mount();await edit(bodyA);
 const add=()=>renderer!.root.findByProps({testID:'feedback-photo-add'});
 for(let i=0;i<3;i++){
  mockPicker.pickImage.mockResolvedValueOnce({uri:`file:///cache/p${i}.jpg`,name:`p${i}.jpg`,type:'image/jpeg',width:10,height:10,size:1000});
  await act(async()=>{add().props.onPress();await tick();});
 }
 expect(mockPicker.pickImage).toHaveBeenCalledWith(1920);expect(add().props.disabled).toBe(true);
 await act(async()=>{renderer!.root.findByProps({testID:'feedback-photo-remove-1'}).props.onPress();await tick();});
 expect(mockPicker.cleanup).toHaveBeenCalledWith('file:///cache/p1.jpg');
 await send();
 expect(mockRequest).not.toHaveBeenCalled();
 expect(mockUpload.mock.calls[0][0].parts.slice(1)).toEqual([0,2].map(i=>['files',{uri:`file:///cache/p${i}.jpg`,name:`p${i}.jpg`,type:'image/jpeg'}]));
 expect(mockPicker.cleanup).toHaveBeenCalledTimes(3);
});

test('một video gửi kèm, báo phần trăm tải lên, gửi lỗi thì giữ video để gửi lại',async()=>{
 await mount();await edit(bodyA);
 const add=()=>renderer!.root.findByProps({testID:'feedback-video-add'});
 mockVideo.pick.mockRejectedValueOnce(Object.assign(Error('x'),{code:'E_VIDEO_LONG'}));
 await act(async()=>{add().props.onPress();await tick();});
 expect(JSON.stringify(renderer!.toJSON())).toContain('Video dài hơn 60 giây');
 const video={uri:'file:///cache/v.mp4',name:'v.mp4',type:'video/mp4',size:10,durationMs:24_500};
 mockVideo.pick.mockResolvedValueOnce(video);
 await act(async()=>{add().props.onPress();await tick();});
 expect(JSON.stringify(renderer!.toJSON())).toContain('Video 0:24');expect(add().props.disabled).toBe(true);
 let fail!:(err:Error)=>void;
 mockUpload.mockImplementationOnce((_form,opts)=>{opts.onProgress(.4);return new Promise((_ok,no)=>{fail=no;});});
 await send();
 expect(mockUpload.mock.calls[0][0].parts[1]).toEqual(['files',{uri:video.uri,name:'v.mp4',type:'video/mp4'}]);
 expect(renderer!.root.findByProps({accessibilityRole:'progressbar'}).props.accessibilityLabel).toBe('Đã tải lên 40%');
 await act(async()=>{fail(Object.assign(Error('x'),{kind:'offline'}));await tick();});
 expect(mockVideo.drop).not.toHaveBeenCalled();
 await send();expect(mockUpload).toHaveBeenCalledTimes(2);expect(mockVideo.drop).toHaveBeenCalledWith(video);
});

test('ảnh quá nặng thì báo và không giữ lại; đổi tài khoản xóa ảnh của người trước',async()=>{
 await mount();
 const add=()=>renderer!.root.findByProps({testID:'feedback-photo-add'});
 mockPicker.pickImage.mockResolvedValueOnce({uri:'file:///cache/big.jpg',name:'big.jpg',type:'image/jpeg',width:10,height:10,size:6*2**20});
 await act(async()=>{add().props.onPress();await tick();});
 expect(mockPicker.cleanup).toHaveBeenCalledWith('file:///cache/big.jpg');
 expect(JSON.stringify(renderer!.toJSON())).toContain('Ảnh này vẫn quá nặng');
 mockPicker.pickImage.mockResolvedValueOnce({uri:'file:///cache/a.jpg',name:'a.jpg',type:'image/jpeg',width:10,height:10,size:1000});
 await act(async()=>{add().props.onPress();await tick();});
 await switchTo({userId:b,kind:'guest'});
 expect(mockPicker.cleanup).toHaveBeenCalledWith('file:///cache/a.jpg');
 expect(renderer!.root.findAllByProps({testID:'feedback-photo-remove-0'})).toHaveLength(0);
});

test('missing actual native build does not make up metadata or send',async()=>{
 mockBuild=0;mockVersion='0.0.0';await mount();await edit(bodyA);await send();
 expect(mockRequest).not.toHaveBeenCalled();expect(field().props.value).toBe(bodyA);
 expect(await readFeedbackDraft(a)).toMatchObject({body:bodyA});
});

test('exact ACK/delete cannot clear newer or other-owner drafts; invalid record fails closed',async()=>{
 await saveFeedbackDraft(a,{kind:'bug',body:bodyA});await saveFeedbackDraft(b,{kind:'idea',body:bodyB});
 const sending=await beginFeedbackSend(a,{kind:'bug',body:bodyA});
 await saveFeedbackDraft(a,{kind:'other',body:'Newer draft for A.'});await acknowledgeFeedbackSend(sending);
 expect(await readFeedbackDraft(a)).toMatchObject({body:'Newer draft for A.'});
 await clearLocalFeedbackDraft(a);expect(await readFeedbackDraft(a)).toBeNull();expect(await readFeedbackDraft(b)).toMatchObject({body:bodyB});
 mockValues.set(feedbackDraftKey(a),JSON.stringify({version:1,ownerId:b,kind:'bug',body:bodyB}));
 await expect(readFeedbackDraft(a)).rejects.toThrow('feedback-draft-owner');
 await expect(saveFeedbackDraft(a,{kind:'bug',body:bodyA})).rejects.toThrow('feedback-draft-owner');
 expect(JSON.parse(mockValues.get(feedbackDraftKey(a))!).body).toBe(bodyB);
});

// Actual Gateway contract test on isolated PGlite RAM. The UI above uses a controlled
// transport to exercise edge races; this test separately sends the real multipart.
const base=process.env.RN_CONTENT_TEST_GATEWAY;
async function http(path:string,method:string,payload?:string,headers?:Record<string,string>):Promise<unknown>{
 if(!base||!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('Isolated Gateway only');
 return new Promise((resolve,reject)=>{
  const q=httpRequest(base+path,{method,headers:{...headers,...(payload?{'Content-Length':String(Buffer.byteLength(payload))}:{})}},res=>{
   const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('end',()=>{
    if(res.statusCode!==200&&res.statusCode!==201){reject(Error('Isolated feedback HTTP '+res.statusCode));return;}
    try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch{reject(Error('Invalid isolated response'));}
   });
  });q.on('error',reject);q.end(payload);
 });
}
(base?test:test.skip).each(['android','ios'] as const)('actual %s Compose multipart reaches real Gateway, only actual guest owner sees acknowledged feedback',async(platform)=>{
 mockPlatformOS=platform;
 const guest=AuthGuestResponseSchema.parse(await http('/v1/auth/guest','POST','{}',{'Content-Type':'application/json'}));
 const other=AuthGuestResponseSchema.parse(await http('/v1/auth/guest','POST','{}',{'Content-Type':'application/json'}));
 mockOwner={userId:guest.userId,kind:'guest'};
 mockGetToken.mockResolvedValue(guest.accessToken);
 mockRequest.mockImplementationOnce(async(path,opts)=>{
  const token=await opts.getToken();
  expect(FeedbackCreateMetaSchema.parse(JSON.parse(opts.body.parts[0][1])).context.platform).toBe(platform);
  const boundary='cutit-rn-feedback-fixture-boundary';
  const multipart=opts.body.parts.map(([key,value]:[string,string])=>'--'+boundary+'\r\nContent-Disposition: form-data; name="'+key+'"\r\n\r\n'+value+'\r\n').join('')+'--'+boundary+'--\r\n';
  return opts.schema.parse(await http(path,opts.method,multipart,{'Content-Type':'multipart/form-data; boundary='+boundary,Authorization:'Bearer '+token,'x-app-channel':'rn','x-app-build':'117'}));
 });
 await mount();await edit(bodyA);await send();
 // The loopback request is asynchronous; await real ACK rather than fabricate done.
 for(let i=0;i<100&&await readFeedbackDraft(guest.userId);i++){
  await act(async()=>{await new Promise<void>(r=>setTimeout(r,20));});
 }
 expect(await readFeedbackDraft(guest.userId)).toBeNull();
 expect(JSON.stringify(renderer!.toJSON())).toContain('Cảm ơn bạn!');
 const mine=MyFeedbackListSchema.parse(await http('/v1/feedback/mine','GET',undefined,{Authorization:'Bearer '+guest.accessToken}));
 const theirs=MyFeedbackListSchema.parse(await http('/v1/feedback/mine','GET',undefined,{Authorization:'Bearer '+other.accessToken}));
 expect(mine.items).toHaveLength(1);expect(FeedbackCreateResponseSchema.parse({id:mine.items[0].id})).toBeTruthy();
 expect(mine.items[0].body).toBe(bodyA);expect(theirs.items).toHaveLength(0);
},30000);
