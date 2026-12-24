/**
 * Sao lưu DB (pg_dump) và kho tệp sang Azure Blob — docs/van-hanh/BACKUP.md §2.
 *   node dist/scripts/backup-azure.js        (systemd timer hằng ngày, đọc /etc/becutit/gateway.env)
 * Biến môi trường:
 *   BACKUP_DATABASE_URL | DATABASE_URL_UNPOOLED | DATABASE_URL, BLOB_DIR
 *   BACKUP_AZURE_CONTAINER_URL   https://<kho>.blob.core.windows.net/backup
 *   BACKUP_PING_URL              gọi khi xong (Sentry Cron); vắng tín hiệu quá hạn thì Sentry gửi email
 * Không có khóa Azure trên máy: máy ảo tự xin thẻ tạm bằng managed identity. Bản cũ do lifecycle của kho xóa.
 */
import { createHash } from 'node:crypto';
import { createReadStream, openAsBlob, realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { backupFileName, directDatabaseUrl, pgConnectionEnv, pgDumpArgs, run } from '../services/backup/backup.js';

export interface AzureBackupOptions {
  databaseUrl: string;
  blobDir?: string;
  containerUrl: string;
  pingUrl?: string;
  imdsUrl?: string;
  workDir?: string;
  pgDump?: string;
  now?: Date;
  log?: (msg: string) => void;
}

async function digests(file: string): Promise<{ md5: string; sha256: string }> {
  const md5 = createHash('md5');
  const sha256 = createHash('sha256');
  for await (const chunk of createReadStream(file)) {
    md5.update(chunk as Buffer);
    sha256.update(chunk as Buffer);
  }
  return { md5: md5.digest('base64'), sha256: sha256.digest('hex') };
}

async function managedIdentityToken(imdsUrl: string): Promise<string> {
  const res = await fetch(`${imdsUrl}/metadata/identity/oauth2/token?api-version=2018-02-01&resource=${encodeURIComponent('https://storage.azure.com/')}`, {
    headers: { metadata: 'true' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!res.ok) throw new Error(`Không xin được thẻ Azure của máy ảo: HTTP ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function upload(file: string, url: string, token: string): Promise<number> {
  const { md5, sha256 } = await digests(file);
  const body = await openAsBlob(file);
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${token}`,
      'x-ms-version': '2023-11-03',
      'x-ms-blob-type': 'BlockBlob',
      'x-ms-meta-sha256': sha256,
      'content-md5': md5, // Azure tự đối chiếu, tệp hỏng dọc đường bị từ chối
      'content-type': 'application/octet-stream',
      'if-none-match': '*'
    },
    body,
    signal: AbortSignal.timeout(30 * 60_000)
  });
  await res.body?.cancel();
  if (!res.ok) throw new Error(`Azure từ chối tệp sao lưu: HTTP ${res.status}`);
  return body.size;
}

export async function backupToAzure(o: AzureBackupOptions): Promise<void> {
  const log = o.log ?? console.log;
  const work = await mkdtemp(join(o.workDir ?? tmpdir(), 'saoluu-'));
  try {
    const dumpName = backupFileName(o.now);
    const files = [dumpName];
    await run(o.pgDump ?? 'pg_dump', pgDumpArgs(join(work, dumpName)), { ...pgConnectionEnv(directDatabaseUrl(o.databaseUrl)) });
    if (o.blobDir) {
      const tarName = dumpName.replace(/\.dump$/, '.tep.tar.gz');
      // tar thoát mã 1 khi có tệp được thêm trong lúc đọc: bản lưu vẫn dùng được, tệp mới sẽ vào lần sau
      await run('tar', ['-czf', join(work, tarName), '--exclude=./.tmp', '-C', o.blobDir, '.'], {}, [0, 1]);
      files.push(tarName);
    }
    const token = await managedIdentityToken(o.imdsUrl ?? 'http://169.254.169.254');
    for (const name of files) {
      const size = await upload(join(work, name), `${o.containerUrl.replace(/\/+$/, '')}/ngay/${name}`, token);
      log(`Đã sao lưu ${name}: ${(size / 1024).toFixed(0)} KiB`);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
  if (o.pingUrl) {
    const res = await fetch(o.pingUrl, { signal: AbortSignal.timeout(15_000) });
    await res.body?.cancel();
    if (!res.ok) log(`Báo đã sao lưu không thành công: HTTP ${res.status}`);
  }
}

// realpath: trên máy chủ, /opt/becutit/current là liên kết tới bản đang chạy
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  const env = process.env;
  const databaseUrl = env.BACKUP_DATABASE_URL || env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (!databaseUrl || !env.BACKUP_AZURE_CONTAINER_URL) {
    console.error('Thiếu DATABASE_URL hoặc BACKUP_AZURE_CONTAINER_URL');
    process.exit(2);
  }
  backupToAzure({
    databaseUrl,
    blobDir: env.BLOB_DIR || undefined,
    containerUrl: env.BACKUP_AZURE_CONTAINER_URL,
    pingUrl: env.BACKUP_PING_URL || undefined,
    pgDump: env.PG_DUMP || undefined
  }).catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
