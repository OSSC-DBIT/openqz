// From secure-exam (https://github.com/mithun50/secure-exam, public/eme.js). Keep in step with it.
// OpenQZ uses only the free systems: Widevine (Google's test servers, hardware levels only) and
// ClearKey (development). PlayReady and FairPlay are left out until there is a licence for them.
//
// Opens ONE key session for the whole attempt and plays protected segments.
import { cat, fbox, type Scheme } from './video';

export type KeySystemName = 'widevine' | 'clearkey';
export interface DrmConfig {
  scheme: Scheme;
  order: KeySystemName[];
  systems: Partial<Record<KeySystemName, { url: string; robustness?: string[] }>>;
}

const KEY_SYSTEMS: Record<KeySystemName, string> = { widevine: 'com.widevine.alpha', clearkey: 'org.w3.clearkey' };
const WIDEVINE_ID = 'edef8ba979d64acea3c827dcd51d21ed';
const LICENCE_TIMEOUT_MS = 15_000;
const READY_TIMEOUT_MS = 20_000;
export const hex2b = (h: string): Uint8Array<ArrayBuffer> => new Uint8Array((h.match(/../g) ?? []).map((x) => parseInt(x, 16)));
const b2hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const b64dec = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const bytesOf = (x: BufferSource) => (x instanceof ArrayBuffer ? new Uint8Array(x) : new Uint8Array(x.buffer, x.byteOffset, x.byteLength));
const timeout = (ms: number, msg: string) => new Promise<never>((_, rej) => setTimeout(() => rej(new Error(msg)), ms));

// ---- init data (PSSH) ----
function widevinePssh(kids: Uint8Array[], scheme: Scheme): Uint8Array<ArrayBuffer> {
  // WidevinePsshData protobuf: repeated bytes key_id = 2; uint32 protection_scheme = 9
  const parts = kids.map((k) => cat(new Uint8Array([0x12, 16]), k));
  const fourcc = [...scheme].reduce((a, c) => a * 256 + c.charCodeAt(0), 0);
  const varint: number[] = [];
  for (let v = fourcc; ; v = Math.floor(v / 128)) {
    if (v < 128) {
      varint.push(v);
      break;
    }
    varint.push((v & 127) | 128);
  }
  const data = cat(...parts, new Uint8Array([0x48, ...varint]));
  const len = data.length;
  return fbox('pssh', 0, 0, hex2b(WIDEVINE_ID), new Uint8Array([len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255]), data);
}

// The hardware levels: content on them never reaches a screenshot.
const HARDWARE_LEVELS = new Set(['HW_SECURE_ALL', 'HW_SECURE_DECODE']);
// Some secure decoders only report Baseline/Main support.
const FALLBACK_CODECS = ['avc1.42e01e', 'avc1.4d401f', 'avc1.640028'];

export interface Chosen {
  name: KeySystemName;
  access: MediaKeySystemAccess;
  robustness: string;
  hardware: boolean;
}

/** Tries each system and each accepted security level (strongest first). */
export async function chooseKeySystem(drm: DrmConfig, codec: string): Promise<Chosen> {
  if (!navigator.requestMediaKeySystemAccess) throw new Error('This browser has no Encrypted Media Extensions.');
  const tried: string[] = [];
  const codecs = [...new Set([codec, ...FALLBACK_CODECS])];
  for (const name of drm.order) {
    const cfg = drm.systems[name];
    if (!cfg) continue;
    for (const robustness of cfg.robustness ?? ['']) {
      const conf: MediaKeySystemConfiguration = {
        initDataTypes: [name === 'clearkey' ? 'keyids' : 'cenc'],
        videoCapabilities: codecs.map((c) => ({ contentType: `video/mp4; codecs="${c}"`, robustness, encryptionScheme: drm.scheme })),
        distinctiveIdentifier: 'optional',
        persistentState: 'optional',
        sessionTypes: ['temporary'],
      };
      try {
        const access = await navigator.requestMediaKeySystemAccess(KEY_SYSTEMS[name], [conf]);
        return { name, access, robustness, hardware: HARDWARE_LEVELS.has(robustness) };
      } catch {
        tried.push(`${name}${robustness ? ' ' + robustness : ''}`);
      }
    }
  }
  throw new Error(`No supported DRM on this device. Tried: ${tried.join(', ')}.`);
}

export type LicenceFetch = (url: string, body: Uint8Array<ArrayBuffer>, json: boolean) => Promise<ArrayBuffer>;

export class SecurePlayer {
  video: HTMLVideoElement;
  system: KeySystemName | null = null;
  hardware = false;
  private session: MediaKeySession | null = null;
  private url: string | null = null;
  private opened = false;
  private licence: LicenceFetch;
  private onProblem: (message: string) => void;

  /** onProblem(message) is called if playback or a key fails after the attempt has started. */
  constructor(video: HTMLVideoElement, licence: LicenceFetch, onProblem: (message: string) => void) {
    this.video = video;
    this.licence = licence;
    this.onProblem = onProblem;
    video.addEventListener('error', () => this.opened && this.onProblem(`Video error ${video.error?.code ?? ''}`.trim()));
  }

  /** initBoxes: the PSSH boxes in the video's init segment (the key server's, in widevine-test). */
  async open(drm: DrmConfig, kidHex: string, codec: string, initBoxes: Uint8Array[] = []): Promise<Chosen> {
    if (!window.isSecureContext) throw new Error('DRM needs HTTPS (or localhost).');
    const chosen = await chooseKeySystem(drm, codec);
    const { name, access } = chosen;
    const cfg = drm.systems[name];
    if (!cfg) throw new Error('No licence address.');
    this.system = name;
    this.hardware = chosen.hardware;
    const kid = hex2b(kidHex);
    const mk = await access.createMediaKeys();
    await this.video.setMediaKeys(mk);
    const session = mk.createSession('temporary');
    this.session = session;

    const want = kidHex.toLowerCase();
    const status = () => {
      let ok = false;
      let bad: string | null = null;
      session.keyStatuses.forEach((st, id) => {
        if (b2hex(bytesOf(id)) !== want) return;
        if (st === 'usable') ok = true;
        else if (st !== 'status-pending' && st !== 'usable-in-future') bad = st;
      });
      return { ok, bad };
    };

    let settle!: { resolve: () => void; reject: (e: Error) => void };
    const ready = new Promise<void>((resolve, reject) => {
      settle = { resolve, reject };
    });
    session.addEventListener('message', (e: MediaKeyMessageEvent) => {
      void (async () => {
        try {
          const type = e.messageType || 'license-request';
          if (type !== 'license-request' && type !== 'license-renewal') throw new Error(`Unsupported DRM message "${type}".`);
          const answer = await Promise.race([this.licence(cfg.url, new Uint8Array(e.message), name === 'clearkey'), timeout(LICENCE_TIMEOUT_MS, 'The licence server did not answer in time.')]);
          await session.update(answer);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (this.opened) this.onProblem(msg);
          else settle.reject(new Error(msg));
        }
      })();
    });
    session.addEventListener('keystatuseschange', () => {
      const { ok, bad } = status();
      if (bad) {
        const msg = `Key not usable (${bad}). The device may lack the required hardware security.`;
        if (this.opened) this.onProblem(msg);
        else settle.reject(new Error(msg));
      } else if (ok) settle.resolve();
    });

    const initData = name === 'clearkey' ? new TextEncoder().encode(JSON.stringify({ kids: [b64url(kid)] })) : initBoxes.length ? cat(...initBoxes) : widevinePssh([kid], drm.scheme);
    await session.generateRequest(name === 'clearkey' ? 'keyids' : 'cenc', initData);
    await Promise.race([ready, timeout(READY_TIMEOUT_MS, 'Timed out waiting for the key.')]);
    this.opened = true;
    return chosen;
  }

  /** Swap in a question: new MediaSource on the same <video>, same MediaKeys. Resolves when a frame
   * is available; rejects on a decode or key error. */
  async show(seg: { init: Uint8Array<ArrayBuffer>; media: Uint8Array<ArrayBuffer>; codec: string }): Promise<void> {
    const v = this.video;
    const ms = new MediaSource();
    const url = URL.createObjectURL(ms);
    const opened = new Promise((r) => ms.addEventListener('sourceopen', r, { once: true }));
    const old = this.url;
    this.url = url;
    v.src = url;
    if (old) URL.revokeObjectURL(old);
    await opened;
    const sb = ms.addSourceBuffer(`video/mp4; codecs="${seg.codec}"`);
    const append = (b: Uint8Array<ArrayBuffer>) =>
      new Promise<void>((res, rej) => {
        sb.addEventListener('updateend', () => res(), { once: true });
        sb.addEventListener('error', () => rej(new Error('The browser rejected the protected video.')), { once: true });
        sb.appendBuffer(b);
      });
    await append(seg.init);
    await append(seg.media);
    ms.endOfStream();

    const cleanup: (() => void)[] = [];
    const on = (ev: string, fn: () => void) => {
      v.addEventListener(ev, fn);
      cleanup.push(() => v.removeEventListener(ev, fn));
    };
    const result = new Promise<void>((resolve, reject) => {
      const ok = () => resolve();
      if ('requestVideoFrameCallback' in v) v.requestVideoFrameCallback(ok);
      for (const ev of ['loadeddata', 'playing', 'ended']) on(ev, ok);
      if (v.readyState >= 2) ok();
      on('error', () => reject(new Error(`The protected video could not be decoded (${v.error?.code ?? '?'}).`)));
      on('waitingforkey', () => setTimeout(() => v.readyState < 2 && reject(new Error('The key is not available on this device.')), 1500));
      // Judge by whether a frame was decoded. A hidden page may pause decoding: wait until it is
      // visible again before deciding.
      const judge = () => {
        if (v.error) return reject(new Error(`The protected video could not be decoded (${v.error.code}).`));
        if (v.readyState >= 2) return resolve();
        if (document.hidden) {
          const vis = () => {
            if (!document.hidden) {
              document.removeEventListener('visibilitychange', vis);
              setTimeout(judge, 2000);
            }
          };
          document.addEventListener('visibilitychange', vis);
          cleanup.push(() => document.removeEventListener('visibilitychange', vis));
          return;
        }
        reject(new Error('The question did not appear.'));
      };
      const t = setTimeout(judge, 5000);
      cleanup.push(() => clearTimeout(t));
    });
    v.play().catch(() => {});
    try {
      await result;
    } finally {
      cleanup.forEach((f) => f());
    }
  }

  async close(): Promise<void> {
    this.opened = false;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    try {
      await Promise.race([this.session?.close(), new Promise((r) => setTimeout(r, 2000))]);
    } catch {
      /* closing anyway */
    }
  }
}
