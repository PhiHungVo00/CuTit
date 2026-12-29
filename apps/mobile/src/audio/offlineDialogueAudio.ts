import { NativeModules } from 'react-native';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import { stopSample } from './playSample';

interface OfflinePlayback {
  speakOffline?: (text: string, rate: number) => Promise<void>;
  speakOfflineEnglish?: (text: string, rate: number) => Promise<void>;
  stop?: () => Promise<void>;
}
type Result = 'played' | 'unavailable' | 'interrupted';
interface Turn { owner: object; release(): void; native: OfflinePlayback }
let active: Turn | undefined;

function stopActive() {
  const turn = active;
  if (!turn) return;
  active = undefined;
  turn.release();
  try { void turn.native.stop?.().catch(() => undefined); } catch { /* already released */ }
}

/** Never stop a later screen's speech when an earlier owner unmounts. */
export function stopDialogueSpeech(owner: object) {
  if (active?.owner === owner) stopActive();
}

/**
 * Scripted lesson read-aloud only. No Gateway, packs, remote audio or the
 * generic speak() fallback: the dedicated bridge must prove a local vi voice.
 */
async function playOfflineSpeech(owner: object,text:string,speed:number,method:'speakOffline'|'speakOfflineEnglish'): Promise<Result> {
  stopActive();
  const native = NativeModules.CuTitPlayback as OfflinePlayback | undefined;
  const speak=native?.[method];
  if(!native||typeof speak!=='function')return 'unavailable';
  const sample = text.normalize('NFC').trim();
  if (!sample) return 'unavailable';
  stopSample(); // stop shared playback; never call playSample() here.
  const rate = Math.max(0.3, Math.min(2.5, (Number.isFinite(speed) ? speed : 1) * 0.85));
  const turn: Turn = {
    owner, native,
    release: acquireAudio('lesson-audio', () => stopDialogueSpeech(owner)),
  };
  active = turn;
  try {
    await speak.call(native,sample,rate);
    return active === turn ? 'played' : 'interrupted';
  } catch (error: unknown) {
    const interrupted = error instanceof Error && error.message === 'interrupted';
    return active === turn && !interrupted ? 'unavailable' : 'interrupted';
  } finally {
    if (active === turn) {
      active = undefined;
      turn.release();
    }
  }
}

/** Existing reviewed Vietnamese dialogue route, unchanged locale/rate/fail-closed behavior. */
export function playDialogueSpeech(owner:object,text:string,speed:number):Promise<Result>{
  return playOfflineSpeech(owner,text,speed,'speakOffline');
}
/** English translation review cues must never be spoken by generic Vietnamese
 * TTS, sent to Gateway, or silently substituted with a different locale. */
export function playEnglishReviewSpeech(owner:object,text:string,speed:number):Promise<Result>{
  return playOfflineSpeech(owner,text,speed,'speakOfflineEnglish');
}
export function stopEnglishReviewSpeech(owner:object){stopDialogueSpeech(owner);}
