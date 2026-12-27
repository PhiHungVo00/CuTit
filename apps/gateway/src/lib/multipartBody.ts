import { Transform } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';

/** Chừa chỗ cho trường chữ, tiêu đề từng phần và đường biên. */
export const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const DRAIN_MAX_BYTES = 8 * 1024 * 1024;
const DRAIN_TIMEOUT_MS = 1000;

type PartOptions = NonNullable<Parameters<FastifyRequest['parts']>[0]> & { throwFileSizeLimit?: boolean };

export function multipartParts(
  req: FastifyRequest,
  reply: FastifyReply,
  maxBytes: number,
  options?: PartOptions,
  limitError = () => new req.server.multipartErrors.RequestFileTooLargeError()
) {
  const raw = req.raw;
  let draining = false;

  function drainBeforeClose() {
    const socket = raw.socket;
    if (!socket || draining || !socket.remoteAddress || raw.destroyed || raw.readableEnded || typeof socket.destroySoon !== 'function') return;
    draining = true;
    let extra = 0;
    let drained = false;
    let responseSent = false;
    const origDestroySoon = socket.destroySoon.bind(socket);
    const finishDrain = (force: boolean) => {
      if (drained) return;
      drained = true;
      clearTimeout(timer);
      raw.off('data', onData);
      raw.off('end', onEnd);
      raw.off('error', onClose);
      raw.off('close', onClose);
      socket.destroySoon = origDestroySoon;
      if (force) socket.destroy();
      else if (responseSent) origDestroySoon();
    };
    const timer = setTimeout(() => finishDrain(true), DRAIN_TIMEOUT_MS).unref();
    const onData = (chunk: Buffer) => {
      extra += chunk.length;
      if (extra > DRAIN_MAX_BYTES) finishDrain(true);
    };
    const onEnd = () => finishDrain(false);
    const onClose = () => finishDrain(false);
    raw.on('data', onData);
    raw.once('end', onEnd);
    raw.once('error', onClose);
    raw.once('close', onClose);
    // Giữ đầu đọc chảy có giới hạn sau khi phản hồi 413 được gửi, tránh TCP RST trên kết nối còn dữ liệu.
    socket.destroySoon = () => {
      responseSent = true;
      if (!drained) socket.end();
      else origDestroySoon();
    };
    raw.resume();
  }

  function tooLarge() {
    reply.header('connection', 'close');
    drainBeforeClose();
    return limitError();
  }
  if (Number(req.headers['content-length']) > maxBytes) throw tooLarge();

  return readParts();

  async function* readParts() {
    let bytes = 0;
    const body = Object.assign(new Transform({
      transform(chunk: Buffer, _encoding, done) {
        bytes += chunk.length;
        if (bytes > maxBytes) return done(tooLarge());
        done(null, chunk);
      }
    }), { headers: raw.headers });

    const onError = (error: Error) => body.destroy(error);
    const onClose = () => {
      if (!raw.readableEnded) body.destroy();
    };
    raw.once('error', onError);
    raw.once('close', onClose);

    // @fastify/multipart đọc từ raw. Chỉ phần đọc multipart nhận luồng có trần.
    const uploadRequest: FastifyRequest = Object.create(req, { raw: { value: body } });
    try {
      const parts = uploadRequest.parts(options);
      raw.pipe(body);
      if (raw.destroyed) onClose();
      yield* parts;
    } finally {
      raw.unpipe(body);
      raw.off('error', onError);
      raw.off('close', onClose);
      body.destroy();
      if (draining) raw.resume();
    }
  }
}
