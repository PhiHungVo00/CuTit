/// <reference types="node" />
import { createHash } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { BUNDLED, getCourse, getSentenceItems } from '../../../packages/content/src/source';
import { HONORIFIC_PAIRS_20, getHonorificPairs } from '../../../packages/content/src/honorifics/HonorificInterpreter';
import { DIALECT_DICTIONARY, getDialectEntries } from '../../../packages/content/src/dialects/dialectMap';
import { TONE_SETS, getToneSets } from '../../../packages/content/src/pitch/toneSets';
import { assembleRelease } from '../src/content/release';
import { applyContent, bundledVersion, getContentVersion } from '../src/content/source';
import { createContentSync } from '../src/content/sync';
import { applySyncedLearningState, getLearningState, resetLearningState, waitForLearningHydration, type SrsCard } from '../src/lesson/learningStore';
import { HonorificSubScreen } from '../src/more/HonorificSubScreen';
import { DialectSubScreen } from '../src/more/DialectSubScreen';
import { ToneGymSubScreen } from '../src/more/ToneGymSubScreen';
import { minimalPairQuestion, catchToneRound } from '../src/more/toneGymModel';
import { SentenceSubScreen, buildSentenceQueue } from '../src/more/SentenceSubScreen';
import { DrillSubScreen, drillFromKey, generateSession } from '../src/more/DrillSubScreen';
import { practiceMessages } from '../src/i18n/lesson';
import { getPracticeContent } from '../src/more/practiceData';

const mockStorage = new Map<string, string>();
const mockPlaySample = jest.fn(async (_text?:string,_options?:{onUnavailable?():void}) => undefined);
let mockDialect = 'north';
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule:true, default:{
    getItem:async(key:string)=>mockStorage.get(key)??null,
    setItem:async(key:string,value:string)=>{mockStorage.set(key,value);},
    removeItem:async(key:string)=>{mockStorage.delete(key);},
  },
}));
jest.mock('react-native',()=>{
  const {createElement}=require('react');
  return {
    AppState:{currentState:'active',addEventListener:()=>({remove:()=>{}})},
    Pressable:({children,...props}: any)=>createElement('Pressable',props,typeof children==='function'?children({pressed:false}):children),
    Text:'Text',View:'View',Image:'Image',ScrollView:'ScrollView',TextInput:'TextInput',Modal:'Modal',
    StyleSheet:{create:(value:object)=>value},Platform:{OS:'android'},NativeModules:{},Vibration:{vibrate:()=>{}},
  };
});
jest.mock('react-native-svg',()=>({__esModule:true,default:'Svg',Path:'Path'}));
jest.mock('../src/more/deviceSettings',()=>({
  useReduceMotion:()=>true,useDeviceSettings:()=>({uiLanguage:'vi'}),getDeviceSettings:()=>({uiLanguage:'vi'}),
}));
jest.mock('../src/more/MoreParts',()=>({
  MoreZoneHeader:({right,...props}:any)=>require('react').createElement('Header',props,right),MoreBackButton:'Pressable',MoreIcon:'Icon',MoreStreakPill:'Streak',
}));
jest.mock('../src/ui/CuIcon',()=>({CuIcon:'Icon'}));
jest.mock('../src/lesson/LessonIcons',()=>({SpeakerIcon:'Speaker'}));
jest.mock('../src/audio/playSample',()=>({playSample:(...args:unknown[])=>mockPlaySample(...args as []),stopSample:()=>{},getSpeechPreferences:async()=>({dialect:mockDialect})}));
jest.mock('../src/auth/session',()=>({
  session:{info:async()=>null,onUserChange:()=>()=>{},onBeforeEnd:()=>()=>{}},
  onAccountLocked:()=>()=>{},
}));

const H = {...HONORIFIC_PAIRS_20.find(p=>p.id==='h2')!, relationName:'QA published honorific', explanation:'QA approved honorific explanation',reviewed:true};
const D = {...DIALECT_DICTIONARY.find(p=>p.id==='d3')!,north:'QA published north',central:'QA published central',south:'QA published south',reviewed:true};
const D2 = {...D,id:'de-901',north:'QA new north',central:'QA new central',south:'QA new south'};
const D3 = {...D,id:'de-902',north:'QA other north',central:'QA other central',south:'QA other south'};
const T = {...TONE_SETS[0], forms:{ngang:{vi:'QA ngang',en:'QA level'},sac:{vi:'QA sắc',en:'QA rising'}},reviewed:true};
const S = {...BUNDLED.sentences.find(p=>p.id==='s1')!,translation:'QA published sentence',reviewed:true};
const S2 = {...BUNDLED.sentences.find(p=>p.id==='s2')!,showInBuilder:false};
const active = {
  honorificPairs:[H],dialectEntries:[D,D2,D3],toneSets:[T],sentences:[S,S2],
  deprecatedLearnerIds:{honorificPairs:['h1'],dialectEntries:['d1'],toneSets:TONE_SETS.filter(s=>s.id!==T.id).map(s=>s.id)},
};
const noContent = {
  sentences:[],honorificPairs:[],dialectEntries:[],toneSets:[],
  deprecatedLearnerIds:{honorificPairs:HONORIFIC_PAIRS_20.map(p=>p.id),dialectEntries:DIALECT_DICTIONARY.map(p=>p.id),toneSets:TONE_SETS.map(s=>s.id)},
};
const unit = { ...BUNDLED.course.units.find(u=>u.id==='u1')!,title:'QA published chapter',dialectNotes:['d3','d1'] };
// Keep the fixture chapter metadata, but no unrelated lesson refs in the unit pack.
const testUnit = {...unit,lessons:[],testOut:[]};
function publish(shared:object=active, version=bundledVersion+1) {
  const packs=new Map<string,string>();
  const add=(value:object)=>{const raw=JSON.stringify(value);const hash=createHash('sha256').update(raw).digest('hex');packs.set(hash,raw);return hash;};
  const hash=add(shared);
  const uh=add({unit:testUnit,items:{}});
  applyContent(assembleRelease({version,publishedAt:'2026-12-28T00:00:00.000Z',shared:{hash},units:{
    [testUnit.id]:{hash:uh,order:0,lessons:{},testOut:0},
  }},packs));
}
function due(itemRef:string):SrsCard {
  return {itemRef,front:'fixture old front',back:'fixture old back',source:itemRef.split(':')[0],ease:250,intervalDays:1,repetitions:1,dueAt:'2020-01-01T00:00:00.000Z'};
}
let tree:ReactTestRenderer|undefined;
const props={onBack:()=>{},open:()=>{}};
const actEnvironment=globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT?:boolean};
async function show(Component:React.ComponentType<typeof props>) {
  await act(async()=>{tree=create(<Component {...props}/>);});
}
function node(id:string,type='Pressable') {
  return tree!.root.findAllByType(type as never).find(n=>n.props.testID===id);
}
async function press(id:string) {
  const n=node(id);expect(n).toBeDefined();await act(async()=>{n!.props.onPress();});
}
const output=()=>tree!.root.findAllByType('Text' as never).map(n=>n.children.filter(c=>typeof c==='string').join('')).join('\n');
beforeEach(async()=>{
  actEnvironment.IS_REACT_ACT_ENVIRONMENT=true;
  await waitForLearningHydration();
  await resetLearningState();
  applyContent(null);
  mockPlaySample.mockClear();
});
afterEach(async()=>{
  await act(async()=>tree?.unmount());tree=undefined;
  applyContent(null);
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('Honorific visible drawer and selected explanation use latest approved pair; retired pair disappears',async()=>{
  await show(HonorificSubScreen);await press('honorific-open-drawer');
  expect(node('honorific-apply-h1')).toBeDefined();
  await act(async()=>publish());
  expect(node('honorific-apply-h1')).toBeUndefined();
  expect(output()).toContain(H.relationName);
  await press('honorific-apply-h2');
  expect(output()).toContain(H.explanation);
  await act(async()=>publish({...active,honorificPairs:[{...H,explanation:'QA revised explanation'}]},bundledVersion+2));
  expect(output()).toContain('QA revised explanation');
  expect(output()).not.toContain(H.explanation);
});

test('Dialect uses current published entries AND chapter titles, not bundled list; save actual new word',async()=>{
  await show(DialectSubScreen);
  expect(node('dialect-save-d1')).toBeDefined();
  await act(async()=>publish());
  expect(node('dialect-save-d1')).toBeUndefined();
  expect(output()).toContain(D.north);
  await press('dialect-compare-toggle');
  expect(output()).toContain(testUnit.title);
  await press('dialect-save-d3');
  expect(getLearningState().srs['dialect:d3']?.front).toBe(D.north);
  expect(getLearningState().srs['dialect:d3']?.back).toContain(D.south);
});

test('Phương ngữ mở ở miền đã chọn; thiếu bản thu đúng miền thì báo ngay dưới từ, không thay giọng khác',async()=>{
  mockDialect='south';
  try{
    await show(DialectSubScreen);
    const entry=getDialectEntries().find(e=>node(`dialect-play-${e.id}-south`))!;
    expect(node(`dialect-play-${entry.id}-south`)!.props.accessibilityState.selected).toBe(true);
    const missing='Chưa phát được mẫu âm thanh đúng miền. Hãy thử lại sau.';
    expect(output()).not.toContain(missing);
    mockPlaySample.mockImplementationOnce(async(_text,options)=>{options?.onUnavailable?.();return undefined;});
    await press(`dialect-play-${entry.id}-central`);
    expect(mockPlaySample.mock.calls.at(-1)).toEqual([entry.central,expect.objectContaining({dialect:'central',pack:'chung'})]);
    expect(output()).toContain(missing);
    await press(`dialect-play-${entry.id}-south`);
    expect(output()).not.toContain(missing);
  }finally{mockDialect='north';}
});

test('Tone Gym shows and plays actual published form; deprecated sets and empty pool are safe',async()=>{
  await show(ToneGymSubScreen);
  await act(async()=>publish());
  expect(output()).toContain(T.forms.ngang.vi);
  expect(output()).toContain(T.forms.sac.vi);
  await press('gym-pairs-listen');
  expect(Object.values(T.forms).some(f=>f.vi===mockPlaySample.mock.calls.at(-1)?.[0])).toBe(true);
  expect(new Set(getToneSets().map(s=>s.id))).toEqual(new Set([T.id]));
  expect(catchToneRound(3).every(x=>[T.forms.ngang.vi,T.forms.sac.vi].includes(x.word))).toBe(true);
  await act(async()=>publish(noContent,bundledVersion+2));
  expect(node('gym-pairs-listen')).toBeUndefined();
  expect(minimalPairQuestion(3)).toBeUndefined();
  expect(catchToneRound(3)).toEqual([]);
  await press('gym-tab-catch');
  expect(node('gym-catch-start')).toBeUndefined();
  expect(output()).toContain('Hiện chưa có bộ thanh điệu để tập.');
});

test('Sentence screen uses current published eligible queue and exact due SRS; no hidden/retired sentence or fake completion',async()=>{
  await show(SentenceSubScreen);
  await act(async()=>publish());
  expect(output()).toContain(S.translation);
  expect(output()).not.toContain(S2.translation);
  const state=getLearningState();
  expect(buildSentenceQueue({...state,srs:{'sentence:s2':due('sentence:s2'),'sentence:s1':due('sentence:s1')}}).map(s=>s.id)).toEqual(['s1']);
  await act(async()=>publish(noContent,bundledVersion+2));
  expect(node('sentence-check')).toBeUndefined();
  expect(output()).toContain('Chưa có nội dung luyện tập đã phát hành.');
});

test('Drill renders real current due question, uses revision-pinned banks; deprecations and hyphenated admin IDs restore safely',async()=>{
  await applySyncedLearningState(s=>({...s,onboarding:{goal:'test',nativeLang:'en',dialect:'north',level:3,skipIntro:false},srs:{
    'drill:dialect:d1:south':due('drill:dialect:d1:south'),'drill:dialect:d3:south':due('drill:dialect:d3:south'),
  }}));
  await show(DrillSubScreen);
  await act(async()=>publish());
  const t=practiceMessages.t;
  expect(output()).toContain(D.north);
  const drill=drillFromKey('dialect:d3:south',3,17,t,'vi');
  expect(drill&&'answer'in drill&&drill.answer).toBe(D.south);
  expect(drillFromKey('dialect:d1:south',3,17,t,'vi')).toBeNull();
  const match=drillFromKey('match:de-901-de-902',3,17,t,'vi');
  expect(match&&'pairs'in match&&match.pairs.map(p=>p.left).sort()).toEqual([D2.north,D3.north].sort());
  const frozen=getPracticeContent();
  await act(async()=>publish(noContent,bundledVersion+2));
  expect(drillFromKey('dialect:d3:south',3,17,t,'vi')).toBeNull();
  expect(drillFromKey('dialect:d3:south',3,17,t,'vi',frozen)).toEqual(drill);
  const generated=generateSession(123,3,8,t,'vi', ['dialect:d3:south','honorific:h2','fill:s1:0']);
  expect(generated.every(d=>d.key.startsWith('listen:tone:'))).toBe(true);
  expect(generated.every(d=>'options'in d&&d.options.length>1)).toBe(true);
});

// Dedicated opt-in test against a real, isolated, customized Gateway publish.
// Standard suite always runs the above fully rendered typed fixtures.
const gateway=process.env.RN_STANDALONE_CONTENT_GATEWAY;
if(gateway) test('actual isolated Gateway publication travels over HTTP into RN getters and rendered screens, including offline replay',async()=>{
  const storageMap=new Map<string,string>();
  const storage={getItem:async(k:string)=>storageMap.get(k)??null,setItem:async(k:string,v:string)=>{storageMap.set(k,v);},removeItem:async(k:string)=>{storageMap.delete(k);}};
  const fetchOverHttp=(url:string,init?:RequestInit)=>new Promise<Response>((resolve,reject)=>{
    const req=httpRequest(url,{headers:init?.headers as Record<string,string>,signal:init?.signal??undefined},res=>{
      const chunks:Buffer[]=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);
      res.on('end',()=>{const bytes=Buffer.concat(chunks);resolve({status:res.statusCode!,ok:res.statusCode===200,json:async()=>JSON.parse(bytes.toString('utf8')),arrayBuffer:async()=>Uint8Array.from(bytes).buffer} as Response);});
    });req.on('error',reject);req.end();
  });
  await createContentSync({baseUrl:gateway,storage,bundledVersion,onRelease:applyContent,fetch:fetchOverHttp})();
  expect(getContentVersion()).toBeGreaterThan(bundledVersion);
  expect(getHonorificPairs().find(x=>x.id==='h2')?.relationName).toBe(H.relationName);
  expect(getHonorificPairs().some(x=>x.id==='h1')).toBe(false);
  expect(getDialectEntries().find(x=>x.id==='d3')?.north).toBe(D.north);
  expect(getDialectEntries().some(x=>x.id==='d1')).toBe(false);
  expect(getToneSets().map(x=>x.id)).toEqual([T.id]);
  expect(getSentenceItems().find(x=>x.id==='s1')?.translation).toBe(S.translation);
  expect(getSentenceItems().some(x=>x.id==='s2')).toBe(false);
  expect(getCourse().units.find(u=>u.id==='u1')?.title).toBe(testUnit.title);
  const revision=getContentVersion();
  applyContent(null);
  await createContentSync({baseUrl:gateway,storage,bundledVersion,onRelease:applyContent,fetch:async()=>{throw Error('offline');}})();
  expect(getContentVersion()).toBe(revision);
  await show(DialectSubScreen);expect(output()).toContain(D.north);expect(node('dialect-save-d1')).toBeUndefined();
  await act(async()=>tree!.unmount());tree=undefined;
  await show(HonorificSubScreen);await press('honorific-open-drawer');expect(output()).toContain(H.relationName);
  await act(async()=>tree!.unmount());tree=undefined;
  await show(ToneGymSubScreen);expect(output()).toContain(T.forms.ngang.vi);expect(output()).toContain(T.forms.sac.vi);
  await act(async()=>tree!.unmount());tree=undefined;
  await applySyncedLearningState(s=>({...s,srs:{'sentence:s1':due('sentence:s1')}}));
  await show(SentenceSubScreen);expect(output()).toContain(S.translation);
  expect(drillFromKey('dialect:d3:south',3,17,practiceMessages.t,'vi')).toEqual(expect.objectContaining({answer:D.south}));
});
