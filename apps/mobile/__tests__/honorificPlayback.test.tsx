import React from 'react';
import {act,create,type ReactTestRenderer,type ReactTestInstance} from 'react-test-renderer';
import { HonorificSubScreen } from '../src/more/HonorificSubScreen';

type Options={baseRate?:number;onUnavailable?():void};
const mockPlay=jest.fn<Promise<void>,[string,Options?]>(async()=>undefined);
const mockStop=jest.fn();
let mockSpeed=1.5;
let mockPrefsWait:Promise<number>|null=null;
jest.mock('../src/more/deviceSettings',()=>({useReduceMotion:()=>true,useDeviceSettings:()=>({uiLanguage:'vi'}),getDeviceSettings:()=>({uiLanguage:'vi'})}));
jest.mock('../src/audio/playSample',()=>({getSpeechPreferences:async()=>({dialect:'north',speed:mockPrefsWait?await mockPrefsWait:mockSpeed}),playSample:(text:string,options?:Options)=>mockPlay(text,options),stopSample:()=>mockStop()}));
jest.mock('../src/more/MoreParts',()=>({MoreZoneHeader:'Header',MoreBackButton:'Pressable',MoreIcon:'Icon'}));
jest.mock('../src/ui/CuIcon',()=>({CuIcon:'Icon'}));
jest.mock('../src/lesson/LessonIcons',()=>({SpeakerIcon:'Speaker'}));
jest.mock('react-native',()=>{
 const {createElement}=require('react');return {Pressable:({children,...props}:any)=>createElement('Pressable',props,typeof children==='function'?children({pressed:false}):children),Text:'Text',View:'View',Image:'Image',ScrollView:'ScrollView',TextInput:'TextInput',Modal:'Modal',StyleSheet:{create:(v:object)=>v},Platform:{OS:'android'},NativeModules:{}};
});
let tree:ReactTestRenderer|undefined;
const environment=globalThis as typeof globalThis&{IS_REACT_ACT_ENVIRONMENT?:boolean};
beforeEach(()=>{environment.IS_REACT_ACT_ENVIRONMENT=true;mockSpeed=1.5;mockPrefsWait=null;mockPlay.mockReset();mockPlay.mockResolvedValue(undefined);mockStop.mockReset();});
afterEach(async()=>{await act(async()=>tree?.unmount());tree=undefined;delete environment.IS_REACT_ACT_ENVIRONMENT;});
async function mount(){await act(async()=>{tree=create(<HonorificSubScreen onBack={()=>{}} open={()=>{}}/>);});}
function label(n:ReactTestInstance):string{return n.children.map(c=>typeof c==='string'?c:label(c)).join('');}
function node(id:string){const p=tree!.root.findAllByType('Pressable' as never).find(n=>n.props.testID===id);expect(p).toBeDefined();return p!;}
async function press(id:string){await act(async()=>{node(id).props.onPress();await Promise.resolve();});}
async function speed(n:number){const p=tree!.root.findAllByType('Pressable' as never).find(p=>label(p)===`${n}x`);expect(p).toBeDefined();await act(async()=>{p!.props.onPress();});}
const output=()=>tree!.root.findAllByType('Text' as never).map(x=>label(x)).join('\n');

test('P1 honorific actually passes selected absolute Web speed, accounting for current device preference',async()=>{
 await mount();for(const rate of [0.8,1,1.2]){
  await speed(rate);await press('honorific-listen');
  const [text,opts]=mockPlay.mock.calls.at(-1)!;expect(text.length).toBeGreaterThan(2);
  expect(opts?.baseRate).toBeCloseTo(rate/mockSpeed,8);expect(opts?.baseRate!*mockSpeed).toBeCloseTo(rate,8);
 }
});
test('P1 honorific pending playback offers stop and does not falsely survive interruption',async()=>{
 let complete!:()=>void;mockPlay.mockImplementationOnce(()=>new Promise<void>(r=>{complete=r;}));await mount();await press('honorific-listen');
 expect(output()).toContain('Đang đọc… (bấm để dừng)');expect(node('honorific-listen').props.accessibilityState.selected).toBe(true);
 await press('honorific-listen');expect(mockStop).toHaveBeenCalledTimes(1);expect(output()).not.toContain('Đang đọc… (bấm để dừng)');
 await act(async()=>{complete();await Promise.resolve();});expect(output()).not.toContain('Đang đọc… (bấm để dừng)');
});
test('P1 honorific playback failure shows existing truthful error and clears on retry',async()=>{
 mockPlay.mockImplementationOnce(async(_text,options)=>{options?.onUnavailable?.();return undefined;});await mount();await press('honorific-listen');
 expect(output()).toContain('Không phát được âm thanh. Vui lòng thử lại.');await press('honorific-listen');expect(output()).not.toContain('Không phát được âm thanh. Vui lòng thử lại.');
});


test('stale pending main sample stops on content choice change and late old failure stays hidden',async()=>{
 let complete!:()=>void;let oldOptions:Options|undefined;
 mockPlay.mockImplementationOnce((_text,options)=>{oldOptions=options;return new Promise<void>(r=>{complete=r;});});
 await mount();await press('honorific-listen');
 await press('honorific-who-friend');expect(mockStop).toHaveBeenCalledTimes(1);
 await act(async()=>{oldOptions?.onUnavailable?.();complete();await Promise.resolve();});
 expect(output()).not.toContain('Không phát được âm thanh. Vui lòng thử lại.');
 expect(output()).not.toContain('Đang đọc… (bấm để dừng)');
 await press('honorific-listen');expect(mockPlay.mock.calls).toHaveLength(2);expect(mockPlay.mock.calls[0][0]).not.toBe(mockPlay.mock.calls[1][0]);
});

test('drawer play/stop uses actual pair example and cancels the main turn; close cancels its own native playback',async()=>{
 let releaseMain!:()=>void;mockPlay.mockImplementationOnce(()=>new Promise<void>(r=>{releaseMain=r;}));
 await mount();await press('honorific-listen');await press('honorific-open-drawer');
 const pair=tree!.root.findAllByType('Pressable' as never).find(p=>String(p.props.testID??'').startsWith('honorific-play-pair-'))!;
 expect(pair).toBeDefined();let releaseDrawer!:()=>void;mockPlay.mockImplementationOnce(()=>new Promise<void>(r=>{releaseDrawer=r;}));
 await press(pair.props.testID);expect(mockStop).toHaveBeenCalledTimes(1);expect(mockPlay).toHaveBeenCalledTimes(2);expect(mockPlay.mock.calls[1][1]?.baseRate).toBeCloseTo(1/mockSpeed);
 expect(node(pair.props.testID).props.accessibilityState.selected).toBe(true);
 await press('honorific-close-drawer');expect(mockStop).toHaveBeenCalledTimes(2);
 await act(async()=>{releaseMain();releaseDrawer();await Promise.resolve();});expect(output()).not.toContain('Đang đọc… (bấm để dừng)');
});

test('unmount during playback preference read prevents late audio; in-flight play cleanup stops only active turn',async()=>{
 let resolvePrefs!:(v:number)=>void;mockPrefsWait=new Promise<number>(r=>{resolvePrefs=r;});await mount();await press('honorific-listen');
 await act(async()=>{tree!.unmount();});tree=undefined;
 await act(async()=>{resolvePrefs(1.5);await Promise.resolve();});expect(mockPlay).not.toHaveBeenCalled();expect(mockStop).not.toHaveBeenCalled();
 mockPrefsWait=null;let finish!:()=>void;mockPlay.mockImplementationOnce(()=>new Promise<void>(r=>{finish=r;}));await mount();await press('honorific-listen');
 await act(async()=>{tree!.unmount();});tree=undefined;expect(mockStop).toHaveBeenCalledTimes(1);
 await act(async()=>{finish();await Promise.resolve();});
});
