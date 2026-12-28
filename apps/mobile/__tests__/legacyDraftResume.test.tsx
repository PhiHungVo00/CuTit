const mockLoad=jest.fn();
const mockSave=jest.fn();
const mockFinishTest=jest.fn();
const mockRecord=jest.fn();
jest.mock('../src/lesson/learningStore',()=>({
  loadLessonDraft:(key:string)=>mockLoad(key),saveLessonDraft:(...args:unknown[])=>mockSave(...args),
  finishTestOut:(...args:unknown[])=>mockFinishTest(...args),recordLearningAttempt:(...args:unknown[])=>mockRecord(...args),
}));
jest.mock('../src/audio/playSample',()=>({
  getSpeechPreferences:async()=>({dialect:'north'}),stopSample:jest.fn(),
}));
jest.mock('../src/more/deviceSettings',()=>({
  useDeviceSettings:()=>({uiLanguage:'vi',listening:true,speaking:true,haptics:false}),
  getDeviceSettings:()=>({uiLanguage:'vi'}),
  useDeviceSettingsReady:()=>true,
  useReduceMotion:()=>true,
}));
jest.mock('../src/lesson/ExerciseViews',()=>({
  AssembleExerciseView:'AssembleExerciseView',BuildExerciseView:'BuildExerciseView',
  ChoiceExerciseView:'ChoiceExerciseView',TeachCardView:'TeachCardView',ToneExerciseView:'ToneExerciseView',
  SpeakExerciseView:'SpeakExerciseView',StoryExerciseView:'StoryExerciseView',
}));
jest.mock('../src/lesson/TraceExerciseView',()=>({TraceExerciseView:'TraceExerciseView'}));
jest.mock('../src/ui/CuIcon',()=>({CuIcon:'CuIcon'}));
jest.mock('react-native-svg',()=>({__esModule:true,default:'Svg',Defs:'Defs',LinearGradient:'LinearGradient',Rect:'Rect',Stop:'Stop'}));

import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {TestOutScreen} from '../src/lesson/TestOutScreen';
import {SessionRunner} from '../src/lesson/SessionRunner';
import {getCourse,type ExerciseRef} from '../src/lesson/contentData';
import {buildItem,seedOf} from '../src/lesson/buildExercise';
import {answerSession,isCard,startSession,type SessionState} from '../src/lesson/lessonSession';

let renderer:ReactTestRenderer|undefined;
beforeEach(()=>jest.clearAllMocks());
afterEach(async()=>{await act(async()=>{renderer?.unmount();renderer=undefined;});});
async function render(node:React.ReactElement){
 await act(async()=>{renderer=create(node);await new Promise<void>(r=>setImmediate(r));});
 return renderer!;
}
test('actual TestOutScreen and SessionRunner use original migrated old test seed and keep first tries through another real item',async()=>{
 const unit=getCourse().units.find(u=>u.id==='u1')!;
 const seed='u1-test-3';
 let draft:SessionState=startSession(unit.testOut,0);
 // Actual first graded attempts created via reducer; then resume at real choice item.
 let done=false;
 while(draft.pos<draft.queue.length){
   const entry=draft.queue[draft.pos];
   const slots=unit.testOut.slice(0,entry.slot).filter(ref=>!isCard(ref)).length;
   const item=buildItem(entry.ref,seedOf(seed)+slots,4,'north');
   if(done&&item.kind==='choice')break;
   if(!isCard(entry.ref))done=true;
   draft=answerSession(draft,{key:entry.key,correct:false,skipped:false});
 }
 expect(draft.pos).toBeGreaterThan(0);expect(draft.done).toBe(false);
 draft={...draft,legacySeedKey:seed,legacyWeakTones:[]};
 mockLoad.mockResolvedValue(draft);
 const tree=await render(<TestOutScreen unitId={unit.id} onBack={()=>{}} onOpen={()=>{}}/>);
 const runner=tree.root.findByType(SessionRunner);
 expect(runner.props.seedKey).toBe(seed);
 const choice=tree.root.findAll(n=>String(n.type)==='ChoiceExerciseView')[0];
 const current=draft.queue[draft.pos];
 const slots=unit.testOut.slice(0,current.slot).filter(ref=>!isCard(ref)).length;
 const expected=buildItem(current.ref,seedOf(seed)+slots,4,'north');
 expect(choice.props.item).toEqual(expected);
 // One new synthetic actual exercise action (the rendered answer, not fabricated completion).
 await act(async()=>{choice.props.onDone({key:current.key,correct:true,skipped:false,quality:5,answer:choice.props.item.answer});});
 const last=mockSave.mock.calls.at(-1);
 expect(last?.[0]).toBe('kiem-tra:'+unit.id);
 expect(last?.[1]).toMatchObject({legacySeedKey:seed,legacyWeakTones:[],firstTry:{...draft.firstTry,[current.slot]:true}});
 expect(mockFinishTest).not.toHaveBeenCalled();
});
test('actual SessionRunner preserves old weak-tone evidence and new wrong tone in saved state and summary',async()=>{
 const refs:ExerciseRef[]=[{type:'tone',tone:'huyen',word:'ma'}];
 const initial={...startSession(refs,0),legacyWeakTones:['sac']};
 const changed=jest.fn(),finished=jest.fn();
 const tree=await render(<SessionRunner refs={refs} seedKey="fixture" title="Fixture" maxRetries={0} initialState={initial}
  onClose={()=>{}} onStateChange={changed} onFinish={finished}/>);
 const tone=tree.root.findAll(n=>String(n.type)==='ToneExerciseView')[0];
 expect(tone).toBeDefined();
 await act(async()=>{tone.props.onDone({key:initial.queue[0].key,correct:false,skipped:false,quality:1,answer:'ma',tone:'huyen',score:50});});
 expect(changed).toHaveBeenCalledWith(expect.objectContaining({legacyWeakTones:['sac','huyen']}));
 expect(finished).toHaveBeenCalledWith(expect.objectContaining({weakTones:['sac','huyen']}),expect.objectContaining({legacyWeakTones:['sac','huyen']}));
 expect(mockRecord).toHaveBeenCalledTimes(1);
});
