import { mediaDevices, registerGlobals, RTCPeerConnection, type MediaStream } from 'react-native-webrtc';
import { acquireAudio } from '@vietlearning/shared/audio/focus';
import type { PcLike } from '../../../mfe-social/src/call/transport/CallTransport';

export type CallStats = { bytesSent: number; bytesReceived: number };

let registered = false;
const releases = new WeakMap<MediaStream, () => void>();

export async function openMicrophone(video = false): Promise<MediaStream> {
  if (!registered) {
    registerGlobals();
    registered = true;
  }
  // Báo điều phối âm thanh dùng chung: cuộc gọi đang giữ loa/micro cho tới khi stopMicrophone.
  const release = acquireAudio('call');
  try {
    const stream = await mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user' } : false });
    releases.set(stream, release);
    return stream;
  } catch (error) {
    release();
    throw error;
  }
}

export function stopMicrophone(stream: MediaStream | null): void {
  for (const track of stream?.getTracks() ?? []) track.stop();
  stream?.release();
  if (stream) releases.get(stream)?.();
}

export function createNativePeer(config: ConstructorParameters<typeof RTCPeerConnection>[0]): PcLike {
  const pc = new RTCPeerConnection(config);
  const applyDescription = pc.setRemoteDescription.bind(pc);
  const addCandidate = pc.addIceCandidate.bind(pc);
  const pending: Parameters<typeof addCandidate>[0][] = [];
  let applying = false;

  // The native bridge rejects ICE that arrives while the remote SDP is being applied.
  pc.addIceCandidate = async (candidate) => {
    if (!pc.remoteDescription || applying) {
      if (pending.length < 64) pending.push(candidate);
      return;
    }
    await addCandidate(candidate);
  };
  pc.setRemoteDescription = async (description) => {
    applying = true;
    try {
      await applyDescription(description);
      while (pending.length) {
        await addCandidate(pending.shift()).catch(() => undefined);
      }
    } finally {
      applying = false;
    }
  };
  // Native streams, senders and events match the runtime subset consumed by MeshTransport.
  return pc as unknown as PcLike;
}

export async function readAudioStats(pc: PcLike): Promise<CallStats> {
  const report = await pc.getStats();
  const stats = { bytesSent: 0, bytesReceived: 0 };
  for (const row of report.values()) {
    if ((row.kind ?? row.mediaType) !== 'audio') continue;
    if (row.type === 'outbound-rtp' && typeof row.bytesSent === 'number') stats.bytesSent += row.bytesSent;
    if (row.type === 'inbound-rtp' && typeof row.bytesReceived === 'number') stats.bytesReceived += row.bytesReceived;
  }
  return stats;
}
