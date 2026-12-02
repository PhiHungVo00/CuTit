import { describe, expect, it } from 'vitest';
import { PerfectPeer } from './perfectNegotiation';
import { FakePc, flush } from './fakePc';

function pair() {
  const a = new FakePc();
  const b = new FakePc();
  // A có id nhỏ hơn => impolite; B nhường (polite)
  const pa: PerfectPeer = new PerfectPeer(a, { polite: false, send: (d) => queueMicrotask(() => void pb.handleSignal(d)) });
  const pb: PerfectPeer = new PerfectPeer(b, { polite: true, send: (d) => queueMicrotask(() => void pa.handleSignal(d)) });
  return { a, b, pa, pb };
}

describe('perfect negotiation', () => {
  it('một bên gửi offer: bên kia trả answer, cả hai về stable', async () => {
    const { a, b } = pair();
    a.onnegotiationneeded?.();
    await flush();
    expect(a.signalingState).toBe('stable');
    expect(b.signalingState).toBe('stable');
    expect(b.remoteDescription?.type).toBe('offer');
    expect(a.remoteDescription?.type).toBe('answer');
  });

  it('hai bên cùng gửi offer (đụng độ): hội tụ, không treo', async () => {
    const { a, b } = pair();
    a.onnegotiationneeded?.();
    b.onnegotiationneeded?.();
    await flush();
    expect(a.signalingState).toBe('stable');
    expect(b.signalingState).toBe('stable');
    // đúng một offer được chấp nhận: bên này nhận offer, bên kia nhận answer
    const types = [a.remoteDescription?.type, b.remoteDescription?.type].sort();
    expect(types).toEqual(['answer', 'offer']);
  });

  it('lặp 20 lần đụng độ vẫn hội tụ', async () => {
    for (let i = 0; i < 20; i++) {
      const { a, b } = pair();
      a.onnegotiationneeded?.();
      b.onnegotiationneeded?.();
      await flush();
      expect([a.signalingState, b.signalingState]).toEqual(['stable', 'stable']);
    }
  });

  it('ICE cục bộ được gửi đi (từng cái một, bỏ cái rỗng)', async () => {
    const sent: unknown[] = [];
    const pc = new FakePc();
    new PerfectPeer(pc, { polite: true, send: (d) => sent.push(d) });
    pc.onicecandidate?.({ candidate: { candidate: 'c1' } });
    pc.onicecandidate?.({ candidate: null });
    expect(sent).toEqual([{ candidate: { candidate: 'c1' } }]);
  });
});
