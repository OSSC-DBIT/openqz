import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, Clock, ListChecks, User } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../api/client';
import type { AttemptState, RoomPreview, StartChecklist } from '../api/types';
import { useAuth } from '../auth/AuthProvider';
import { KindCover } from '../components/pieces';
import { KIND_LABEL, fmtSeconds, fmtWhen } from '../components/quiz';
import { Button } from '../components/ui';
import { Logo } from '../layouts/AppShell';
import { enterFullscreen } from './fullscreen';
import { PreQuizChecklist } from './PreQuizChecklist';

const digits = (v: string) => v.replace(/\D/g, '').slice(0, 6);
const pretty = (v: string) => (v.length > 3 ? `${v.slice(0, 3)} ${v.slice(3)}` : v);

/** Enter a join code, see what it is, join and start. */
export default function JoinPage() {
  const { code: fromUrl } = useParams();
  const { user } = useAuth();
  const nav = useNavigate();
  const [code, setCode] = useState(digits(fromUrl ?? ''));
  const preview = useMutation({
    mutationFn: async (c: string) => {
      try {
        return await api<RoomPreview>(`/join/${c}`);
      } catch (e) {
        // Not a room: one box for every code, so try a live game with this code too.
        if (e instanceof ApiError && e.status === 404) {
          const live = await api(`/live/join/${c}`).catch(() => null);
          if (live) {
            nav(`/live/${c}`);
            return new Promise<RoomPreview>(() => {}); // stays "loading" while we move on
          }
        }
        throw e;
      }
    },
  });
  const go = useMutation({
    mutationFn: async (checklist?: StartChecklist) => {
      const j = await api<{ assignment_id: string }>('/join', { method: 'POST', json: { code, name: preview.data?.ask_name ? name.trim() || null : null } });
      return api<AttemptState>(`/me/assignments/${j.assignment_id}/start`, { method: 'POST', json: checklist ?? {} });
    },
    onSuccess: (s) => nav(`/play/${s.attempt_id}`),
  });
  // A club's room puts a name or team name on its leaderboard: start from the one given before,
  // or the student's own name.
  const [name, setName] = useState('');
  const shown = preview.data;
  useEffect(() => {
    if (shown?.ask_name) setName((shown.my_name ?? user?.full_name ?? '').slice(0, 20));
  }, [shown?.assignment_id, shown?.ask_name, shown?.my_name, user?.full_name]);

  useEffect(() => {
    if (fromUrl && digits(fromUrl).length === 6) preview.mutate(digits(fromUrl));
    // only on first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) preview.mutate(code);
  };
  const p = preview.data;
  // A new attempt goes through the pre-quiz checklist first; continuing one does not.
  const [checking, setChecking] = useState(false);
  const err = (preview.error || (checking ? null : go.error)) as Error | null;

  return (
    <div className="flex min-h-dvh flex-col stage text-white">
      <header className="flex items-center justify-between px-4 py-3">
        <Link to="/student" className="flex items-center gap-1 text-sm text-white/80 hover:text-white">
          <ArrowLeft className="h-4 w-4" /> My activities
        </Link>
        <Logo light />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-10">
        <div className="w-full max-w-md">
          {!p ? (
            <form onSubmit={submit} className="rounded-3xl bg-card p-6 text-ink shadow-2xl">
              <h1 className="text-center text-2xl font-extrabold">Join an activity</h1>
              <p className="mt-1 text-center text-sm text-muted">Enter the 6-digit code from your teacher or club</p>
              <input
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                aria-label="Join code"
                placeholder="123 456"
                value={pretty(code)}
                onChange={(e) => setCode(digits(e.target.value))}
                className="mt-5 w-full rounded-2xl border-2 border-line bg-surface py-4 text-center text-4xl font-extrabold tracking-[0.2em] outline-none placeholder:font-semibold placeholder:text-muted/40 focus:border-brand-500"
              />
              {err && (
                <p role="alert" className="mt-3 text-center text-sm font-semibold text-red-600">
                  {err.message}
                </p>
              )}
              <Button type="submit" className="mt-4 w-full !py-3.5 text-base" loading={preview.isPending} disabled={code.length !== 6}>
                Join
              </Button>
            </form>
          ) : (
            <div className="overflow-hidden rounded-3xl bg-card text-ink shadow-2xl">
              <KindCover kind={p.kind} className="h-32" />
              <div className="space-y-3 p-6">
                <div className="text-xs font-bold uppercase text-brand-ink">{KIND_LABEL[p.kind]}</div>
                <h1 className="text-2xl font-extrabold">{p.title}</h1>
                <ul className="space-y-1.5 text-sm text-muted">
                  {p.host && (
                    <li className="flex items-center gap-2">
                      <User className="h-4 w-4" aria-hidden /> Hosted by {p.host}
                    </li>
                  )}
                  <li className="flex items-center gap-2">
                    <ListChecks className="h-4 w-4" aria-hidden /> {p.question_count} questions
                  </li>
                  {p.time_limit_seconds && (
                    <li className="flex items-center gap-2">
                      <Clock className="h-4 w-4" aria-hidden /> {fmtSeconds(p.time_limit_seconds)} in total
                    </li>
                  )}
                  {p.due_at && <li>Closes {fmtWhen(p.due_at)}</li>}
                </ul>
                {p.instructions && (
                  <div className="rounded-xl bg-brand-50 px-3 py-2 text-sm">
                    <div className="font-bold">Instructions</div>
                    <p className="mt-1 max-h-40 overflow-y-auto whitespace-pre-wrap break-words">{p.instructions}</p>
                  </div>
                )}
                {p.ask_name && (
                  <label className="block">
                    <span className="text-sm font-semibold">Your name or team name</span>
                    <input
                      maxLength={20}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Code Ninjas"
                      className="mt-1 w-full rounded-xl border-2 border-line bg-surface px-3 py-2.5 text-base font-bold outline-none focus:border-brand-500"
                    />
                    <span className="mt-1 block text-xs text-muted">Shown on the host's leaderboard. Keep it friendly.</span>
                  </label>
                )}
                {p.window === 'not_started' ? (
                  <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">Not started yet. It opens {fmtWhen(p.start_at)}.</p>
                ) : (
                  !p.open && !p.joined && <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-800">This room is not accepting players right now.</p>
                )}
                {err && (
                  <p role="alert" className="text-sm font-semibold text-red-600">
                    {err.message}
                  </p>
                )}
                <Button className="w-full !py-3.5 text-base" loading={go.isPending} disabled={(!p.open && !p.joined) || p.window === 'not_started' || (p.ask_name && name.trim().length < 2)} onClick={() => {
                  if (p.in_progress_attempt_id) {
                    enterFullscreen();
                    go.mutate(undefined);
                  } else {
                    go.reset();
                    setChecking(true);
                  }
                }}>
                  {p.in_progress_attempt_id ? 'Continue' : 'Join and start'}
                </Button>
                <button type="button" onClick={() => preview.reset()} className="w-full text-center text-sm text-muted hover:text-ink">
                  Use a different code
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
      {checking && p && (
        <PreQuizChecklist
          title={p.title}
          instructions={p.instructions}
          maxViolations={p.max_violations}
          requireFullscreen={p.require_fullscreen}
          requireCamera={!!p.require_camera}
          protectQuestions={!!p.protect_questions}
          startLabel="Join and start"
          loading={go.isPending}
          error={go.error}
          onStart={(checklist) => go.mutate(checklist)}
          onClose={() => setChecking(false)}
        />
      )}
    </div>
  );
}
