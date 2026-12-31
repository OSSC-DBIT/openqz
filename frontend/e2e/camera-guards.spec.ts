import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PW, login, ok, passChecklist, seedQuiz } from './helpers';

// Chrome's fake camera (playwright.config.ts: a moving test picture, no face), permission given.
test.use({ permissions: ['camera'] });

const card = (page: Page, title: string) => page.locator('article', { has: page.getByRole('heading', { name: title }) });

async function studentToken(request: APIRequestContext, email: string) {
  const t = await ok<{ access_token: string }>(await request.post('/api/v1/auth/login', { data: { privacy_accepted: true, email, password: PW } }));
  return { Authorization: `Bearer ${t.access_token}` };
}

test('camera proctoring: no start until the camera sees the student', async ({ page, request }) => {
  test.slow(); // the checks load on the CPU in a headless browser
  const { c } = await seedQuiz(request, 'Camera quiz', { require_camera: true });
  await login(page, c.stuEmail);
  await card(page, 'Camera quiz').getByRole('button', { name: 'Start', exact: true }).click();

  const d = page.getByRole('dialog', { name: /^Before you start/ });
  await expect(d.getByRole('heading', { name: 'Camera check' })).toBeVisible();
  await d.getByRole('radio', { name: 'Yes, it is on' }).check();
  await d.getByRole('checkbox', { name: /I have read these instructions/ }).check();
  const start = d.getByRole('button', { name: 'Start', exact: true });
  await expect(start).toBeDisabled(); // camera still off

  await d.getByRole('button', { name: 'Turn on the camera' }).click();
  await expect(d.getByText(/^Look at the screen/).first()).toBeVisible({ timeout: 60_000 }); // running, waiting for a face
  await expect(start).toBeDisabled(); // the test picture has no face: it never calibrates

  // closing the checklist turns the camera off
  await d.getByRole('button', { name: 'Not now' }).click();
  await expect(d).toBeHidden();
});

test('camera proctoring: the player turns the camera back on, and turning it off is a warning', async ({ page, request }) => {
  test.slow();
  const { c, H, asg } = await seedQuiz(request, 'Camera player', { require_camera: true });
  const S = await studentToken(request, c.stuEmail);
  // without the camera the server refuses the start; with it (a resume after a reload) it opens
  const refused = await request.post(`/api/v1/me/assignments/${asg.id}/start`, { headers: S, data: { checklist_accepted: true, dnd_confirmed: true } });
  expect(refused.status()).toBe(409);
  const st = await ok<{ attempt_id: string }>(await request.post(`/api/v1/me/assignments/${asg.id}/start`, { headers: S, data: { checklist_accepted: true, dnd_confirmed: true, camera_ready: true } }));

  await login(page, c.stuEmail);
  await page.goto(`/play/${st.attempt_id}`);
  const gate = page.getByRole('dialog', { name: 'Camera needed' });
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();
  await expect(gate).toBeHidden({ timeout: 60_000 }); // turned on by itself (permission given before)

  // the camera stops (unplugged, or another app took it): questions hidden, and a warning
  await page.evaluate(() => {
    // the preview and the checks show the same track: end it once, as a real camera does
    const tracks = new Set(Array.from(document.querySelectorAll('video')).flatMap((v) => (v.srcObject as MediaStream | null)?.getVideoTracks() ?? []));
    for (const t of tracks) t.dispatchEvent(new Event('ended'));
  });
  await expect(gate).toBeVisible();
  await expect(page.getByText('The camera was turned off. Turn it on again to carry on.')).toBeVisible();
  await page.getByRole('button', { name: 'Return to the quiz' }).click();
  await gate.getByRole('button', { name: 'Turn on the camera' }).click();
  await expect(gate).toBeHidden({ timeout: 60_000 });

  // the teacher: camera events in the review, a phone seen twice puts it first
  for (const score of [0.6, 0.5]) {
    await ok(await request.post(`/api/v1/attempts/${st.attempt_id}/violations`, { headers: S, data: { kind: 'cam_phone', session_id: 'sess-e2e-1234', meta: { score } } }));
  }
  const report = await ok<{ students: { attempt_id: string | null; violations: number; review_band: string | null }[] }>(await request.get(`/api/v1/activity-assignments/${asg.id}/results`, { headers: H }));
  const me = report.students.find((s) => s.attempt_id === st.attempt_id)!;
  expect(me.violations).toBe(3); // camera off + 2 phones
  expect(me.review_band).toBe('review_first');
});

test('copying, pasting and right-clicking are blocked and count as warnings', async ({ page, request }) => {
  const { c } = await seedQuiz(request, 'Clipboard quiz', { max_violations: 10 });
  await login(page, c.stuEmail);
  await card(page, 'Clipboard quiz').getByRole('button', { name: 'Start', exact: true }).click();
  await passChecklist(page);
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();

  const blocked = await page.evaluate(() => !document.dispatchEvent(new Event('paste', { bubbles: true, cancelable: true })));
  expect(blocked).toBe(true); // default prevented: nothing is pasted
  const popup = page.getByText('Copying and pasting are not allowed in this quiz.');
  await expect(popup).toBeVisible();
  await page.getByRole('button', { name: 'Return to the quiz' }).click();

  await page.waitForTimeout(2100); // incidents within 2 s count once
  await page.getByRole('heading', { name: 'First question?' }).click({ button: 'right' });
  await expect(page.getByText('Right-clicking is not allowed in this quiz.')).toBeVisible();
});

test.describe('a small window', () => {
  // the browser window is much narrower than the screen: split screen or a floating window
  test.use({ screen: { width: 2560, height: 1440 } });
  test('split screen counts as a warning', async ({ page, request }) => {
    const { c } = await seedQuiz(request, 'Split quiz');
    await login(page, c.stuEmail);
    await card(page, 'Split quiz').getByRole('button', { name: 'Start', exact: true }).click();
    await passChecklist(page);
    await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();
    await expect(page.getByText(/The quiz window is too small/)).toBeVisible({ timeout: 10_000 });
  });
});

test.describe('a second screen', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Screen.prototype, 'isExtended', { get: () => true, configurable: true }));
  });
  test('blocks the start until it is disconnected', async ({ page, request }) => {
    const { c } = await seedQuiz(request, 'Two screens quiz');
    await login(page, c.stuEmail);
    await card(page, 'Two screens quiz').getByRole('button', { name: 'Start', exact: true }).click();
    const d = page.getByRole('dialog', { name: /^Before you start/ });
    await d.getByRole('radio', { name: 'Yes, it is on' }).check();
    await d.getByRole('checkbox', { name: /I have read these instructions/ }).check();
    await expect(d.getByRole('alert').filter({ hasText: 'A second screen is connected' })).toBeVisible();
    await expect(d.getByRole('button', { name: 'Start', exact: true })).toBeDisabled();
  });
});
