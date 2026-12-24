// From secure-exam (https://github.com/mithun50/secure-exam, test/unit.js), plus OpenQZ's own cases.
import { describe, expect, it } from 'vitest';
import { hex2b } from '../secure/eme';
import { letter, wrap } from '../secure/render';
import { encryptSample, initSegment, mediaSegment, subsamples, type Scheme } from '../secure/video';

const nal = (type: number, len: number) => {
  const b = new Uint8Array(4 + len);
  new DataView(b.buffer).setUint32(0, len);
  b[4] = type;
  for (let i = 5; i < b.length; i++) b[i] = (i * 7) & 255;
  return b;
};
const join = (parts: Uint8Array[]) => {
  const o = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let p = 0;
  for (const x of parts) {
    o.set(x, p);
    p += x.length;
  }
  return o;
};
const key = new Uint8Array(16).fill(7);
const covered = (subs: [number, number][]) => subs.reduce((s, [c, p]) => s + c + p, 0);

describe.each<Scheme>(['cenc', 'cbcs'])('Common Encryption (%s)', (scheme) => {
  const iv = new Uint8Array(scheme === 'cenc' ? 8 : 16).fill(3);

  it('folds clear-only NAL units into the next slice and covers the whole sample', async () => {
    const small = join([nal(9, 2), nal(6, 20), nal(5, 400), nal(5, 400), nal(1, 400)]);
    const a = await encryptSample(small, { key, scheme, iv, nalLen: 4 });
    expect(a.subs.length).toBe(3);
    expect(a.downgraded).toBe(false);
    expect(covered(a.subs)).toBe(small.length);
    // the slice headers stay readable, the bodies do not
    expect(a.data.subarray(0, 40)).toEqual(small.subarray(0, 40));
    expect(a.data).not.toEqual(small);
  });

  it('leaves extra slices clear when an encoder makes too many', async () => {
    const many = join(Array.from({ length: 60 }, () => nal(5, 200)));
    const b = await encryptSample(many, { key, scheme, iv, nalLen: 4 });
    expect(() => mediaSegment({ data: b.data, subs: b.subs, scheme, iv })).not.toThrow();
    expect(b.downgraded).toBe(true);
    expect(b.subs.length).toBeLessThanOrEqual(scheme === 'cenc' ? 40 : 42);
    expect(covered(b.subs)).toBe(many.length);
  });

  it.each([
    [100, 1500],
    [135, 1200],
    [122, 1400],
  ])('%i slices of %i bytes (a clear tail over 64 KB) encrypt', async (count, size) => {
    const big = join(Array.from({ length: count }, () => nal(5, size)));
    const c = await encryptSample(big, { key, scheme, iv, nalLen: 4 });
    expect(() => mediaSegment({ data: c.data, subs: c.subs, scheme, iv })).not.toThrow();
    expect(covered(c.subs)).toBe(big.length);
  });

  it('decrypts back with the same key (AES-CTR)', async () => {
    if (scheme !== 'cenc') return;
    const sample = join([nal(5, 400)]);
    const e = await encryptSample(sample, { key, scheme, iv, nalLen: 4 });
    const again = await encryptSample(e.data, { key, scheme, iv, nalLen: 4 }); // CTR is its own inverse
    expect(again.data).toEqual(sample);
  });
});

describe('packaging', () => {
  it('names the key id and the scheme in the init segment', () => {
    const kid = hex2b('00112233445566778899aabbccddeeff');
    const init = initSegment({ width: 960, height: 480, avcC: new Uint8Array([1, 0x64, 0, 0x28, 0xff]), kid, scheme: 'cenc', iv: new Uint8Array(8) });
    const text = new TextDecoder('latin1').decode(init);
    for (const box of ['ftyp', 'moov', 'encv', 'sinf', 'schm', 'cenc', 'tenc', 'avcC']) expect(text).toContain(box);
    const at = text.indexOf('tenc');
    expect(init.subarray(at + 12, at + 28)).toEqual(kid);
  });

  it('counts subsamples per sample within one saiz entry', () => {
    const { subs } = subsamples(join([nal(5, 70_000)]), 4, 'cenc');
    expect(covered(subs)).toBe(70_004);
  });
});

describe('drawing', () => {
  // one unit per character is enough to test the wrapping
  const ctx = { measureText: (t: string) => ({ width: Array.from(t).length }) as TextMetrics };
  it('wraps at spaces, keeps line breaks and splits long words', () => {
    expect(wrap(ctx, 'one two three', 7)).toEqual(['one two', 'three']);
    expect(wrap(ctx, 'a\nb', 10)).toEqual(['a', 'b']);
    expect(wrap(ctx, 'abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
    expect(wrap(ctx, 'ಕನ್ನಡ ಪ್ರಶ್ನೆ', 8)).toEqual(['ಕನ್ನಡ', 'ಪ್ರಶ್ನೆ']);
    // a long Kannada word is split between characters, never inside one
    for (const l of wrap(ctx, 'ಪ್ರಶ್ನೆಪ್ರಶ್ನೆಪ್ರಶ್ನೆ', 4)) expect(l.normalize()).not.toMatch(/^[\u0CBE-\u0CCD]/);
  });
  it('labels options A, B, C', () => {
    expect([0, 1, 2, 25].map(letter)).toEqual(['A', 'B', 'C', 'Z']);
  });
});
