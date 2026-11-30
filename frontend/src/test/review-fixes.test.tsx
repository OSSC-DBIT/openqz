import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshSession, setAccessToken, getAccessToken } from '../api/client';
import { AuthProvider, useAuth } from '../auth/AuthProvider';
import { useConfirm } from '../components/Confirm';
import { firstName, fmtWhen } from '../components/quiz';
import { Button } from '../components/ui';
import PlayerPage from '../student/PlayerPage';

afterEach(() => {
  vi.unstubAllGlobals();
  setAccessToken(null);
});

const me = (id: string) => ({ id, username: id, full_name: id, email: `${id}@x.dev`, role: 'student', department_code: null, must_change_password: false, google_linked: false });
const tokenFor = (id: string) => new Response(JSON.stringify({ access_token: `t-${id}`, token_type: 'bearer', expires_in: 900, user: me(id) }), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('Button', () => {
  it('cannot be clicked while loading, even when the caller also passes disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button loading disabled={false} onClick={onClick}>
        Assign
      </Button>,
    );
    const b = screen.getByRole('button', { name: /Assign/ });
    expect(b).toBeDisabled();
    await userEvent.click(b);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('stays disabled when the caller disables it', () => {
    render(<Button disabled>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('names and dates', () => {
  it('greets by the first real name, not the title', () => {
    expect(firstName('Dr. Meera Rao')).toBe('Meera');
    expect(firstName('Prof Anil Kumar')).toBe('Anil');
    expect(firstName('Asha')).toBe('Asha');
    expect(firstName('Dr.')).toBe('Dr.');
    expect(firstName(undefined)).toBe('');
  });

  it('shows a date without seconds', () => {
    const text = fmtWhen(new Date(new Date().getFullYear(), 10, 23, 10, 58, 55).toISOString());
    expect(text).toMatch(/23/);
    expect(text).not.toMatch(/55/);
    expect(fmtWhen(null)).toBe('');
  });
});

describe('session', () => {
  it('keeps the user signed in when the refresh fails because the server is busy', async () => {
    setAccessToken('still-good');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad gateway', { status: 502 })));
    expect(await refreshSession()).toBeNull();
    expect(getAccessToken()).toBe('still-good');
  });

  it('signs out when the server says the session is over', async () => {
    setAccessToken('old');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await new Promise((r) => setTimeout(r, 5)); // the previous refresh promise is released on the next tick
    expect(await refreshSession()).toBeNull();
    expect(getAccessToken()).toBeNull();
  });

  it('empties cached data when another person signs in on the same tab', async () => {
    const qc = new QueryClient();
    let next = 'asha';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).endsWith('/auth/refresh')) return new Response('{}', { status: 401 });
        if (String(url).endsWith('/auth/login')) return tokenFor(next);
        return new Response(null, { status: 204 });
      }),
    );
    function Probe() {
      const { user, login, logout } = useAuth();
      return (
        <>
          <p>user:{user?.id ?? 'none'}</p>
          <button onClick={() => void login('a', 'b')}>in</button>
          <button onClick={() => void logout()}>out</button>
        </>
      );
    }
    await new Promise((r) => setTimeout(r, 5));
    render(
      <QueryClientProvider client={qc}>
        <AuthProvider>
          <Probe />
        </AuthProvider>
      </QueryClientProvider>,
    );
    await userEvent.click(screen.getByText('in'));
    await screen.findByText('user:asha');
    qc.setQueryData(['me', 'activities'], { pending: ['asha only'] });

    await userEvent.click(screen.getByText('out'));
    await screen.findByText('user:none');
    expect(qc.getQueryData(['me', 'activities'])).toBeUndefined();

    next = 'bharath';
    await userEvent.click(screen.getByText('in'));
    await screen.findByText('user:bharath');
    await waitFor(() => expect(qc.getQueryData(['me', 'activities'])).toBeUndefined());
  });
});

describe('useConfirm', () => {
  it('answers yes or no from our own dialog', async () => {
    const got: boolean[] = [];
    function Probe() {
      const [ask, dialog] = useConfirm();
      return (
        <>
          <button onClick={() => void ask({ title: 'End the game?', action: 'End game' }).then((ok) => got.push(ok))}>ask</button>
          {dialog}
        </>
      );
    }
    render(<Probe />);
    await userEvent.click(screen.getByText('ask'));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByText('ask'));
    await userEvent.click(screen.getByRole('button', { name: 'End game' }));
    await waitFor(() => expect(got).toEqual([false, true]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('PlayerPage linear navigation race', () => {
  it('waits for an in-flight option save before loading the next question', async () => {
    const now = new Date().toISOString();
    let releaseSave!: () => void;
    const savePending = new Promise<void>((resolve) => {
      releaseSave = resolve;
    });
    const requests: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        const path = String(url).replace('/api/v1', '');
        const method = init?.method ?? 'GET';
        requests.push(`${method} ${path}`);
        const jsonRes = (body: unknown) =>
          new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
        if (path === '/attempts/att1') {
          return jsonRes({
            attempt_id: 'att1',
            assignment_id: 'asg1',
            activity_title: 'Linear quiz',
            activity_kind: 'quiz',
            status: 'in_progress',
            submit_reason: null,
            total: 2,
            current_index: 0,
            answered: [],
            linear: true,
            instant_feedback: false,
            started_at: now,
            deadline_at: null,
            server_now: now,
            violations: 0,
            max_violations: 3,
            require_fullscreen: false,
            instructions: null,
            attempt_no: 1,
            uses_points: false,
          });
        }
        if (path === '/attempts/att1/questions/0') {
          return jsonRes({
            index: 0,
            total: 2,
            question: { id: 'q1', type: 'mcq', stem: 'First?', stem_image_id: null, options: [{ id: 'a', text: 'One', image_id: null }, { id: 'b', text: 'Two', image_id: null }], marks: '1', time_limit_seconds: 30 },
            response: null,
            locked: false,
            question_deadline: new Date(Date.now() + 30_000).toISOString(),
            server_now: now,
            feedback: null,
          });
        }
        if (path === '/attempts/att1/answers/q1' && method === 'PUT') {
          await savePending;
          return jsonRes({ locked: false, feedback: null });
        }
        if (path === '/attempts/att1/questions/1') {
          return jsonRes({
            index: 1,
            total: 2,
            question: { id: 'q2', type: 'mcq', stem: 'Second?', stem_image_id: null, options: [{ id: 'c', text: 'Three', image_id: null }, { id: 'd', text: 'Four', image_id: null }], marks: '1', time_limit_seconds: 30 },
            response: null,
            locked: false,
            question_deadline: new Date(Date.now() + 30_000).toISOString(),
            server_now: now,
            feedback: null,
          });
        }
        return jsonRes({});
      }),
    );

    const router = createMemoryRouter([{ path: '/play/:attemptId', element: <PlayerPage /> }], { initialEntries: ['/play/att1'] });
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    const opt = await screen.findByRole('button', { name: 'Option 2: Two' });
    await userEvent.click(opt);
    await userEvent.click(screen.getByRole('button', { name: /Next/ }));

    // Next-question GET must wait until the option PUT resolves.
    await new Promise((r) => setTimeout(r, 20));
    expect(requests).not.toContain('GET /attempts/att1/questions/1');

    releaseSave();
    expect(await screen.findByText('Second?')).toBeInTheDocument();
    expect(requests.indexOf('PUT /attempts/att1/answers/q1')).toBeLessThan(requests.indexOf('GET /attempts/att1/questions/1'));
  });
});
