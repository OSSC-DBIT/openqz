/* Camera proctoring for a quiz that needs it (`require_camera`).

   One camera for the whole attempt: the pre-quiz checklist turns it on (the permission prompt and
   the model download happen there, before the timer starts) and the player keeps using it. After
   a reload the player turns it on again; while it is off the questions stay hidden.

   Everything runs on this device (src/proctor/, MediaPipe from /mediapipe/): no video or photo is
   sent anywhere. The checks report small events ("phone in view", "looked down for 3 s"), which
   the player sends with the other integrity events (`oqz-camera-event`, see useIntegrity). */
import { useSyncExternalStore } from 'react';
import type { CameraProctor, ProctorStatus } from '../proctor/proctor';
import type { CamEvent, LiveState, Status } from '../proctor/signals';

export interface CameraView {
  status: ProctorStatus;
  /** why it is not running, in words for the student */
  detail: string | null;
  /** what the checks see now (null until the first frame) */
  live: LiveState | null;
  /** the first seconds of looking at the screen are done: that pose is "normal" */
  calibrated: boolean;
}

const IDLE: CameraView = { status: 'idle', detail: null, live: null, calibrated: false };
let view: CameraView = IDLE;
let proctor: CameraProctor | null = null;
let starting: Promise<ProctorStatus> | null = null;
const listeners = new Set<() => void>();

function set(next: Partial<CameraView>) {
  view = { ...view, ...next };
  listeners.forEach((f) => f());
}

const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};

/** The camera's state, kept in sync. */
export function useCamera(): CameraView {
  return useSyncExternalStore(subscribe, () => view, () => IDLE);
}

/** The camera stream, to show the student a preview. */
export function cameraStream(): MediaStream | null {
  const s = proctor?.videoElement?.srcObject;
  return s instanceof MediaStream ? s : null;
}

const DENIED = 'The camera was not allowed. Allow it from the camera icon in the address bar (or in the browser settings for this site), then press Turn on the camera again.';

/** Ask for the camera, load the models and start the checks. Safe to call again while starting or running. */
export function startCamera(): Promise<ProctorStatus> {
  if (proctor && (view.status === 'running' || view.status === 'starting')) return starting ?? Promise.resolve(view.status);
  starting = (async () => {
    set({ status: 'starting', detail: null, live: null, calibrated: false });
    // the permission prompt takes the focus: not a warning
    window.dispatchEvent(new CustomEvent('oqz-integrity-pause', { detail: true }));
    try {
      const { CameraProctor } = await import('../proctor/proctor');
      let lastFrame = 0;
      const p = new CameraProctor({
        assetBase: '/mediapipe',
        onEvent: (e: CamEvent) => window.dispatchEvent(new CustomEvent<CamEvent>('oqz-camera-event', { detail: e })),
        onStatus: (s, detail) => {
          if (p !== proctor) return;
          if (s === 'running' && detail) return; // a frame could not be read: it carries on
          set({ status: s, detail: s === 'denied' ? DENIED : (detail ?? null) });
        },
        onFrame: (info) => {
          const t = performance.now();
          if (t - lastFrame < 200 && p.tracker.calibrated === view.calibrated) return;
          lastFrame = t;
          set({ live: info.state, calibrated: p.tracker.calibrated });
        },
      });
      proctor?.stop();
      proctor = p;
      return await p.start();
    } catch (e) {
      set({ status: 'error', detail: e instanceof Error ? e.message : String(e) });
      return 'error' as const;
    } finally {
      window.dispatchEvent(new CustomEvent('oqz-integrity-pause', { detail: false }));
      starting = null;
    }
  })();
  return starting;
}

let releasing: ReturnType<typeof setTimeout> | null = null;

/** The player needs the camera: cancel a release still pending (React mounts twice in development). */
export function holdCamera(): void {
  if (releasing) clearTimeout(releasing);
  releasing = null;
}

/** The player is gone: turn the camera off, unless it is mounted again at once. */
export function releaseCamera(): void {
  holdCamera();
  releasing = setTimeout(stopCamera, 300);
}

/** Turn the camera off (quiz finished, checklist closed, signed out). */
export function stopCamera(): void {
  holdCamera();
  const p = proctor;
  proctor = null;
  p?.stop();
  set(IDLE);
}

/** What the camera sees, for the student. */
export const CAMERA_STATUS: Record<Status, string> = {
  calibrating: 'Look at the screen...',
  ok: 'Camera on',
  looking_down: 'Looking down',
  looking_away: 'Looking away',
  no_face: 'Your face is not in view',
  poor_light: 'Too dark to see you: face a light',
  multi_face: 'More than one person in view',
};

/** Why the camera is not running, in words for the student. */
export function cameraProblem(v: CameraView): string | null {
  if (v.status === 'denied') return DENIED;
  if (v.status === 'unsupported') return v.detail ?? 'This browser cannot open the camera. Use Google Chrome, Microsoft Edge or Safari.';
  if (v.status === 'error') return v.detail ?? 'The camera stopped. Check that no other app is using it, then turn it on again.';
  if (v.status === 'stopped') return 'The camera is off.';
  return null;
}
