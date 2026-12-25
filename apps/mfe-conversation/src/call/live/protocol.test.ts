// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { audioMessage, decodePcm, parseLiveMessage, setupMessage, textMessage, videoMessage, websocketUrl } from './protocol';

describe('Live protocol', () => {
  it('uses the constrained endpoint and the ephemeral access token', () => {
    const url = new URL(websocketUrl('wss://example.test/live?x=1', 'auth_tokens/a+b'));
    expect(url.origin).toBe('wss://example.test');
    expect(url.searchParams.get('x')).toBe('1');
    expect(url.searchParams.get('access_token')).toBe('auth_tokens/a+b');
  });

  it('sends setup, resume, PCM16 LE, JPEG and text in the expected envelopes', () => {
    expect(JSON.parse(setupMessage('gemini-live'))).toEqual({ setup: { model: 'models/gemini-live' } });
    expect(JSON.parse(setupMessage('models/gemini-live', 'handle'))).toEqual({
      setup: { model: 'models/gemini-live', sessionResumption: { handle: 'handle' } }
    });
    expect(JSON.parse(audioMessage(Float32Array.of(-1, 0, 1)))).toEqual({
      realtimeInput: { audio: { data: 'AIAAAP9/', mimeType: 'audio/pcm;rate=16000' } }
    });
    expect(decodePcm('AIAAAP9/')).toEqual(Float32Array.of(-1, 0, 32767 / 32768));
    expect(decodePcm('invalid!')).toBeNull();
    expect(decodePcm('AQ==')).toBeNull();
    expect(JSON.parse(videoMessage('jpeg'))).toEqual({
      realtimeInput: { video: { data: 'jpeg', mimeType: 'image/jpeg' } }
    });
    expect(JSON.parse(textMessage('xin chào'))).toEqual({ realtimeInput: { text: 'xin chào' } });
  });

  it('reads combined events from strings and JSON blobs and skips unknown fields', async () => {
    const json = JSON.stringify({
      setupComplete: {},
      serverContent: {
        modelTurn: { parts: [null, { text: 'ignore' }, { inlineData: { data: 'AAA=', mimeType: 'audio/pcm;rate=24000' } }] },
        inputTranscription: { text: 'ah' }, outputTranscription: { text: 'yes' },
        interrupted: true, turnComplete: true
      },
      sessionResumptionUpdate: { newHandle: 'h' }, goAway: {}
    });
    const expected = {
      setupComplete: true, audio: ['AAA='], input: 'ah', output: 'yes',
      interrupted: true, turnComplete: true, resumption: 'h', goAway: true
    };
    expect(await parseLiveMessage(json)).toEqual(expected);
    expect(await parseLiveMessage(new Blob([json]))).toEqual(expected);
    expect(await parseLiveMessage('{"sessionResumptionUpdate":{"newHandle":"h","resumable":false}}')).toBeNull();
    for (const unknown of ['{', '[]', '{}', 'null', '{"other":true}', '{"setupComplete":false}', 5]) {
      expect(await parseLiveMessage(unknown)).toBeNull();
    }
  });
});
