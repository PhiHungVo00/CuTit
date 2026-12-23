/**
 * Tắt êm khi systemd (SIGTERM) hoặc Ctrl+C (SIGINT) yêu cầu dừng: trả lời xong request đang chạy, ghi nốt nhật ký,
 * đóng DB rồi mới thoát. Treo quá `timeoutMs` thì thoát mã 1 để việc cập nhật không phải chờ.
 */
interface SignalSource {
  on(event: 'SIGTERM' | 'SIGINT', listener: () => void): unknown;
}

export function closeOnSignal(
  app: { close(): Promise<unknown>; server?: { closeIdleConnections(): void } },
  opts: {
    log: { info(msg: string): void; error(obj: unknown, msg?: string): void };
    proc?: SignalSource;
    exit?: (code: number) => void;
    timeoutMs?: number;
  }
): void {
  const proc = opts.proc ?? process;
  const exit = opts.exit ?? ((code: number) => process.exit(code));
  let closing = false;

  const stop = (signal: string) => {
    if (closing) return;
    closing = true;
    opts.log.info(`${signal}: đang đóng Gateway`);
    const timer = setTimeout(() => {
      done();
      opts.log.error({ signal }, 'đóng Gateway quá hạn');
      exit(1);
    }, opts.timeoutMs ?? 20_000);
    // Kết nối keep-alive vừa trả lời xong vẫn mở thêm hơn một phút và chặn close(): dọn liên tục trong lúc đóng
    const idle = setInterval(() => app.server?.closeIdleConnections(), 100);
    const done = () => {
      clearTimeout(timer);
      clearInterval(idle);
    };
    app.close().then(
      () => {
        done();
        exit(0);
      },
      (err: unknown) => {
        done();
        opts.log.error({ err }, 'đóng Gateway lỗi');
        exit(1);
      }
    );
  };

  proc.on('SIGTERM', () => stop('SIGTERM'));
  proc.on('SIGINT', () => stop('SIGINT'));
}
