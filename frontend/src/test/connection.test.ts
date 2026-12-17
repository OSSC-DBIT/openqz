import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, refreshSession } from '../api/client';
import { isNetworkError, isOnline, resetConnectionForTests, retrying } from '../api/connection';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  resetConnectionForTests(true);
});

describe('connection drops', () => {
  it('tells a dropped connection from a real error', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new ApiError(502, 'error', 'Bad Gateway'))).toBe(true);
    expect(isNetworkError(new ApiError(409, 'locked', 'Locked'))).toBe(false);
    expect(isNetworkError(new ApiError(401, 'error', 'Unauthorized'))).toBe(false);
  });

  it('a failed request marks the app offline, and the health check brings it back', async () => {
    vi.useFakeTimers();
    let up = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        if (!up) throw new TypeError('Failed to fetch');
        return new Response('{"status":"ok"}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );
    await expect(api('/attempts/x')).rejects.toBeInstanceOf(TypeError);
    expect(isOnline()).toBe(false);
    up = true;
    await vi.advanceTimersByTimeAsync(3100);
    expect(isOnline()).toBe(true);
  });

  it('retrying waits out the drop and sends the request again', async () => {
    vi.useFakeTimers();
    let calls = 0;
    let up = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (!up) throw new TypeError('Failed to fetch');
        if (String(url).includes('/submit')) calls += 1;
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }),
    );
    const done = retrying(() => api('/attempts/x/submit', { method: 'POST' }));
    await vi.advanceTimersByTimeAsync(10);
    expect(isOnline()).toBe(false);
    up = true;
    await vi.advanceTimersByTimeAsync(3100);
    await expect(done).resolves.toEqual({});
    expect(calls).toBe(1);
  });

  it('retrying gives other errors straight back', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"detail":{"code":"locked","message":"Locked"}}', { status: 409, headers: { 'Content-Type': 'application/json' } })));
    await expect(retrying(() => api('/attempts/x/answers/q', { method: 'PUT' }))).rejects.toMatchObject({ code: 'locked' });
    expect(isOnline()).toBe(true);
  });

  it('a sign-in restore without a network is not a sign-out', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await refreshSession()).toBeNull();
    expect(isOnline()).toBe(false);
  });
});
