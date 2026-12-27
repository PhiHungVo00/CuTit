// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { cspFor } from '../vite.config';

const directives = (csp: string) =>
  Object.fromEntries(csp.split('; ').map((d) => {
    const [name, ...values] = d.split(' ');
    return [name, values];
  }));

describe('cspFor (admin)', () => {
  it("cho phép media-src và img-src phát từ 'self', blob: và đúng gốc gateway", () => {
    const gateway = 'https://api.example.com';
    const d = directives(cspFor(gateway));
    expect(d['media-src']).toEqual(["'self'", 'blob:', gateway]);
    expect(d['img-src']).toEqual(["'self'", 'blob:', gateway]);
    expect(d['connect-src']).toEqual([gateway]);
    expect(d['script-src']).toEqual(["'self'"]);
    expect(d['default-src']).toEqual(["'none'"]);
  });
});
