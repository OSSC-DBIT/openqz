import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api/client';
import type { PlayQuestion } from '../api/types';
import { mediaKey } from '../components/quiz';
import { ProtectedStage, type Level } from '../secure/stage';
import type { DrawnQuestion } from '../secure/render';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/**
 * The question and its options drawn as encrypted video (hardware DRM: black in screenshots) or as
 * the split-frame canvas (everywhere else). The text never goes into the page. Covered while the
 * window is not in front, so a capture tool that takes the focus finds nothing to capture.
 */
export function ProtectedQuestion({ attemptId, q, onLevel }: { attemptId: string; q: PlayQuestion; onLevel?: (l: Level) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<ProtectedStage | null>(null);
  const qc = useQueryClient();
  const [level, setLevel] = useState<Level | null>(null);
  const [shown, setShown] = useState<number | null>(null);
  const [covered, setCovered] = useState(false);
  const levelCb = useRef(onLevel);
  levelCb.current = onLevel;

  useEffect(() => {
    if (!video.current || !canvas.current) return;
    const s = new ProtectedStage(attemptId, video.current, canvas.current, (l) => {
      setLevel(l);
      levelCb.current?.(l);
    });
    stage.current = s;
    return () => {
      s.close();
      stage.current = null;
    };
  }, [attemptId]);

  const t = q.question;
  useEffect(() => {
    const s = stage.current;
    if (!s) return;
    let gone = false;
    const picture = async (id: string | null) => {
      if (!id) return null;
      try {
        const blob = await qc.fetchQuery({ queryKey: mediaKey(id), queryFn: async () => (await api<Response>(`/media/${id}`, { raw: true })).blob(), staleTime: Infinity });
        return await createImageBitmap(blob);
      } catch {
        return null;
      }
    };
    void (async () => {
      const [stemImage, ...optionImages] = await Promise.all([picture(t.stem_image_id), ...t.options.map((o) => picture(o.image_id))]);
      const drawn: DrawnQuestion = {
        stem: t.stem,
        options: t.options.map((o) => o.text),
        note: t.type === 'multi_select' ? (t.select_count ? `Select ${t.select_count} answers` : 'Select all correct answers') : null,
        stemImage: stemImage ?? undefined,
        optionImages,
      };
      if (gone) return;
      await s.show(drawn);
      if (!gone) setShown(q.index);
    })();
    return () => {
      gone = true;
    };
  }, [q.index, t, qc]);

  useEffect(() => {
    const sync = () => {
      const away = document.hidden || !document.hasFocus();
      setCovered(away);
      stage.current?.pause(away);
    };
    window.addEventListener('blur', sync);
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.removeEventListener('blur', sync);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', sync);
    };
  }, []);

  const onVideo = level === 'hardware' || level === 'software';
  const ready = shown === q.index;
  return (
    <div className="relative w-full" data-protection={level ?? 'starting'}>
      {/* Hardware-protected video goes on its own layer above the page: nothing may clip it (no rounded
          corners, overflow or scroll box around it), or Android shows black. It fits by object-contain. */}
      <video ref={video} muted playsInline disablePictureInPicture disableRemotePlayback controlsList="nodownload noplaybackrate noremoteplayback nofullscreen" aria-hidden className={cx('pointer-events-none mx-auto block max-h-[55vh] w-full max-w-3xl bg-white object-contain', (!onVideo || !ready || covered) && 'hidden')} />
      <canvas ref={canvas} aria-hidden className={cx('pointer-events-none mx-auto block h-auto max-h-[55vh] w-auto max-w-full rounded-xl bg-white object-contain', (onVideo || !ready || covered) && 'hidden')} />
      {onVideo && ready && !covered && (
        <button type="button" className="mt-2 text-sm font-semibold text-white/80 underline underline-offset-2 hover:text-white" onClick={() => stage.current?.switchToFallback()}>
          Question not showing? Tap here
        </button>
      )}
      {!ready && !covered && <div className="mx-auto h-48 w-full max-w-3xl animate-pulse rounded-xl bg-white/15" />}
      {covered && <div className="mx-auto grid h-48 w-full max-w-3xl place-items-center rounded-xl bg-white/10 px-4 text-center text-base font-semibold text-white">Come back to the quiz window to see the question.</div>}
      <p className="sr-only">Question {q.index + 1} is shown as a protected picture. If you use a screen reader, ask your teacher to show you the questions as text.</p>
    </div>
  );
}
