import { useEffect, useRef } from 'react';
import { api, setPlayerSession } from '../api/client';
import { isNetworkError, isOnline, subscribeOnline } from '../api/connection';

export interface ViolationResult {
  violations: number;
  max: number;
  submitted: boolean;
  /** why the attempt ended, when submitted: only 'violations' means the warnings did it */
  submit_reason?: string | null;
}

const LABEL: Record<string, string> = {
  visibility_hidden: 'You left the quiz (switched tab or app, or locked the screen).',
  focus_lost: 'The quiz window lost focus.',
  back_navigation: 'You pressed Back.',
  page_reloaded: 'The page was reloaded or reopened.',
  fullscreen_exit: 'You left full screen.',
  second_device: 'This quiz is open in another tab or on another device.',
};

type Queued = { kind: string; meta?: Record<string, unknown> };
const queueKey = (attemptId: string) => `oqz-queue-${attemptId}`;
/** Names one event, so the server can ignore it when it is sent again after a reload. */
const newEventId = () => `e-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;

function readQueue(attemptId: string): Queued[] {
  try {
    const raw = JSON.parse(sessionStorage.getItem(queueKey(attemptId)) ?? '[]');
    return Array.isArray(raw) ? (raw as Queued[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(attemptId: string, items: Queued[]) {
  try {
    if (items.length) sessionStorage.setItem(queueKey(attemptId), JSON.stringify(items.slice(-50)));
    else sessionStorage.removeItem(queueKey(attemptId));
  } catch {
    /* private mode: kept in memory only */
  }
}
export const violationText = (kind: string) => LABEL[kind] ?? 'A quiz rule was broken.';

const flagKey = (attemptId: string) => `oqz-active-${attemptId}`;

/** Mark the attempt as finished so a later visit is not seen as a reload. */
export function clearIntegrityFlag(attemptId: string) {
  try {
    sessionStorage.removeItem(flagKey(attemptId));
    sessionStorage.removeItem(queueKey(attemptId));
  } catch {
    /* private mode */
  }
}

/**
 * Exam integrity for the player. Detects leaving the page and reports each incident to the
 * server, which counts violations and auto-submits at the limit. Incidents within 2 s count
 * once (a tab switch fires blur + hidden together). A focus loss shorter than 1.5 s
 * (notification shade flick) is ignored.
 *
 * Without a network nothing is lost: incidents wait in a queue (kept across a reload) and are
 * sent when the connection is back, so going offline is no way round the rules. The time spent
 * offline is sent as an `offline` event, which the server logs but never counts as a warning.
 */
export function useIntegrity(
  attemptId: string | undefined,
  enabled: boolean,
  onResult: (kind: string, r: ViolationResult) => void,
) {
  const cb = useRef(onResult);
  cb.current = onResult;

  useEffect(() => {
    if (!attemptId || !enabled) return;
    // One id per browser tab, kept across reloads (sessionStorage is per tab): the server
    // compares it between requests to notice a second tab or device on the same attempt.
    let sessionId = `p-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    try {
      const kept = sessionStorage.getItem(`oqz-session-${attemptId}`);
      if (kept) sessionId = kept;
      else sessionStorage.setItem(`oqz-session-${attemptId}`, sessionId);
    } catch {
      /* private mode: a new id per load */
    }
    setPlayerSession(sessionId);
    let last = 0;
    let blurTimer: ReturnType<typeof setTimeout> | null = null;
    let paused = false;

    let queue = readQueue(attemptId);
    const send = (item: Queued) =>
      api<ViolationResult>(`/attempts/${attemptId}/violations`, {
        method: 'POST',
        json: { kind: item.kind, session_id: sessionId, meta: item.meta },
        keepalive: true,
      });
    let flushing = false;
    const flush = async () => {
      if (flushing) return;
      flushing = true;
      try {
        while (queue.length && isOnline()) {
          const item = queue[0];
          try {
            const r = await send(item);
            // an `offline` note is no warning: only tell the player if the attempt has ended
            if (item.kind !== 'offline' || r.submitted) cb.current(item.kind, r);
          } catch (e) {
            if (isNetworkError(e)) return; // still offline: the next reconnect sends it
          }
          queue = queue.slice(1);
          writeQueue(attemptId, queue);
        }
      } finally {
        flushing = false;
      }
    };
    const keep = (item: Queued) => {
      queue = [...queue, item];
      writeQueue(attemptId, queue);
    };
    // Sent at once, and kept on the device only when it could not be sent. A request cut off by
    // a reload may still have arrived: the event id lets the server ignore the second copy.
    const deliver = (item: Queued) => {
      if (queue.length || !isOnline()) {
        keep(item); // after the ones already waiting, in order
        void flush();
        return;
      }
      send(item)
        .then((r) => cb.current(item.kind, r))
        .catch((e) => {
          if (isNetworkError(e)) keep(item);
        });
    };

    const report = (kind: string, meta?: Record<string, unknown>) => {
      if (paused) return;
      const now = Date.now();
      if (now - last < 2000) return;
      last = now;
      deliver({ kind, meta: { ...meta, eid: newEventId() } });
    };

    // Time without a network: logged for the teacher, not a warning.
    let offlineSince = isOnline() ? null : Date.now();
    const offConn = subscribeOnline(() => {
      if (!isOnline()) {
        offlineSince ??= Date.now();
        return;
      }
      if (offlineSince !== null) {
        const seconds = Math.round((Date.now() - offlineSince) / 1000);
        offlineSince = null;
        keep({ kind: 'offline', meta: { seconds, eid: newEventId() } });
      }
      void flush();
    });
    void flush(); // left from before a reload

    // reload / reopen mid-attempt
    try {
      if (sessionStorage.getItem(flagKey(attemptId))) report('page_reloaded');
      sessionStorage.setItem(flagKey(attemptId), '1');
    } catch {
      /* ignore */
    }

    const onVis = () => {
      if (document.visibilityState === 'hidden') report('visibility_hidden');
    };
    const onBlur = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (!document.hasFocus() && document.visibilityState === 'visible') report('focus_lost');
      }, 1500);
    };
    const onFocus = () => {
      if (blurTimer) clearTimeout(blurTimer);
    };

    // Back button / back gesture trap (re-armed on the next tap: Chrome skips entries
    // added without a user gesture).
    let armed = false;
    const arm = () => {
      if (armed) return;
      history.pushState({ oqzTrap: true }, '', location.href);
      armed = true;
    };
    arm();
    const onPop = () => {
      armed = false;
      report('back_navigation');
      arm();
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onFs = () => {
      if (!document.fullscreenElement) report('fullscreen_exit');
    };
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'f5' || ((e.ctrlKey || e.metaKey) && k === 'r')) e.preventDefault();
      arm();
    };
    // File pickers and permission prompts blur the window on purpose.
    const onPauseReq = (e: Event) => {
      paused = (e as CustomEvent<boolean>).detail;
    };

    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('popstate', onPop);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pointerdown', arm);
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('oqz-integrity-pause', onPauseReq);
    return () => {
      offConn();
      setPlayerSession(null);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pointerdown', arm);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('oqz-integrity-pause', onPauseReq);
      if (blurTimer) clearTimeout(blurTimer);
      // drop our extra history entry so normal Back works after the attempt
      if ((history.state as { oqzTrap?: boolean } | null)?.oqzTrap) history.back();
    };
  }, [attemptId, enabled]);
}
