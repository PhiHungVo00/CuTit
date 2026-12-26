import { Transform } from 'node:stream';
import type { FastifyReply, FastifyRequest } from 'fastify';

/** Chừa chỗ cho trường chữ, tiêu đề từng phần và đường biên. */
export const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

type PartOptions = NonNullable<Parameters<FastifyRequest['parts']>[0]> & { throwFileSizeLimit?: boolean };

export function multipartParts(
  req: FastifyRequest,
  reply: FastifyReply,
  maxBytes: number,
  options?: PartOptions,
  limitError = () => new req.server.multipartErrors.RequestFileTooLargeError()
) {
  const raw = req.raw;
  function tooLarge() {
    // Gửi phản hồi trước khi đóng kết nối HTTP còn thân yêu cầu chưa đọc.
    reply.header('connection', 'close');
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
    }
  }
}
