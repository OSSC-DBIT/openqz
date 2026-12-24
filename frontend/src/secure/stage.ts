// Shows protected questions for one attempt. Tries, strongest first:
//   hardware  Widevine L1 (most Android phones in Chrome or the installed app): captures are black
//   software  ClearKey (development stack only): encrypted, but a capture shows the question
//   fallback  the split-frame canvas: a capture holds about half of the text, mixed with noise
// Anything that goes wrong (no DRM, no encoder, the licence or key server down, a decoder error in
// the middle of the quiz) moves the attempt to the fallback, so a question is never left blank.
import { api, authHeaders, refreshSession } from '../api/client';
import { retrying } from '../api/connection';
import { b64dec, hex2b, SecurePlayer, type DrmConfig } from './eme';
import { SplitFrameStage } from './fallback';
import { renderQuestion, type DrawnQuestion } from './render';
import { buildProtectedVideo, probeEncoder } from './video';

export type Level = 'hardware' | 'software' | 'fallback';

interface ProtectConfig {
  mode: 'widevine-test' | 'clearkey' | 'fallback';
  kid?: string;
  key?: string;
  pssh?: string | null;
  drm: DrmConfig | null;
}

/** Licence requests go to our server, which answers only while the attempt is in progress. Not
 * through api(): a 502 from Google's test proxy must not pause the whole player as "offline". */
async function licenceFetch(url: string, body: Uint8Array<ArrayBuffer>, json: boolean): Promise<ArrayBuffer> {
  const send = () =>
    fetch(`/api/v1${url}`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { ...authHeaders(), 'Content-Type': json ? 'application/json' : 'application/octet-stream' },
      body,
    });
  let res = await send();
  if (res.status === 401 && (await refreshSession())) res = await send();
  if (!res.ok) throw new Error(`Licence refused (${res.status}).`);
  if (!json) return res.arrayBuffer();
  // ClearKey: the CDM wants the JSON Web Key Set as bytes
  return new TextEncoder().encode(JSON.stringify(await res.json())).buffer as ArrayBuffer;
}

export class ProtectedStage {
  level: Level | null = null;
  private attemptId: string;
  private video: HTMLVideoElement;
  private split: SplitFrameStage;
  private player: SecurePlayer | null = null;
  private cfg: ProtectConfig | null = null;
  private starting: Promise<void> | null = null;
  private seq = 0;
  private reported: Level | null = null;
  private onLevel: (l: Level) => void;
  private closed = false;
  private last: DrawnQuestion | null = null;

  constructor(attemptId: string, video: HTMLVideoElement, canvas: HTMLCanvasElement, onLevel: (l: Level) => void) {
    this.attemptId = attemptId;
    this.video = video;
    this.split = new SplitFrameStage(canvas);
    this.onLevel = onLevel;
  }

  private setLevel(l: Level) {
    this.level = l;
    this.onLevel(l);
    if (this.reported === l) return;
    this.reported = l;
    // the server keeps the weakest level the device reported
    void retrying(() => api(`/attempts/${this.attemptId}/protection`, { method: 'POST', json: { level: l } })).catch(() => {});
  }

  private toFallback(reason: unknown) {
    if (this.level !== 'fallback') console.warn('Protected questions: using the fallback.', reason);
    const p = this.player;
    this.player = null;
    void p?.close();
    const was = this.level;
    this.setLevel('fallback');
    // a failure in the middle of the quiz: draw the question on screen again, now as the fallback
    if (was && was !== 'fallback' && this.last && !this.closed)
      try {
        this.split.show(renderQuestion(this.last));
      } catch {
        /* the next question tries again */
      }
  }

  /** Get the key and open the DRM session once; failures pick the fallback. */
  start(): Promise<void> {
    if (!this.starting)
      this.starting = (async () => {
        try {
          this.cfg = await retrying(() => api<ProtectConfig>(`/attempts/${this.attemptId}/protect`));
          const { drm, kid } = this.cfg;
          if (!drm || !kid) return this.toFallback('no key server');
          const probe = await probeEncoder(960, 480);
          const player = new SecurePlayer(this.video, licenceFetch, (msg) => this.toFallback(msg));
          const boxes = this.cfg.pssh ? [b64dec(this.cfg.pssh)] : [];
          const chosen = await player.open(drm, kid, probe.codec, boxes);
          if (this.closed) return void player.close();
          this.player = player;
          this.setLevel(chosen.hardware ? 'hardware' : 'software');
        } catch (e) {
          this.toFallback(e);
        }
      })();
    return this.starting;
  }

  /** Draw a question; a newer call wins over one still in progress. */
  async show(q: DrawnQuestion): Promise<Level> {
    const mine = ++this.seq;
    await this.start();
    if (mine !== this.seq || this.closed) return this.level ?? 'fallback';
    if (document.fonts?.ready) await document.fonts.ready;
    this.last = q;
    const canvas = renderQuestion(q);
    if (this.player && this.cfg?.kid && this.cfg.key && this.cfg.drm) {
      try {
        const boxes = this.cfg.pssh ? [b64dec(this.cfg.pssh)] : [];
        const seg = await buildProtectedVideo(canvas, { kid: hex2b(this.cfg.kid), key: hex2b(this.cfg.key), scheme: this.cfg.drm.scheme, pssh: boxes });
        if (mine !== this.seq || this.closed) return this.level ?? 'fallback';
        await this.player.show(seg);
        return this.level ?? 'fallback';
      } catch (e) {
        this.toFallback(e);
      }
    }
    if (mine === this.seq && !this.closed) this.split.show(canvas);
    return 'fallback';
  }

  /** The student says the protected video stays blank (a page cannot see protected pixels, so only
   * they can tell): show this question and the rest on the split-frame canvas. */
  switchToFallback(): void {
    if (this.level === 'fallback') return;
    this.toFallback('the student could not see the protected video');
  }

  pause(v: boolean): void {
    this.split.pause(v);
  }

  close(): void {
    this.closed = true;
    this.split.stop();
    void this.player?.close();
    this.player = null;
  }
}

/** For the pre-quiz checklist: whether this browser offers hardware Widevine (no licence asked). */
export async function hardwareDrmAvailable(): Promise<boolean> {
  if (!window.isSecureContext || !navigator.requestMediaKeySystemAccess || !('VideoEncoder' in self)) return false;
  for (const robustness of ['HW_SECURE_ALL', 'HW_SECURE_DECODE'])
    try {
      await navigator.requestMediaKeySystemAccess('com.widevine.alpha', [
        { initDataTypes: ['cenc'], videoCapabilities: [{ contentType: 'video/mp4; codecs="avc1.42e01e"', robustness }], sessionTypes: ['temporary'] },
      ]);
      return true;
    } catch {
      /* next level */
    }
  return false;
}
