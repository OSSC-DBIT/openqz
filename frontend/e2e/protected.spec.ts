import { expect, test, type APIRequestContext } from '@playwright/test';
import { PW, login, ok, seedClass, seedQuiz } from './helpers';

// Protected questions. The dev stack runs ClearKey (compose.dev.yaml): the real draw, encode,
// encrypt and play path, decrypted in software. Headless Chromium has no hardware Widevine, so the
// black screenshot itself is checked by hand on an Android phone (docs/testing.md).

async function studentToken(request: APIRequestContext, email: string) {
  const t = await ok<{ access_token: string }>(await request.post('/api/v1/auth/login', { data: { privacy_accepted: true, email, password: PW } }));
  return { Authorization: `Bearer ${t.access_token}` };
}

async function startProtected(request: APIRequestContext, title: string) {
  const s = await seedQuiz(request, title, { protect_questions: true });
  const S = await studentToken(request, s.c.stuEmail);
  const st = await ok<{ attempt_id: string; protect_questions: boolean }>(
    await request.post(`/api/v1/me/assignments/${s.asg.id}/start`, { headers: S, data: { checklist_accepted: true, dnd_confirmed: true } }),
  );
  expect(st.protect_questions).toBe(true);
  return { ...s, S, attemptId: st.attempt_id };
}

test('protected questions play as encrypted video, and the text never enters the page', async ({ page, request }) => {
  const { c, S, attemptId } = await startProtected(request, 'Protected video');
  await login(page, c.stuEmail);
  await page.goto(`/play/${attemptId}`);

  const stage = page.locator('[data-protection]');
  await expect(stage).toHaveAttribute('data-protection', 'software', { timeout: 30_000 });
  const video = stage.locator('video');
  await expect(video).toBeVisible();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState >= 2 && v.videoWidth === 960)).toBe(true);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.mediaKeys !== null)).toBe(true);

  // the question and option text stay out of the page; the tiles say A and B
  expect(await page.content()).not.toContain('First question?');
  expect(await page.content()).not.toContain('Wrong');
  await expect(page.getByRole('heading', { name: 'Question 1' })).toBeAttached();
  await page.getByRole('button', { name: /^Answer A/ }).click();
  await expect(page.getByRole('button', { name: /^Answer A/ })).toHaveAttribute('aria-pressed', 'true');

  // a page cannot see protected pixels: a student whose screen stays blank switches to the fallback
  await page.getByRole('button', { name: 'Question not showing? Tap here' }).click();
  await expect(stage).toHaveAttribute('data-protection', 'fallback');
  await expect(stage.locator('canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Question not showing? Tap here' })).toBeHidden();

  // after the submit the licence gate closes
  await ok(await request.post(`/api/v1/attempts/${attemptId}/submit`, { headers: S }));
  const lic = await request.post(`/api/v1/attempts/${attemptId}/licence/clearkey`, { headers: S, data: { kids: [] } });
  expect(lic.status()).toBe(403);
});

test('without DRM the questions fall back to the split-frame canvas, and the report says so', async ({ page, request }) => {
  const { c, H, asg, attemptId } = await startProtected(request, 'Protected fallback');
  // a browser without Encrypted Media Extensions (Firefox in some setups, in-app browsers)
  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'requestMediaKeySystemAccess', { value: () => Promise.reject(new Error('no DRM')), configurable: true });
  });
  await login(page, c.stuEmail);
  await page.goto(`/play/${attemptId}`);

  const stage = page.locator('[data-protection]');
  await expect(stage).toHaveAttribute('data-protection', 'fallback', { timeout: 30_000 });
  const canvas = stage.locator('canvas');
  await expect(canvas).toBeVisible();
  expect(await page.content()).not.toContain('First question?');
  // the frames alternate: two reads a few frames apart differ
  const differs = await canvas.evaluate(async (cv: HTMLCanvasElement) => {
    const ctx = cv.getContext('2d');
    if (!ctx) return false;
    const a = ctx.getImageData(0, 0, cv.width, cv.height).data;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    const b = ctx.getImageData(0, 0, cv.width, cv.height).data;
    let d = 0;
    for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i]) d++;
    return d > 100;
  });
  expect(differs).toBe(true);

  await expect
    .poll(async () => {
      const r = await ok<{ students: { email: string | null; protection: string | null }[] }>(await request.get(`/api/v1/activity-assignments/${asg.id}/results`, { headers: H }));
      return r.students.find((x) => x.email === c.stuEmail)?.protection;
    })
    .toBe('fallback');
});

test('the checklist says how well the device protects the questions; a teacher can give plain text', async ({ page, request }) => {
  const s = await seedQuiz(request, 'Protected checklist', { protect_questions: true });
  await login(page, s.c.stuEmail);
  const card = page.locator('article', { has: page.getByRole('heading', { name: 'Protected checklist' }) });
  await card.getByRole('button', { name: 'Start', exact: true }).click();
  const d = page.getByRole('dialog', { name: /^Before you start/ });
  await expect(d.getByRole('heading', { name: 'Protected questions' })).toBeVisible();
  // headless Chromium has no hardware Widevine
  await expect(d.getByText(/basic protection/)).toBeVisible();
  await d.getByRole('button', { name: 'Not now' }).click();

  // the teacher gives this student plain text from the report
  const me = await ok<{ id: string }>(await request.get('/api/v1/auth/me', { headers: await studentToken(request, s.c.stuEmail) }));
  await ok(await request.put(`/api/v1/activity-assignments/${s.asg.id}/students/${me.id}/plain-questions`, { headers: s.H, data: { plain: true } }));
  const S = await studentToken(request, s.c.stuEmail);
  const st = await ok<{ attempt_id: string; protect_questions: boolean }>(
    await request.post(`/api/v1/me/assignments/${s.asg.id}/start`, { headers: S, data: { checklist_accepted: true, dnd_confirmed: true } }),
  );
  expect(st.protect_questions).toBe(false);
  await page.goto(`/play/${st.attempt_id}`);
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();
  await expect(page.locator('[data-protection]')).toHaveCount(0);
});

test('a teacher sees both new features marked Beta when sharing, and can tick them', async ({ page, request }) => {
  const c = await seedClass(request);
  const t = await ok<{ access_token: string }>(await request.post('/api/v1/auth/login', { data: { privacy_accepted: true, email: c.facEmail, password: PW } }));
  const H = { Authorization: `Bearer ${t.access_token}` };
  const act = await ok<{ id: string }>(await request.post('/api/v1/activities', { headers: H, data: { title: 'Beta share quiz', kind: 'quiz', section_ids: [c.sectionId] } }));
  await ok(await request.post(`/api/v1/activities/${act.id}/questions`, { headers: H, data: { type: 'mcq', stem: 'Beta question?', marks: 1, options: [{ text: 'Right', correct: true }, { text: 'Wrong' }] } }));

  await login(page, c.facEmail);
  await page.goto(`/faculty/activities/${act.id}`);
  await page.getByRole('button', { name: 'Assign or host' }).click();
  const d = page.getByRole('dialog');
  const camera = d.getByRole('checkbox', { name: /^Camera proctoring\s*Beta/ });
  const protect = d.getByRole('checkbox', { name: /^Protected questions\s*Beta/ });
  await expect(camera).not.toBeChecked(); // both off by default
  await expect(protect).not.toBeChecked();
  await expect(d.getByText(/^Beta: still being tried out/).first()).toBeVisible();
  await protect.check();
  await d.getByRole('button', { name: 'Assign', exact: true }).click();
  await expect(page).toHaveURL(/\/faculty\/reports\//);
  const id = page.url().split('/faculty/reports/')[1].split(/[?#/]/)[0];
  const asg = await ok<{ protect_questions: boolean; require_camera: boolean }>(await request.get(`/api/v1/activity-assignments/${id}`, { headers: H }));
  expect(asg.protect_questions).toBe(true);
  expect(asg.require_camera).toBe(false);
});
