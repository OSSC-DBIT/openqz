// From quiz-proctor-vision (https://github.com/OSSC-DBIT/quiz-proctor-vision, MIT, OSSC DBIT). Keep in step with it.
/**
 * Zoomed crops for the phone detector. Small, fast detectors miss objects that are small, cut off at
 * the frame edge or half hidden by a hand, which is exactly how a phone is held beside the face. The
 * detector is run on the whole frame and on two crops beside the face (each about 1.7 times bigger
 * to the detector), and the boxes are mapped back to the frame.
 */

export interface Crop {
  /** pixels of the frame */
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Left and right crops covering the face's sides, from a third of the way down to near the bottom. */
export function phoneCrops(W: number, H: number): Crop[] {
  const w = Math.round(W * 0.6),
    h = Math.round(H * 0.7),
    y = Math.round(H * 0.25);
  const hh = Math.min(h, H - y);
  return [
    { x: 0, y, w, h: hh },
    { x: W - w, y, w, h: hh },
  ];
}

export interface PlainBox {
  originX: number;
  originY: number;
  width: number;
  height: number;
}

/** A box found in a crop drawn at `scale` (crop pixels to canvas pixels), back in frame pixels. */
export function toFrame(b: PlainBox, crop: Crop, scale: number): PlainBox {
  return { originX: crop.x + b.originX / scale, originY: crop.y + b.originY / scale, width: b.width / scale, height: b.height / scale };
}

/** What counts as a phone: "cell phone" fully, "remote" (the usual confusion) at 70%. */
export const PHONE_CLASSES: Record<string, number> = { 'cell phone': 1, remote: 0.7 };

export function phoneScore(categories: ReadonlyArray<{ categoryName: string; score: number }>): number {
  return Math.max(0, ...categories.map((c) => (PHONE_CLASSES[c.categoryName] ?? 0) * c.score));
}

/** A phone found in a frame: its box in frame pixels and its phone score. */
export interface PhoneHit {
  box: PlainBox;
  score: number;
  /** share of skin-coloured pixels in the box (a hand, not a phone, when high) */
  skin?: number;
}

/* ------------------------------------------------------------------ false phones and tilted phones */

/**
 * Share of skin-coloured pixels inside a box (YCbCr rule, Cb 77..127 and Cr 133..173, which holds
 * across skin tones). A hand over the face, or a hand alone, is mostly skin; a phone, front or back,
 * is not (a phone in a hand still shows mostly phone). Sampled every `step` pixels.
 */
export function skinShare(data: ArrayLike<number>, width: number, height: number, b: PlainBox, step = 2): number {
  const x0 = Math.max(0, Math.floor(b.originX)),
    y0 = Math.max(0, Math.floor(b.originY));
  const x1 = Math.min(width, Math.ceil(b.originX + b.width)),
    y1 = Math.min(height, Math.ceil(b.originY + b.height));
  let skin = 0,
    n = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * width + x) * 4;
      const r = data[i],
        g = data[i + 1],
        bl = data[i + 2];
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * bl;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * bl;
      if (cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173 && r > 40) skin++;
      n++;
    }
  }
  return n ? skin / n : 0;
}

/** How much of box `a` lies inside box `b` (0..1 of a's area). */
export function shareInside(a: PlainBox, b: PlainBox): number {
  const w = Math.min(a.originX + a.width, b.originX + b.width) - Math.max(a.originX, b.originX);
  const h = Math.min(a.originY + a.height, b.originY + b.height) - Math.max(a.originY, b.originY);
  const area = a.width * a.height;
  return w > 0 && h > 0 && area > 0 ? (w * h) / area : 0;
}

/** Above this share of skin a "phone" is taken to be a hand (or a face). */
export const SKIN_MAX = 0.5;
/** A "phone" this much on the face counts only when the detector is sure of it. */
export const ON_FACE = 0.5;

/**
 * The score a sighting counts with. A hand on or near the face is the detector's usual mistake:
 * mostly skin, it does not count at all; on the face, only a strong sighting counts (a phone held
 * up in front of the face to photograph the screen is seen clearly, a hand is not).
 */
export function countedPhoneScore(hit: PhoneHit, face: PlainBox | null, strong: number): number {
  if ((hit.skin ?? 0) > SKIN_MAX) return 0;
  if (face && shareInside(hit.box, face) > ON_FACE && hit.score < strong) return 0;
  return hit.score;
}

/** Tilts for the extra phone checks, one per check in turn: a phone held at an angle looks upright to the detector in one of them. */
export const PHONE_TILTS_DEG = [35, -35];

/** A box found on a copy of the frame turned by `deg` about its centre, back in frame pixels (its centre turned back; size kept). */
export function fromTilted(b: PlainBox, deg: number, W: number, H: number): PlainBox {
  const a = (-deg * Math.PI) / 180;
  const cx = b.originX + b.width / 2 - W / 2,
    cy = b.originY + b.height / 2 - H / 2;
  const x = cx * Math.cos(a) - cy * Math.sin(a) + W / 2,
    y = cx * Math.sin(a) + cy * Math.cos(a) + H / 2;
  return { originX: x - b.width / 2, originY: y - b.height / 2, width: b.width, height: b.height };
}
