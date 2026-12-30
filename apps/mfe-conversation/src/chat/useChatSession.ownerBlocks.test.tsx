import './chatOwner.fixture';
import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';

const gate = vi.hoisted(() => {
  let release!: () => void;
  let entered!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const loaded = new Promise<void>(resolve => { entered = resolve; });
  return { sendTurn: vi.fn(), release, entered, pending, loaded };
});
vi.mock('./chatClient', async original => ({ ...(await original<typeof import('./chatClient')>()), sendTurn: gate.sendTurn }));
// Simulate real chunk loading latency; all validation still uses the actual
// sanitizer once the chunk becomes available.
vi.mock('./chatBlocks', async original => {
  gate.entered();
  await gate.pending;
  return original<typeof import('./chatBlocks')>();
});
import { useChatSession } from './useChatSession';

describe('owner-bound block loading', () => {
  it('cancel after done but before lazy validation cannot publish, archive or award', async () => {
    const onTurnDone = vi.fn();
    const store = { appendTurn: vi.fn(), archiveFailedText: vi.fn(), setSummary: vi.fn() };
    const before = learnerStore.getState().attempts.length;
    gate.sendTurn.mockImplementation(async (_request, onEvent) => {
      onEvent({ type: 'blocks', blocks: [{ id: 'quiz1', type: 'quick_replies', title: 'QA', payload: { replies: ['Đúng', 'Thử'] } }] });
      return { reply: 'Private delayed reply', completedTasks: [], newWords: [], mock: false };
    });
    const { result } = renderHook(() => useChatSession({ store, interactive: true, onTurnDone }));
    let pending!: Promise<void>;
    await act(async () => {
      pending = result.current.send('QA typed text');
      await gate.loaded;
    });
    await act(async () => {
      result.current.cancel();
      gate.release();
      await pending;
    });
    expect(result.current.messages.map(m => m.text)).toEqual(['QA typed text']);
    expect(result.current.messages[0].status).toBe('failed');
    expect(result.current.messages.some(m => m.blocks)).toBe(false);
    expect(store.appendTurn).not.toHaveBeenCalled();
    expect(onTurnDone).not.toHaveBeenCalled();
    expect(learnerStore.getState().attempts).toHaveLength(before);
  });
});
