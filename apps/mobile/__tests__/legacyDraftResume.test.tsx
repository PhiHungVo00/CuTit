const mockLoad=jest.fn();
const mockSave=jest.fn();
const mockFinishTest=jest.fn();
const mockRecord=jest.fn();
jest.mock('../src/lesson/learningStore',()=>({
  loadLessonDraft:(key:string)=>mockLoad(key),saveLessonDraft:(...args:unknown[])=>mockSave(...args),
  persistRankedDraft:async()=>true, listLessonProofReceipts:()=>[],persistLessonProofReceipt:async()=>true,acknowledgeLessonProofReceipt:async()=>undefined,
  finishTestOut:(...args:unknown[])=>mockFinishTest(...args),recordLearningAttempt:(...args:unknown[])=>mockRecord(...args),
  useLearningState:()=>({xpByDay:{}}),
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
const mockDraftOwner={ownerId:'11111111-1111-4111-8111-111111111111',kind:'account' as const,contentVersion:16,signal:new AbortController().signal,current:()=>true};
jest.mock('../src/lesson/lessonDraftOwner',()=>({useLessonDraftOwner:()=>mockDraftOwner}));
const mockProof={ready:Promise.resolve(),speak:jest.fn(),tone:jest.fn(),finish:jest.fn(async()=>undefined)};
const mockOpenProof=jest.fn((_options:{saved?:unknown;onRun(run:unknown):void})=>mockProof);
jest.mock('../src/lesson/verifiedProof',()=>({openLessonProof:(options:{onRun(run:unknown):void})=>mockOpenProof(options)}));
jest.mock('../src/lesson/EarnedMoment',()=>({EarnedMoment:'EarnedMoment',isFirstXpOfDay:()=>false}));
jest.mock('../src/lesson/BadgeNotice',()=>({BadgeNotice:'BadgeNotice'}));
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
test('actual TestOutScreen and SessionRunner preserve an explicitly owner-proven seed fixture and first tries (not raw legacy migration)',async()=>{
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
const firstChoice=()=>{
 const ref=getCourse().units.flatMap(u=>u.lessons).flatMap(l=>l.exercises).find(r=>r.type==='meaning')!;
 return {ref,refs:[ref] as ExerciseRef[]};
};
const proofRun={run:'33333333-3333-4333-8333-333333333333',at:1,revision:'r',owner:mockDraftOwner.ownerId,kind:'lesson' as const,target:'l',dialect:'north' as const,contentVersion:16,contentHash:'0'.repeat(64)};
test('a ranked lesson submits the FIRST answer once, after the retry is done, and keeps it in the draft',async()=>{
 const {refs}=firstChoice();
 const changed=jest.fn(),finished=jest.fn();
 const tree=await render(<SessionRunner refs={refs} seedKey="fixture" title="Fixture" ranked={{kind:'lesson',target:'l'}} draftOwner={mockDraftOwner} draftKey='l'
  onClose={()=>{}} onStateChange={changed} onFinish={finished}/>);
 expect(mockOpenProof).toHaveBeenCalledTimes(1);
 await act(async()=>{await mockOpenProof.mock.calls[0][0].onRun(proofRun);});
 const answer=async(selected:string,correct:boolean)=>{
  const choice=tree.root.findAll(n=>String(n.type)==='ChoiceExerciseView')[0];
  await act(async()=>{choice.props.onDone({key:choice.props.item.key,selected,correct,skipped:false,quality:correct?5:1,answer:'dung'});});
 };
 await answer('sai',false);
 expect(changed).toHaveBeenLastCalledWith(expect.objectContaining({proofAnswers:['sai'],proofRun}));
 expect(mockProof.finish).not.toHaveBeenCalled();
 await answer('dung',true);
 expect(finished).toHaveBeenCalledTimes(1);
 expect(mockProof.finish).toHaveBeenCalledTimes(1);
 expect(mockProof.finish).toHaveBeenCalledWith(['sai']);
});
test('a resumed ranked lesson reopens the saved run with the saved first answers; review and pending never submit',async()=>{
 const {ref}=firstChoice();
 const refs=[ref,ref];
 let draft=startSession(refs);
 draft=answerSession(draft,{key:draft.queue[0].key,correct:true,skipped:false});
 const finished=jest.fn();
 const tree=await render(<SessionRunner refs={refs} seedKey="fixture" title="Fixture" ranked={{kind:'lesson',target:'l'}} draftOwner={mockDraftOwner} draftKey='l'
  initialState={{...draft,proofAnswers:['mot'],proofRun}} onClose={()=>{}} onFinish={finished}/>);
 expect(mockOpenProof).toHaveBeenCalledWith(expect.objectContaining({saved:proofRun}));
 const choice=tree.root.findAll(n=>String(n.type)==='ChoiceExerciseView')[0];
 await act(async()=>{choice.props.onDone({key:choice.props.item.key,selected:'hai',correct:true,skipped:false,quality:5,answer:'hai'});});
 expect(mockProof.finish).toHaveBeenCalledWith(['mot','hai']);
 await act(async()=>{renderer?.unmount();});
 jest.clearAllMocks();
 await render(<SessionRunner review refs={refs} seedKey="fixture" title="Fixture" ranked={{kind:'lesson',target:'l'}} draftOwner={mockDraftOwner} draftKey='l' onClose={()=>{}} onFinish={finished}/>);
 expect(mockOpenProof).not.toHaveBeenCalled();
 await act(async()=>{renderer?.unmount();});
 // Tắt bài nói giữa chừng: câu để dành chưa làm nên chưa nộp.
 const speak:ExerciseRef[]=[{type:'tone',tone:'huyen',word:'ma'}];
 const held=await render(<SessionRunner refs={speak} seedKey="fixture" title="Fixture" ranked={{kind:'lesson',target:'l'}} draftOwner={mockDraftOwner} draftKey='l' onClose={()=>{}} onFinish={finished}/>);
 const tone=held.root.findAll(n=>String(n.type)==='ToneExerciseView')[0];
 await act(async()=>{tone.props.onSkip();});
 expect(finished).toHaveBeenCalledTimes(1);
 expect(mockProof.finish).not.toHaveBeenCalled();
});
