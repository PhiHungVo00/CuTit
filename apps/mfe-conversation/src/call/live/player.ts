type PlayingListener = (playing: boolean) => void;

export interface LivePlayer {
  enqueue(pcm: Float32Array): void;
  stop(): void;
  subscribe(listener: PlayingListener): () => void;
  prepare?(): void;
  dispose?(): void;
}

export class PcmPlayer implements LivePlayer {
  private context?: AudioContext;
  private nextStart = 0;
  private readonly sources = new Set<AudioBufferSourceNode>();
  private readonly listeners = new Set<PlayingListener>();

  constructor(private readonly createContext: () => AudioContext = () => new AudioContext()) {}

  subscribe(listener: PlayingListener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Call from the gesture that starts the call so playback is allowed by the browser. */
  prepare(): void {
    const context = this.context ??= this.createContext();
    if (context.state === 'suspended') void context.resume().catch(() => undefined);
  }

  enqueue(pcm: Float32Array): void {
    if (pcm.length === 0) return;
    const wasIdle = this.sources.size === 0;
    if (wasIdle) this.prepare();
    const context = this.context!;
    const buffer = context.createBuffer(1, pcm.length, 24000);
    buffer.getChannelData(0).set(pcm);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    const start = Math.max(context.currentTime, this.nextStart);
    source.onended = () => {
      if (!this.sources.delete(source)) return;
      source.disconnect();
      if (this.sources.size === 0) this.emit(false);
    };
    try {
      source.start(start);
    } catch (err) {
      source.onended = null;
      source.disconnect();
      throw err;
    }
    this.sources.add(source);
    this.nextStart = start + buffer.duration;
    if (wasIdle) this.emit(true);
  }

  stop(): void {
    const wasPlaying = this.sources.size > 0;
    for (const source of this.sources) {
      source.onended = null;
      source.stop();
      source.disconnect();
    }
    this.sources.clear();
    this.nextStart = 0;
    if (wasPlaying) this.emit(false);
  }

  dispose(): void {
    this.stop();
    const context = this.context;
    this.context = undefined;
    if (context && context.state !== 'closed') void context.close().catch(() => undefined);
  }

  private emit(playing: boolean): void {
    for (const listener of this.listeners) listener(playing);
  }
}
