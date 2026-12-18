import { Camera, CameraOff } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { cx } from '../components/ui';
import { CAMERA_STATUS, cameraStream, useCamera } from './camera';

/** The student's own camera, mirrored like a selfie, with what the checks see. Nothing is recorded. */
export function CameraPreview({ small = false, className }: { small?: boolean; className?: string }) {
  const cam = useCamera();
  const ref = useRef<HTMLVideoElement>(null);
  const running = cam.status === 'running';

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.srcObject = running ? cameraStream() : null;
    if (running) void v.play().catch(() => {});
  }, [running]);

  const st = cam.live?.status ?? 'calibrating';
  const label = !running ? 'Camera off' : !cam.calibrated ? `${CAMERA_STATUS.calibrating} ${Math.round((cam.live?.calibration ?? 0) * 100)}%` : CAMERA_STATUS[st];
  const bad = running && cam.calibrated && st !== 'ok';
  return (
    <figure className={cx('relative overflow-hidden rounded-lg bg-black', small ? 'h-14 w-[4.5rem]' : 'aspect-[4/3] w-full max-w-xs', bad ? 'ring-2 ring-amber-400' : running ? 'ring-1 ring-white/30' : 'ring-1 ring-red-400', className)}>
      <video ref={ref} muted playsInline autoPlay aria-hidden className={cx('h-full w-full -scale-x-100 object-cover', !running && 'invisible')} />
      {!running && (
        <span className="absolute inset-0 grid place-items-center text-white/80" aria-hidden>
          <CameraOff className={small ? 'h-5 w-5' : 'h-8 w-8'} />
        </span>
      )}
      <figcaption className={cx('absolute inset-x-0 bottom-0 flex items-center gap-1 bg-black/70 font-semibold text-white', small ? 'sr-only' : 'px-2 py-1 text-xs')}>
        <Camera className="h-3 w-3 shrink-0" aria-hidden />
        <span>{label}</span>
      </figcaption>
    </figure>
  );
}
