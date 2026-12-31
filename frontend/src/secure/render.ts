// From secure-exam (https://github.com/mithun50/secure-exam, public/render.js). Keep in step with it.
// OpenQZ adds pictures (the question's and each option's), the "select N" line, and splits long
// words between whole characters (grapheme clusters), not code points.
//
// Draws one question and its options onto a canvas (never into the DOM). White background and dark
// ink: the split-frame fallback tells ink from background by brightness.
const W = 960; // video width; height grows with the text (kept a multiple of 16)
export const MAX_H = 2160; // stays within H.264 level 4.0 at this width; longer text is set smaller
const INK = '#111111';
const ACCENT = '#b0175a'; // dark enough to count as ink in the fallback
const FONT = '"DM Sans Variable",Arial,system-ui,"Noto Sans Kannada",sans-serif'; // the app's font (index.css)

export interface DrawnQuestion {
  stem: string;
  options: string[];
  note?: string | null;
  stemImage?: CanvasImageSource & { width: number; height: number };
  optionImages?: ((CanvasImageSource & { width: number; height: number }) | null)[];
}

const segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
const graphemes = (w: string): string[] => (segmenter ? Array.from(segmenter.segment(w), (x) => x.segment) : Array.from(w));

/** Wraps at spaces, keeps the author's line breaks, and breaks words that are too long. */
export function wrap(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of String(text).split(/\r?\n/)) {
    let line = '';
    for (const word of para.split(/[ \t]+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (ctx.measureText(next).width <= maxW) {
        line = next;
        continue;
      }
      if (line) out.push(line);
      line = '';
      let rest = graphemes(word); // whole characters: Kannada vowel signs and emoji stay joined
      while (rest.length > 1 && ctx.measureText(rest.join('')).width > maxW) {
        let n = 1;
        while (n < rest.length && ctx.measureText(rest.slice(0, n + 1).join('')).width <= maxW) n++;
        out.push(rest.slice(0, n).join(''));
        rest = rest.slice(n);
      }
      line = rest.join('');
    }
    out.push(line);
  }
  return out;
}

const fit = (img: { width: number; height: number }, maxW: number, maxH: number) => {
  const s = Math.min(1, maxW / img.width, maxH / img.height);
  return { w: Math.round(img.width * s), h: Math.round(img.height * s) };
};

export const letter = (i: number): string => String.fromCharCode(65 + i);

/** maxH: tallest frame allowed (lowered if the device's encoder cannot make tall frames). */
export function renderQuestion(q: DrawnQuestion, { maxH = MAX_H }: { maxH?: number } = {}): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas.');
  const pad = 48;
  let scale = 1;
  let L: { qf: number; of: number; nf: number; ql: string[]; ol: string[][]; h: number; si: { w: number; h: number } | null; oi: ({ w: number; h: number } | null)[] } | null = null;
  for (let tries = 0; tries < 12; tries++, scale *= 0.85) {
    const qf = Math.round(48 * scale);
    const of = Math.round(40 * scale);
    const nf = Math.round(28 * scale);
    ctx.font = `700 ${qf}px ${FONT}`;
    const ql = q.stem ? wrap(ctx, q.stem, W - pad * 2) : [];
    ctx.font = `500 ${of}px ${FONT}`;
    const ol = q.options.map((o) => (o ? wrap(ctx, o, W - pad * 2 - of * 1.6) : []));
    const si = q.stemImage ? fit(q.stemImage, W - pad * 2, 420 * scale) : null;
    const oi = q.options.map((_, i) => {
      const im = q.optionImages?.[i];
      return im ? fit(im, W - pad * 2 - of * 1.6, 200 * scale) : null;
    });
    let h = pad + (si ? si.h + 24 : 0) + ql.length * qf * 1.25 + (q.note ? nf * 1.8 : 0) + (q.options.length ? of * 0.8 : 0);
    q.options.forEach((_, i) => {
      h += Math.max(1, ol[i].length) * of * 1.3 + (oi[i] ? oi[i].h + 12 : 0) + of * 0.55;
    });
    h += pad;
    L = { qf, of, nf, ql, ol, si, oi, h: Math.max(240, Math.ceil(h / 16) * 16) };
    if (L.h <= maxH) break;
  }
  if (!L || L.h > maxH) throw new Error('This question is too long to show protected.');
  const { qf, of, nf, ql, ol, si, oi } = L;
  c.width = W;
  c.height = L.h;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, W, L.h);
  ctx.textBaseline = 'top';
  let y = pad;
  if (si && q.stemImage) {
    ctx.drawImage(q.stemImage, (W - si.w) / 2, y, si.w, si.h);
    y += si.h + 24;
  }
  ctx.fillStyle = INK;
  ctx.font = `700 ${qf}px ${FONT}`;
  for (const l of ql) {
    ctx.fillText(l, pad, y);
    y += qf * 1.25;
  }
  if (q.note) {
    ctx.fillStyle = ACCENT;
    ctx.font = `600 ${nf}px ${FONT}`;
    ctx.fillText(q.note, pad, y + nf * 0.4);
    y += nf * 1.8;
  }
  if (q.options.length) y += of * 0.8;
  ol.forEach((lines, i) => {
    ctx.fillStyle = ACCENT;
    ctx.font = `700 ${of}px ${FONT}`;
    ctx.fillText(letter(i), pad, y);
    ctx.fillStyle = INK;
    ctx.font = `500 ${of}px ${FONT}`;
    const im = q.optionImages?.[i];
    const box = oi[i];
    if (im && box) {
      ctx.drawImage(im, pad + of * 1.6, y, box.w, box.h);
      y += box.h + 12;
    }
    for (const l of lines) {
      ctx.fillText(l, pad + of * 1.6, y);
      y += of * 1.3;
    }
    if (!lines.length && !box) y += of * 1.3;
    y += of * 0.55;
  });
  return c;
}
