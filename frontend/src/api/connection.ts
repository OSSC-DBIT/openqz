/* Is the server reachable? Campus Wi-Fi and phone data drop for seconds at a time; the quiz
   player pauses while they do and carries on by itself, instead of showing an error or (after a
   reload) the sign-in page.

   Offline starts when the browser says so or when a request fails without an answer from the
   server (or with 502/503/504 while it restarts). From then on `/api/v1/health` is asked every
   few seconds; the first answer ends it. */
import { useSyncExternalStore } from 'react';

const PROBE_MS = 3000;
let online = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
let probing: ReturnType<typeof setTimeout> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

function setOnline(v: boolean) {
  if (online === v) return;
  online = v;
  notify();
}

async function probe() {
  probing = null;
  try {
    const res = await fetch('/api/v1/health', { cache: 'no-store', credentials: 'same-origin' });
    // any answer from the API means the network is back (a "degraded" 503 is still an answer)
    if (res.status !== 502 && res.status !== 504) {
      setOnline(true);
      return;
    }
  } catch {
    /* still offline */
  }
  if (!online && !probing) probing = setTimeout(() => void probe(), PROBE_MS);
}

/** A request just failed for want of a network: pause and start asking the server. */
export function markOffline(): void {
  setOnline(false);
  if (!probing) probing = setTimeout(() => void probe(), PROBE_MS);
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', markOffline);
  window.addEventListener('online', () => {
    // the browser's word is a hint: check that the server answers before carrying on
    if (probing) clearTimeout(probing);
    void probe();
  });
  if (!online) markOffline();
}

export const isOnline = (): boolean => online;

export function subscribeOnline(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

/** True while the server can be reached. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, isOnline, () => true);
}

/** Resolves once the server can be reached again. */
export function waitOnline(): Promise<void> {
  if (online) return Promise.resolve();
  return new Promise((resolve) => {
    const off = subscribeOnline(() => {
      if (online) {
        off();
        resolve();
      }
    });
  });
}

/** No answer from the server: fetch failed, or the proxy answered for a server that is down. */
export function isNetworkError(e: unknown): boolean {
  if (e instanceof TypeError) return true; // fetch: "Failed to fetch" / "Load failed"
  const status = (e as { status?: unknown } | null)?.status;
  return status === 502 || status === 503 || status === 504;
}

/** Run `fn` until it gets an answer from the server, waiting out connection drops and "too many requests". Other errors are thrown. */
export async function retrying<T>(fn: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      // too many requests at once (a whole class submitting): wait a moment and try again
      if ((e as { status?: unknown } | null)?.status === 429) {
        await new Promise((r) => setTimeout(r, 1500 + Math.random() * 2500));
        continue;
      }
      if (!isNetworkError(e)) throw e;
      markOffline();
      await waitOnline();
    }
  }
}

/** For tests: forget the state between cases. */
export function resetConnectionForTests(v = true): void {
  if (probing) clearTimeout(probing);
  probing = null;
  online = v;
  notify();
}
