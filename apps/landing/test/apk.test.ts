import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { readApkRelease, readRnApkPair } from '../src/apk';

const dir = mkdtempSync(join(tmpdir(), 'landing-apk-'));
const full = { version: '1.0.0', url: '/BeCuTit-1.0.0.apk', bytes: 12345678, sha256: 'a'.repeat(64), minAndroid: '8.0' };
const write = (name: string, text: string) => {
  const p = join(dir, name);
  writeFileSync(p, text);
  return p;
};

describe('readApkRelease', () => {
  it('thiếu tệp => null kèm cảnh báo', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readApkRelease(join(dir, 'khong-co.json'))).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
  it('JSON hỏng => null', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readApkRelease(write('hong.json', '{ không phải json'))).toBeNull();
  });
  it('thiếu sha256 => null', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { sha256: _omit, ...thieu } = full;
    expect(readApkRelease(write('thieu.json', JSON.stringify(thieu)))).toBeNull();
  });
  it('sha256 sai định dạng hoặc cỡ tệp không dương => null', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(readApkRelease(write('sha.json', JSON.stringify({ ...full, sha256: 'xyz' })))).toBeNull();
    expect(readApkRelease(write('bytes.json', JSON.stringify({ ...full, bytes: 0 })))).toBeNull();
  });
  it('đủ trường => trả object', () => {
    expect(readApkRelease(write('du.json', JSON.stringify(full)))).toEqual(full);
  });
});

describe('RN cutover pair', () => {
  const pair = JSON.parse(readFileSync(new URL('./rn-apk-release.mau.json', import.meta.url), 'utf8'));
  const rn = write('rn.json', JSON.stringify(pair.rn));
  const legacy = write('legacy.json', JSON.stringify(pair.legacy));
  it('một RN primary và bản Android 6 đúng receipt', () => {
    const result=readRnApkPair(rn,legacy);
    expect(result.apk).toEqual({version:pair.rn.version,url:pair.rn.url,bytes:pair.rn.bytes,sha256:pair.rn.sha256,minAndroid:'7.0'});
    expect(result.legacyApk).toEqual(pair.legacy);
  });
  it('thiếu, hỏng, candidate, sai package, bất kỳ URL/kích thước sai đều dừng', () => {
    expect(()=>readRnApkPair(rn,join(dir,'not-here.json'))).toThrow();
    expect(()=>readRnApkPair(rn,write('broken-rn.json','{'))).toThrow();
    for (const over of [{kind:'rn-candidate'},{applicationId:'vn.edu.uit.becutit.rn'},{signerSha256:'bad'},{abis:['x86_64']},{url:pair.rn.url+'?bad=1'},{bytes:1.5},{build:2000001}]) {
      expect(()=>readRnApkPair(write('wrong-rn.json',JSON.stringify({...pair.rn,...over})),legacy)).toThrow();
    }
    expect(()=>readRnApkPair(rn,write('wrong-legacy.json',JSON.stringify({...pair.legacy,minAndroid:'7.0'})))).toThrow();
  });
});
