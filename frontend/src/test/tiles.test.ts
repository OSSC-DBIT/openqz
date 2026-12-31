import { describe, expect, it } from 'vitest';
import { PHONE_TILTS_DEG, countedPhoneScore, fromTilted, phoneCrops, phoneScore, shareInside, skinShare, toFrame } from '../proctor/tiles';

describe('phone crops', () => {
  it('covers both sides of the face, inside the frame', () => {
    const crops = phoneCrops(480, 360);
    expect(crops).toHaveLength(2);
    for (const c of crops) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.w).toBeLessThanOrEqual(480);
      expect(c.y + c.h).toBeLessThanOrEqual(360);
    }
    expect(crops[0].x).toBe(0);
    expect(crops[1].x + crops[1].w).toBe(480); // the right edge, where the phone in the test photo was
  });

  it('maps a box found in a zoomed crop back to the frame', () => {
    const crop = { x: 192, y: 90, w: 288, h: 252 };
    expect(toFrame({ originX: 200, originY: 100, width: 80, height: 120 }, crop, 2)).toEqual({ originX: 292, originY: 140, width: 40, height: 60 });
  });

  it('scores cell phones fully and remotes at 70%', () => {
    expect(phoneScore([{ categoryName: 'cell phone', score: 0.4 }])).toBe(0.4);
    expect(phoneScore([{ categoryName: 'remote', score: 0.5 }])).toBeCloseTo(0.35);
    expect(phoneScore([{ categoryName: 'cup', score: 0.9 }])).toBe(0);
    expect(phoneScore([])).toBe(0);
  });
});

/** A w x h RGBA picture filled with one colour, with `fill(x, y)` overriding pixels. */
function picture(w: number, h: number, rgb: [number, number, number], fill?: (x: number, y: number) => [number, number, number] | null) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const c = fill?.(x, y) ?? rgb;
      d.set([...c, 255], (y * w + x) * 4);
    }
  return d;
}

describe('a hand is not a phone', () => {
  const SKIN: Array<[number, number, number]> = [
    [224, 172, 140], // light
    [198, 134, 66], // medium
    [141, 85, 36], // dark
  ];
  it('finds skin across skin tones, and not on a phone', () => {
    for (const c of SKIN) expect(skinShare(picture(40, 40, c), 40, 40, { originX: 0, originY: 0, width: 40, height: 40 })).toBeGreaterThan(0.9);
    expect(skinShare(picture(40, 40, [20, 20, 25]), 40, 40, { originX: 0, originY: 0, width: 40, height: 40 })).toBe(0); // black phone back
    expect(skinShare(picture(40, 40, [230, 235, 245]), 40, 40, { originX: 0, originY: 0, width: 40, height: 40 })).toBe(0); // lit screen
    // a dark phone held in a hand: the fingers are a small part of the box
    const held = picture(40, 40, [20, 20, 25], (x) => (x < 8 ? SKIN[1] : null));
    expect(skinShare(held, 40, 40, { originX: 0, originY: 0, width: 40, height: 40 })).toBeLessThan(0.5);
  });

  it('measures how much of one box is inside another', () => {
    const face = { originX: 100, originY: 50, width: 100, height: 120 };
    expect(shareInside({ originX: 120, originY: 60, width: 40, height: 40 }, face)).toBe(1);
    expect(shareInside({ originX: 180, originY: 60, width: 40, height: 40 }, face)).toBe(0.5);
    expect(shareInside({ originX: 300, originY: 60, width: 40, height: 40 }, face)).toBe(0);
  });

  it('counts a mostly-skin sighting not at all, and one on the face only when strong', () => {
    const face = { originX: 100, originY: 50, width: 100, height: 120 };
    const onFace = { originX: 120, originY: 60, width: 50, height: 60 };
    const beside = { originX: 230, originY: 80, width: 40, height: 70 };
    expect(countedPhoneScore({ box: beside, score: 0.6, skin: 0.8 }, face, 0.45)).toBe(0); // a hand
    expect(countedPhoneScore({ box: onFace, score: 0.3, skin: 0.2 }, face, 0.45)).toBe(0); // weak, on the face
    expect(countedPhoneScore({ box: onFace, score: 0.7, skin: 0.1 }, face, 0.45)).toBe(0.7); // held up to the screen
    expect(countedPhoneScore({ box: beside, score: 0.3, skin: 0.2 }, face, 0.45)).toBe(0.3); // beside the face
    expect(countedPhoneScore({ box: onFace, score: 0.3, skin: 0.2 }, null, 0.45)).toBe(0.3); // no face known
  });
});

describe('tilted phones', () => {
  it('checks both ways', () => {
    expect(PHONE_TILTS_DEG).toEqual([35, -35]);
  });
  it('maps a box from a tilted copy back to the frame', () => {
    // the centre stays where it is
    expect(fromTilted({ originX: 220, originY: 160, width: 40, height: 40 }, 35, 480, 360)).toEqual({ originX: 220, originY: 160, width: 40, height: 40 });
    // a quarter turn: a box right of the centre in the turned copy was below the centre in the frame
    const b = fromTilted({ originX: 320, originY: 160, width: 40, height: 40 }, 90, 480, 360);
    expect(b.originX).toBeCloseTo(220);
    expect(b.originY).toBeCloseTo(60);
  });
});
