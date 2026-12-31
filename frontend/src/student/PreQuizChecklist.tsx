import { BellOff, Camera, Lock, MonitorX, ShieldAlert } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { StartChecklist } from '../api/types';
import { Button, ErrorText, Modal } from '../components/ui';
import { isIos } from '../pwa';
import { hardwareDrmAvailable } from '../secure/stage';
import { CameraPreview } from './CameraPreview';
import { cameraProblem, startCamera, stopCamera, useCamera } from './camera';
import { enterFullscreen } from './fullscreen';
import { useSecondScreen } from './guards';

type Device = 'android' | 'ios' | 'computer';

function device(): Device {
  if (isIos()) return 'ios';
  if (/android/i.test(navigator.userAgent)) return 'android';
  return 'computer';
}

/** How to silence calls on this kind of device. Browsers cannot see Do Not Disturb, so the student declares it. */
/** Latest value of `v`, for a cleanup that runs on unmount. */
function useStartedRef(v: boolean) {
  const r = useRef(v);
  r.current = v;
  return r;
}

const SILENCE: Record<Device, string[]> = {
  android: [
    'Swipe down from the top and turn on Do Not Disturb.',
    'In Settings, Do Not Disturb (or Modes), set Calls to "None" and turn off "Repeat callers".',
    'Remove WhatsApp and other apps from the Do Not Disturb exceptions, so their calls cannot ring through.',
  ],
  ios: [
    'Open Control Center, tap Focus and turn on Do Not Disturb.',
    'In Settings, Focus, Do Not Disturb, People: allow calls from "No one" and turn off "Allow Repeated Calls".',
    'Remove WhatsApp and other apps from the allowed apps of the Focus.',
  ],
  computer: [
    'Turn on Do Not Disturb on this computer (Windows: Notifications, Do not disturb. Mac: Focus).',
    'Close WhatsApp Desktop, Teams, Zoom and other apps that can ring or pop up.',
    'Put your phone on Do Not Disturb too, and keep it away.',
  ],
};

/**
 * Shown before every new attempt (a resumed one skips it): how to take the quiz, how to silence
 * calls on this device, and the teacher's own instructions. Start needs "Do Not Disturb is on"
 * answered Yes and "I have read this" ticked; both are saved on the attempt for the teacher.
 * With camera proctoring the camera must be on and have seen the student (it then stays on for
 * the quiz), and a second screen must be disconnected.
 */
export function PreQuizChecklist({
  title,
  instructions,
  maxViolations,
  requireFullscreen,
  requireCamera = false,
  protectQuestions = false,
  startLabel = 'Start',
  loading,
  error,
  onStart,
  onClose,
}: {
  title: string;
  instructions: string | null;
  maxViolations: number;
  requireFullscreen: boolean;
  requireCamera?: boolean;
  /** questions drawn as protected video: say how well this device protects them */
  protectQuestions?: boolean;
  startLabel?: string;
  loading?: boolean;
  error?: unknown;
  onStart: (c: StartChecklist) => void;
  onClose: () => void;
}) {
  const [dnd, setDnd] = useState<'yes' | 'no' | null>(null);
  const [read, setRead] = useState(false);
  const ids = useId();
  const dev = device();
  const cam = useCamera();
  const secondScreen = useSecondScreen();
  const camReady = !requireCamera || (cam.status === 'running' && cam.calibrated);
  const ready = dnd === 'yes' && read && camReady && !secondScreen;
  const camProblem = cameraProblem(cam);
  const [started, setStarted] = useState(false);
  const [hardware, setHardware] = useState<boolean | null>(null);
  useEffect(() => {
    if (!protectQuestions) return;
    let gone = false;
    void hardwareDrmAvailable().then((v) => !gone && setHardware(v));
    return () => {
      gone = true;
    };
  }, [protectQuestions]);
  const startedRef = useStartedRef(started);
  // the camera stays on for the quiz once it starts; closing the checklist turns it off
  useEffect(
    () => () => {
      if (!startedRef.current) stopCamera();
    },
    [startedRef],
  );
  const close = () => {
    stopCamera();
    onClose();
  };

  return (
    <Modal open onClose={close} title={`Before you start: ${title}`}>
      <section aria-labelledby={`${ids}-rules`}>
        <h3 id={`${ids}-rules`} className="flex items-center gap-2 font-bold">
          <ShieldAlert className="h-4 w-4 text-brand-ink" aria-hidden /> Quiz rules
        </h3>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          <li>Use Google Chrome, Microsoft Edge or Safari, up to date.</li>
          <li>Use a steady Wi-Fi or mobile data connection, and charge your battery or plug in.</li>
          <li>Close other apps and tabs before you start.</li>
          {requireFullscreen && <li>The quiz runs in full screen. Leaving full screen is a warning.</li>}
          <li>
            Switching apps or tabs, pressing Back, reloading the page, opening the quiz on a second device, or a call covering the screen each count as a warning.{' '}
            {maxViolations > 0 ? <b>After {maxViolations} warnings the quiz is submitted by itself.</b> : 'Your teacher sees every warning.'}
          </li>
          <li>Copying, pasting and right-clicking are blocked and count as a warning. So does a split screen or a small window: keep the quiz full size.</li>
          <li>If your internet drops, the quiz pauses and your answers are kept. Do not reload: it carries on by itself when you are back online. The timer keeps running.</li>
        </ul>
      </section>

      <section aria-labelledby={`${ids}-dnd`} className="banner mt-4 p-3">
        <h3 id={`${ids}-dnd`} className="flex items-center gap-2 font-bold">
          <BellOff className="h-4 w-4 text-brand-ink" aria-hidden /> Silence calls and notifications
        </h3>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          {SILENCE[dev].map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p className="mt-2 text-xs text-muted">A website cannot turn this on for you or tell if it is on. A call that covers the quiz counts as leaving it, so this is up to you.</p>
      </section>

      {protectQuestions && (
        <section aria-labelledby={`${ids}-prot`} className="banner mt-4 p-3" data-hardware={hardware === null ? 'checking' : String(hardware)}>
          <h3 id={`${ids}-prot`} className="flex items-center gap-2 font-bold">
            <Lock className="h-4 w-4 text-brand-ink" aria-hidden /> Protected questions
          </h3>
          <p className="mt-2 text-sm">
            {hardware === null
              ? 'Checking this device...'
              : hardware
                ? 'This device hides the questions from screenshots and screen recordings.'
                : 'This device shows the questions with basic protection. They may flicker slightly; that is normal.'}
          </p>
          <p className="mt-1 text-xs text-muted">Questions are shown as pictures. If you use a screen reader, ask your teacher to give you plain text before you start.</p>
        </section>
      )}

      {requireCamera && (
        <section aria-labelledby={`${ids}-cam`} className="banner mt-4 p-3">
          <h3 id={`${ids}-cam`} className="flex items-center gap-2 font-bold">
            <Camera className="h-4 w-4 text-brand-ink" aria-hidden /> Camera check
          </h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
            <li>Your camera checks that you are alone and not using a phone. It runs on this device only: no video or photo is sent or saved. Your teacher sees notes such as "phone in view".</li>
            <li>
              <b>A phone or another person in view, or turning the camera off, counts as a warning.</b> Looking down or away and leaving the camera's view are shown to your teacher to review.
            </li>
            <li>Sit facing a light, with your face in the middle of the picture. Keep the camera on until you submit.</li>
          </ul>
          <div className="mt-3 flex flex-wrap items-start gap-3">
            {cam.status === 'running' ? (
              <CameraPreview className="w-40" />
            ) : (
              <Button variant="secondary" loading={cam.status === 'starting'} onClick={() => void startCamera()}>
                <Camera className="h-4 w-4" aria-hidden /> Turn on the camera
              </Button>
            )}
            <div className="min-w-0 flex-1 text-sm" aria-live="polite">
              {cam.status === 'starting' && <p>Starting the camera. The first time can take a minute while the checks download.</p>}
              {cam.status === 'running' && !cam.calibrated && <p>Look at the screen for a few seconds.</p>}
              {cam.status === 'running' && cam.calibrated && <p className="font-semibold text-emerald-700 dark:text-emerald-300">Ready: the camera can see you.</p>}
            </div>
          </div>
          {camProblem && (
            <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
              {camProblem}
            </p>
          )}
        </section>
      )}

      {secondScreen && (
        <p role="alert" className="banner mt-4 flex items-start gap-2 p-3 text-sm font-semibold text-red-700 dark:text-red-300">
          <MonitorX className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> A second screen is connected. Disconnect it to start: a second screen during the quiz counts as a warning.
        </p>
      )}

      {instructions && (
        <section aria-labelledby={`${ids}-teacher`} className="mt-4">
          <h3 id={`${ids}-teacher`} className="font-bold">
            Instructions from your teacher
          </h3>
          <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm">{instructions}</p>
        </section>
      )}

      <fieldset className="mt-4">
        <legend className="text-sm font-bold">Is Do Not Disturb on, with calls silenced?</legend>
        <div className="mt-2 flex gap-2">
          {(['yes', 'no'] as const).map((v) => (
            <label key={v} className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${dnd === v ? 'border-brand-600 bg-brand-600/10 text-brand-ink' : 'border-line'}`}>
              <input type="radio" name={`${ids}-dnd-answer`} value={v} checked={dnd === v} onChange={() => setDnd(v)} className="accent-[#d6177f]" />
              {v === 'yes' ? 'Yes, it is on' : 'No'}
            </label>
          ))}
        </div>
        {dnd === 'no' && (
          <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
            Turn on Do Not Disturb first. You can start once it is on.
          </p>
        )}
      </fieldset>

      <label className="mt-4 flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[#d6177f]" checked={read} onChange={(e) => setRead(e.target.checked)} />
        <span>I have read these instructions. Warnings caused by calls, notifications or other apps are my responsibility.</span>
      </label>

      <ErrorText error={error} />
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="secondary" onClick={close}>
          Not now
        </Button>
        <Button
          loading={loading}
          disabled={!ready}
          onClick={() => {
            if (requireFullscreen) enterFullscreen(); // inside the click: browsers refuse full screen later
            setStarted(true);
            onStart({ checklist_accepted: true, dnd_confirmed: true, ...(requireCamera ? { camera_ready: true } : {}) });
          }}
        >
          {startLabel}
        </Button>
      </div>
    </Modal>
  );
}
