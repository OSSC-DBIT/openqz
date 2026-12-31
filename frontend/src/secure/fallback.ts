// From secure-exam (https://github.com/mithun50/secure-exam, public/fallback.js). Keep in step with it.
//
// Question display for devices WITHOUT hardware DRM (Windows and Mac computers, iPhones, budget
// Android phones, in-app browsers, Firefox). A screenshot cannot be blocked there, so make it less
// useful: the text's pixels are split at random between frames, each with matching noise, and the
// frames alternate every screen refresh. The eye blends them into readable text; a screenshot or
// Circle to Search captures one frame with only part of the text, mixed with noise. A person can
// still read a captured frame: a deterrent, not a lock.
const BLOCK = 2; // split in 2x2 pixel blocks so each frame stays crisp

/** Splits a drawn question (white background, dark ink) into `n` frames. */
export function splitFrames(src: HTMLCanvasElement, n = 2, random: () => number = Math.random): ImageData[] {
  const W = src.width;
  const H = src.height;
  const ctx = src.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas.');
  const px = ctx.getImageData(0, 0, W, H).data;
  const outs = Array.from({ length: n }, () => new ImageData(W, H));
  let ink = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] + px[i + 1] + px[i + 2] < 600) ink++;
  const noise = Math.min(0.2, ink / (W * H) / n); // as many noise dots as text dots per frame
  const seed = crypto.getRandomValues(new Uint32Array(1))[0];
  const owner = (bx: number, by: number) => {
    let h = (bx * 374761393 + by * 668265263 + seed) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) % n;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const isInk = px[p] + px[p + 1] + px[p + 2] < 600;
      const own = owner((x / BLOCK) | 0, (y / BLOCK) | 0);
      for (let f = 0; f < n; f++) {
        const d = outs[f].data;
        let r = 255;
        let g = 255;
        let b = 255;
        if (isInk && f === own) {
          r = px[p];
          g = px[p + 1];
          b = px[p + 2];
        } else if (!isInk && random() < noise) r = g = b = 70;
        d[p] = r;
        d[p + 1] = g;
        d[p + 2] = b;
        d[p + 3] = 255;
      }
    }
  return outs;
}

export class SplitFrameStage {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private frames: HTMLCanvasElement[] = [];
  private i = 0;
  private running = false;
  private paused = false;
  private slices: number;

  constructor(canvas: HTMLCanvasElement, slices = 2) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas.');
    this.canvas = canvas;
    this.ctx = ctx;
    this.slices = slices;
  }

  private tick = () => {
    if (!this.running) return;
    if (this.frames.length && !this.paused) {
      this.i = (this.i + 1) % this.frames.length;
      this.ctx.drawImage(this.frames[this.i], 0, 0);
    }
    requestAnimationFrame(this.tick);
  };

  show(src: HTMLCanvasElement): void {
    const W = src.width;
    const H = src.height;
    this.canvas.width = W;
    this.canvas.height = H;
    this.frames = splitFrames(src, this.slices).map((im) => {
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      c.getContext('2d')?.putImageData(im, 0, 0);
      return c;
    });
    this.ctx.drawImage(this.frames[0], 0, 0);
    if (!this.running) {
      this.running = true;
      requestAnimationFrame(this.tick);
    }
  }

  pause(v: boolean): void {
    this.paused = v;
    if (v) {
      this.ctx.fillStyle = '#fff';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  stop(): void {
    this.running = false;
    this.frames = [];
  }
}
