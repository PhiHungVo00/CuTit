// Đồng bộ từ apps/mfe-social/src/call/transport khi cập nhật giao thức gọi.
import type { PcLike } from './CallTransport';

/**
 * "Perfect negotiation" (W3C WebRTC, mẫu trên MDN) cho MỘT cặp. Bên `polite` nhường khi hai bên cùng gửi offer
 * (chấp nhận rollback); bên impolite bỏ qua offer đụng độ. Quy ước ở MeshTransport: userId nhỏ hơn = impolite.
 * Dữ liệu báo hiệu: `{description}` hoặc `{candidate}` (trickle ICE, từng cái một, nhỏ hơn nhiều so với trần 8 KB).
 */
export interface PerfectOptions {
  polite: boolean;
  send: (data: Record<string, unknown>) => void;
  /** Gọi ngay sau khi áp offer của bên kia, TRƯỚC khi tạo answer (bên polite gắn track của mình vào transceiver vừa nhận) */
  onRemoteOffer?: () => void;
}

export class PerfectPeer {
  private makingOffer = false;
  private ignoreOffer = false;
  private closed = false;

  constructor(
    private readonly pc: PcLike,
    private readonly opts: PerfectOptions
  ) {
    pc.onnegotiationneeded = () => void this.negotiate();
    pc.onicecandidate = (e) => {
      if (e.candidate && !this.closed) opts.send({ candidate: e.candidate });
    };
  }

  close() {
    this.closed = true;
  }

  private async negotiate() {
    // Trình duyệt chỉ báo negotiationneeded khi stable; đang xử lý offer của bên kia thì lượt trả lời đã gồm track của mình
    if (this.closed || this.pc.signalingState !== 'stable') return;
    try {
      this.makingOffer = true;
      await this.pc.setLocalDescription();
      if (!this.closed && this.pc.localDescription) this.opts.send({ description: this.pc.localDescription });
    } catch {
      /* một lần thương lượng lỗi không làm sập cặp: sự kiện negotiationneeded sau sẽ thử lại */
    } finally {
      this.makingOffer = false;
    }
  }

  async handleSignal(data: Record<string, unknown>): Promise<void> {
    if (this.closed) return;
    const description = data.description as { type: string; sdp?: string } | undefined;
    const candidate = data.candidate;
    try {
      if (description && (description.type === 'offer' || description.type === 'answer')) {
        const collision = description.type === 'offer' && (this.makingOffer || this.pc.signalingState !== 'stable');
        this.ignoreOffer = !this.opts.polite && collision;
        if (this.ignoreOffer) return;
        await this.pc.setRemoteDescription(description);
        if (description.type === 'offer') {
          this.opts.onRemoteOffer?.();
          await this.pc.setLocalDescription();
          if (!this.closed && this.pc.localDescription) this.opts.send({ description: this.pc.localDescription });
        }
      } else if (candidate) {
        try {
          await this.pc.addIceCandidate(candidate);
        } catch (e) {
          if (!this.ignoreOffer) throw e;
        }
      }
    } catch {
      /* dữ liệu báo hiệu hỏng/ngoài thứ tự chỉ ảnh hưởng cặp này */
    }
  }
}
