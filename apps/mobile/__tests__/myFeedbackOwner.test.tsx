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
const mockMarkFeedbackRead=jest.fn();
const mockSend=jest.fn();
const mockBadge=jest.fn();
const mockUpload=jest.fn();
const mockVideo={pick:jest.fn(),drop:jest.fn()};
const mockSessionInfo=jest.fn(async()=>mockOwner);
let mockVersion='1.0.71',mockBuild=117;
const mockPicker={pickImage:jest.fn(),cleanup:jest.fn()};
jest.mock('react-native',()=>({
 Platform:{OS:'ios',Version:'26.5'},NativeModules:{get CuTitMediaPicker(){return mockPicker;}},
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
jest.mock('@vietlearning/api-client',()=>({request:(...args:unknown[])=>mockRequest(...args),send:(...args:unknown[])=>mockSend(...args),GatewayRequestError:class extends Error{constructor(_kind:string,message:string){super(message);}}}));
jest.mock('@vietlearning/api-client/feedback',()=>({markFeedbackRead:(...args:unknown[])=>mockMarkFeedbackRead(...args)}));
jest.mock('../src/push/useUnreadBadge',()=>({useUnreadBadge:(...args:unknown[])=>mockBadge(...args)}));
jest.mock('../src/auth/session',()=>({
 authErrorMessage:()=> 'Chưa xác nhận gửi.',
 onAccountLocked:(cb:()=>void)=>{mockLocked.add(cb);return()=>mockLocked.delete(cb);},
 session:{
  info:()=>mockSessionInfo(),blockedReason:()=>null,getToken:()=>mockCreateGuest(),getUserToken:(owner:Owner,rejected?:string)=>mockGetToken(owner,rejected),
  onUserChange:(cb:(event?:{reason:string})=>void)=>{mockChange.add(cb);return()=>mockChange.delete(cb);},
  onBeforeEnd:(cb:()=>Promise<void>)=>{mockBefore.add(cb);return()=>mockBefore.delete(cb);},
 },
}));


import {MyFeedbackPage} from '../src/more/FeedbackPages';
type FixtureOwner={userId:string;token:string;id:string;body:string};
type Pair={a:FixtureOwner;b:FixtureOwner};
const real=process.env.RN_MY_FEEDBACK_FIXTURE?JSON.parse(process.env.RN_MY_FEEDBACK_FIXTURE):null;
const localPair:Pair={
 a:{userId:a,id:'33333333-3333-4333-8333-333333333333',token:'local-a',body:'Synthetic feedback A private test text'},
 b:{userId:b,id:'44444444-4444-4444-8444-444444444444',token:'local-b',body:'Synthetic feedback B private test text'},
};
let pair:Pair=localPair, nextPair=0;
const own=(x:FixtureOwner):Owner=>({userId:x.userId,kind:'guest'});
const tick=()=>new Promise<void>(r=>setTimeout(r,15));
const props={onBack:()=>{},open:()=>{},previousRoute:'/tro-giup'};
let renderer:ReactTestRenderer|undefined;
let localUnread=new Map<string,boolean>();
function token(user:Owner){if(user.userId===pair.a.userId)return pair.a.token;if(user.userId===pair.b.userId)return pair.b.token;throw Error('foreign owner');}
async function http(path:string,method:string,bearer:string):Promise<{status:number,body:any}>{
 if(!real)throw Error('real fixture not configured');
 const u=new URL(real.url);if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port)throw Error('fixture must be loopback');
 return new Promise((resolve,reject)=>{
  const q=httpRequest(real.url+path,{method,headers:{Authorization:'Bearer '+bearer}},res=>{
   const chunks:Buffer[]=[];res.on('data',x=>chunks.push(Buffer.from(x)));res.on('end',()=>{
    const raw=Buffer.concat(chunks).toString('utf8');resolve({status:res.statusCode!,body:raw?JSON.parse(raw):null});
   });
  });q.on('error',reject);q.end();
 });
}
function fixtureItem(o:FixtureOwner){return {id:o.id,kind:'bug',body:o.body,status:'in_progress',createdAt:'2026-12-29T00:00:00.000Z',unread:!!localUnread.get(o.id),files:[],events:[{at:'2026-12-29T00:00:00.000Z',status:'in_progress',message:'Synthetic receipt'}]};}
async function readList(path:string,opts:any){
 const bearer=await opts.getToken();
 const owner=bearer===pair.a.token?pair.a:pair.b;
 if(real){const r=await http(path,'GET',bearer);expect(r.status).toBe(200);return opts.schema.parse(r.body);}
 return opts.schema.parse({items:[fixtureItem(owner)]});
}
async function markRead(path:string,method:string,body:unknown,signal:AbortSignal,_accept:unknown,_retried:boolean,auth:{getToken:(rejected?:string)=>Promise<string>}){
 expect(method).toBe('POST');expect(body).toBeUndefined();expect(signal.aborted).toBe(false);
 const bearer=await auth.getToken(), owner=bearer===pair.a.token?pair.a:pair.b;
 expect(path).toBe('/v1/feedback/'+owner.id+'/read');
 if(real){const r=await http(path,method,bearer);expect(r.status).toBe(204);return {status:r.status};}
 localUnread.set(owner.id,false);return {status:204};
}
async function unread(o:FixtureOwner){return real?(await http('/v1/feedback/mine/unread-count','GET',o.token)).body.count:localUnread.get(o.id)?1:0;}
async function waitFor(predicate:()=>boolean){for(let i=0;i<100&&!predicate();i++)await act(async()=>{await tick();});expect(predicate()).toBe(true);}
async function mount(){await act(async()=>{renderer=create(<MyFeedbackPage {...props}/>);await tick();});}
async function switchTo(owner:Owner){
 await act(async()=>{for(const cb of mockBefore)await cb();});
 expect(rows()).toHaveLength(0);expect(render()).not.toContain(pair.a.body);expect(render()).not.toContain(pair.b.body);
 await act(async()=>{mockOwner=owner;for(const cb of mockChange)cb();await tick();});
}
const rows=()=>renderer!.root.findAll(x=>String(x.type)==='Pressable'&&x.props.accessibilityState?.expanded!==undefined);
const render=()=>renderer!.root.findAll(x=>String(x.type)==='Text').flatMap(x=>x.children.filter(c=>typeof c==='string')).join(' ');
const refreshed=()=>mockBadge.mock.calls.some(c=>c[0]==='feedback'&&c[1]===true&&typeof c[2]==='string');
beforeEach(()=>{
 jest.clearAllMocks();mockRequest.mockReset();mockSend.mockReset();mockMarkFeedbackRead.mockReset();
 pair=real?real.pairs[nextPair++] : localPair;mockOwner=own(pair.a);localUnread=new Map([[pair.a.id,true],[pair.b.id,true]]);
 mockGetToken.mockImplementation(async(owner)=>{if(mockOwner?.userId!==owner.userId||mockOwner.kind!==owner.kind)throw Error('session-changed');return token(owner);});
 mockRequest.mockImplementation(readList);mockSend.mockImplementation(markRead);
});
afterEach(async()=>{await act(async()=>{renderer?.unmount();renderer=undefined;await tick();});});

test('same mounted screen clears A before switch, ignores stale row, loads only B; genuine B 204 resyncs badge',async()=>{
 await mount();await waitFor(()=>rows().length===1);
 const stale=rows()[0].props.onPress;await switchTo(own(pair.b));await waitFor(()=>rows().length===1);
 await act(async()=>{stale();await tick();});expect(mockSend).not.toHaveBeenCalled();
 await act(async()=>{rows()[0].props.onPress();await tick();});
 await waitFor(()=>refreshed());
 expect(render()).toContain(pair.b.body);expect(render()).not.toContain(pair.a.body);
 expect(mockMarkFeedbackRead).not.toHaveBeenCalled();
 expect(mockSend).toHaveBeenCalledTimes(1);expect(mockSend.mock.calls[0][0]).toBe('/v1/feedback/'+pair.b.id+'/read');
 expect(await unread(pair.a)).toBe(1);expect(await unread(pair.b)).toBe(0);
});

test('delayed authenticated A GET cannot populate B after A→B; old retry token is rejected',async()=>{
 let release!:()=>void;let old:any;let ready=false;
 mockRequest.mockImplementationOnce(async(path,opts)=>{
  old=opts;const actual=await readList(path,opts);
  return new Promise(resolve=>{release=()=>resolve(actual);ready=true;});
 });
 await mount();await waitFor(()=>ready);await switchTo(own(pair.b));await waitFor(()=>rows().length===1);
 expect(old.signal.aborted).toBe(true);await expect(old.getToken('old-token')).rejects.toThrow('session-changed');
 await act(async()=>{release();await tick();});
 await act(async()=>{rows()[0].props.onPress();await tick();});await waitFor(()=>refreshed());
 expect(render()).toContain(pair.b.body);expect(render()).not.toContain(pair.a.body);
 expect(mockSend).toHaveBeenCalledTimes(1);expect(mockSend.mock.calls[0][0]).toBe('/v1/feedback/'+pair.b.id+'/read');
 expect(await unread(pair.a)).toBe(1);expect(await unread(pair.b)).toBe(0);
});

test('actual A read ACK delayed during owner switch cannot mutate B or trigger stale badge; lock also hides B immediately',async()=>{
 let release!:()=>void;let captured:any[]=[];let ready=false;
 mockSend.mockImplementationOnce(async(...args:any[])=>{
  captured=args;const response=await markRead(...args as Parameters<typeof markRead>);
  return new Promise(resolve=>{release=()=>resolve(response);ready=true;});
 });
 await mount();await waitFor(()=>rows().length===1);await act(async()=>{rows()[0].props.onPress();await tick();});await waitFor(()=>ready);
 expect(render()).toContain(pair.a.body);
 await switchTo(own(pair.b));await waitFor(()=>rows().length===1);
 expect(captured[3].aborted).toBe(true);await expect(captured[6].getToken('old-token')).rejects.toThrow('session-changed');
 await act(async()=>{release();await tick();});expect(refreshed()).toBe(false);expect(render()).not.toContain(pair.a.body);
 expect(await unread(pair.a)).toBe(0);expect(await unread(pair.b)).toBe(1);
 await act(async()=>{for(const cb of mockLocked)cb();await tick();});
 expect(rows()).toHaveLength(0);expect(render()).not.toContain(pair.b.body);
});

test('a non-204 response never marks the row read or refreshes the badge',async()=>{
 await mount();await waitFor(()=>rows().length===1);
 mockSend.mockResolvedValueOnce({status:200});
 await act(async()=>{rows()[0].props.onPress();await tick();});
 await waitFor(()=>mockSend.mock.calls.length===1);
 expect(render()).toContain(pair.a.body);expect(render()).toContain('Có tin mới');
 expect(refreshed()).toBe(false);expect(await unread(pair.a)).toBe(1);
});

test('A→B→A does not restore the old A generation; stale callback cannot send',async()=>{
 await mount();await waitFor(()=>rows().length===1);const stale=rows()[0].props.onPress;
 await switchTo(own(pair.b));await waitFor(()=>rows().length===1);
 await switchTo(own(pair.a));await waitFor(()=>rows().length===1);
 await act(async()=>{stale();await tick();});expect(mockSend).not.toHaveBeenCalled();
 expect(render()).not.toContain(pair.a.body);expect(await unread(pair.a)).toBe(1);
});
