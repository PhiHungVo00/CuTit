import { describe, expect, it } from 'vitest';
import { NO_SENTENCE_SPEECH_MS, SENTENCE_QUIET_MS, SentenceEndpoint, type EndpointEvent } from './sentenceEndpoint';
import { MAX_SENTENCE_MS } from './useSentenceRecorder';

/** Actual synthetic PCM blocks, not speech recognition fixtures. RMS is measured from each block. */
function feed(rate: number, totalMs: number, ampAt: (ms: number) => number) {
  const detector = new SentenceEndpoint(MAX_SENTENCE_MS);
  let count = 0;
  let event: EndpointEvent = 'none';
  while (count * 1000 / rate < totalMs && event === 'none') {
    let sq = 0;
    for (let n = 0; n < 128; n++) {
      const sample = ampAt((count + n) * 1000 / rate) * Math.sin(2 * Math.PI * 210 * (count + n) / rate);
      sq += sample * sample;
    }
    count += 128;
    event = detector.push(Math.sqrt(sq / 128), count * 1000 / rate);
  }
  return { event, at: count * 1000 / rate, voiced: detector.heardActivity };
}

describe('sentence energy endpoint on real synthetic sample blocks', () => {
  it.each([16000, 48000])('short speech-like envelope, quiet afterward, %i Hz', rate => {
    const r = feed(rate, 5000, ms => ms < 300 ? .002 : ms < 1400 ? (ms % 210 < 170 ? .12 : .002) : .002);
    expect(r.event).toBe('end');
    expect(r.voiced).toBe(true);
    expect(r.at).toBeGreaterThan(1400 + SENTENCE_QUIET_MS - 100);
    expect(r.at).toBeLessThan(1400 + SENTENCE_QUIET_MS + 100);
  });
  it.each([16000, 48000])('short pause between syllables does not truncate the sentence at %i Hz', rate => {
    const r = feed(rate, 6500, ms => ms < 200 ? .002 : ms < 950 ? .12 : ms < 1700 ? .002 : ms < 2800 ? .055 : .002);
    expect(r.event).toBe('end');
    expect(r.at).toBeGreaterThan(2800 + SENTENCE_QUIET_MS - 100);
  });
  it.each([16000, 48000])('gentle immediate utterance without initial quiet, %i Hz', rate => {
    const r = feed(rate, 4500, ms => ms < 500 ? .045 : .001);
    expect(r.event).toBe('end');
    expect(r.at).toBeGreaterThan(500 + SENTENCE_QUIET_MS - 100);
    expect(r.at).toBeLessThan(500 + SENTENCE_QUIET_MS + 150);
  });
  it.each([0, .004, .04])('steady low/moderate background %f is not speech and cancels', amplitude => {
    const r = feed(48000, 6000, () => amplitude);
    expect(r.event).toBe('no-speech');
    expect(r.voiced).toBe(false);
    expect(r.at).toBeGreaterThanOrEqual(NO_SENTENCE_SPEECH_MS);
    expect(r.at).toBeLessThan(NO_SENTENCE_SPEECH_MS + 30);
  });
  it('brief isolated keyboard-like impulses do not establish sustained activity', () => {
    const r = feed(48000, 6000, ms => ms % 170 < 12 ? .4 : .001);
    expect(r.event).toBe('no-speech');
    expect(r.voiced).toBe(false);
  });
  it('continuing high energy is always bounded by eight seconds, never a correct verdict', () => {
    const r = feed(48000, 12000, ms => ms < 300 ? .001 : .18);
    expect(r.event).toBe('max');
    expect(r.at).toBeGreaterThanOrEqual(MAX_SENTENCE_MS);
    expect(r.at).toBeLessThan(MAX_SENTENCE_MS + 30);
  });
  it('unobserved gap after real activity does not fabricate trailing quiet', () => {
    const d = new SentenceEndpoint(MAX_SENTENCE_MS);
    for (let t = 20; t <= 300; t += 20) d.push(.001, t);
    for (let t = 320; t <= 900; t += 20) d.push(.15, t);
    expect(d.heardActivity).toBe(true);
    expect(d.push(.001, 2600)).toBe('none');
    let e: EndpointEvent = 'none';
    for (let t = 2620; t <= 3800 && e === 'none'; t += 20) e = d.push(.001, t);
    expect(e).toBe('end');
  });
  it('a jump/missing block is not evidence of continuous voiced samples', () => {
    const d = new SentenceEndpoint(MAX_SENTENCE_MS);
    expect(d.push(.4, 3000)).toBe('none');
    expect(d.heardActivity).toBe(false);
    expect(d.push(.001, 4000)).toBe('no-speech');
  });
});
