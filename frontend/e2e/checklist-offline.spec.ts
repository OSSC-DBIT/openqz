import { expect, test } from '@playwright/test';
import { login, ok, seedQuiz as quizFor } from './helpers';


test('the checklist must be read and Do Not Disturb on before a quiz starts', async ({ page, request }) => {
  const { c } = await quizFor(request, 'Checklist quiz');
  await login(page, c.stuEmail);
  await page.locator('article', { has: page.getByRole('heading', { name: 'Checklist quiz' }) }).getByRole('button', { name: 'Start', exact: true }).click();

  const d = page.getByRole('dialog', { name: /^Before you start/ });
  await expect(d.getByText('After 3 warnings the quiz is submitted by itself.')).toBeVisible();
  const start = d.getByRole('button', { name: 'Start', exact: true });
  await expect(start).toBeDisabled();

  // "No" may not start, even with the box ticked
  await d.getByRole('radio', { name: 'No' }).check();
  await d.getByRole('checkbox', { name: /I have read these instructions/ }).check();
  await expect(d.getByRole('alert')).toContainText('Turn on Do Not Disturb first');
  await expect(start).toBeDisabled();

  await d.getByRole('radio', { name: 'Yes, it is on' }).check();
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();
});

test('a dropped connection pauses the quiz, keeps the answer and is no warning', async ({ page, context, request }) => {
  const { c, H, asg } = await quizFor(request, 'Offline quiz');
  await login(page, c.stuEmail);
  await page.locator('article', { has: page.getByRole('heading', { name: 'Offline quiz' }) }).getByRole('button', { name: 'Start', exact: true }).click();
  const d = page.getByRole('dialog', { name: /^Before you start/ });
  await d.getByRole('radio', { name: 'Yes, it is on' }).check();
  await d.getByRole('checkbox', { name: /I have read these instructions/ }).check();
  await d.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();

  await context.setOffline(true);
  const pause = page.getByRole('alertdialog', { name: 'Connection lost: quiz paused' });
  await expect(pause).toBeVisible();

  await context.setOffline(false);
  await expect(pause).toBeHidden({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Option 1: Right' }).click();
  await expect(page.getByText('Answer saved.').or(page.getByRole('button', { name: /Question 1, answered/ }))).toBeVisible();

  // the connection drops while an answer is on its way: it is kept and sent on reconnect
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Second question?' })).toBeVisible();
  let dropped = 0;
  await page.route('**/api/v1/attempts/*/answers/*', async (route) => {
    if (dropped++ === 0) return route.abort('internetdisconnected');
    return route.continue();
  });
  await page.getByRole('button', { name: 'Option 1: Right' }).click();
  await expect(pause).toBeVisible();
  await expect(pause).toBeHidden({ timeout: 15_000 });
  await page.unroute('**/api/v1/attempts/*/answers/*');
  expect(dropped).toBeGreaterThanOrEqual(2); // the failed save was sent again

  await expect(page.getByText(/warnings$/)).toHaveCount(0); // no warning badge
  const report = await ok<{ students: { attempt_id: string | null; violations: number; dnd_confirmed: boolean | null; status: string }[] }>(
    await request.get(`/api/v1/activity-assignments/${asg.id}/results`, { headers: H }),
  );
  const me = report.students.find((s) => s.status !== 'not_started')!;
  expect(me.violations).toBe(0);
  expect(me.dnd_confirmed).toBe(true);
  const view = await ok<{ items: { response: unknown }[] }>(await request.get(`/api/v1/activity-assignments/attempts/${me.attempt_id}`, { headers: H }));
  expect(view.items.map((i) => !!i.response)).toEqual([true, true]); // both answers reached the server
});

test('a reload without a network waits instead of signing the student out', async ({ page, request }) => {
  const { c } = await quizFor(request, 'Reload quiz');
  await login(page, c.stuEmail);
  await page.locator('article', { has: page.getByRole('heading', { name: 'Reload quiz' }) }).getByRole('button', { name: 'Start', exact: true }).click();
  const d = page.getByRole('dialog', { name: /^Before you start/ });
  await d.getByRole('radio', { name: 'Yes, it is on' }).check();
  await d.getByRole('checkbox', { name: /I have read these instructions/ }).check();
  await d.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();
  const url = page.url();

  // the page reloads while the server cannot be reached
  await page.route('**/api/v1/auth/refresh', (route) => route.abort('internetdisconnected'));
  await page.reload();
  await expect(page.getByText(/No internet connection\. Waiting for it to come back/)).toBeVisible();
  expect(page.url()).toBe(url); // not sent to the sign-in page

  await page.unroute('**/api/v1/auth/refresh');
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible({ timeout: 15_000 });
  expect(page.url()).toBe(url);
});

test('a failed submit says why inside the dialog, and Try again submits', async ({ page, request }) => {
  const { c } = await quizFor(request, 'Submit quiz');
  await login(page, c.stuEmail);
  await page.locator('article', { has: page.getByRole('heading', { name: 'Submit quiz' }) }).getByRole('button', { name: 'Start', exact: true }).click();
  const d = page.getByRole('dialog', { name: /^Before you start/ });
  await d.getByRole('radio', { name: 'Yes, it is on' }).check();
  await d.getByRole('checkbox', { name: /I have read these instructions/ }).check();
  await d.getByRole('button', { name: 'Start', exact: true }).click();
  await page.getByRole('button', { name: 'Option 1: Right' }).click();

  let failed = false;
  await page.route('**/api/v1/attempts/*/submit', async (route) => {
    if (failed) return route.continue();
    failed = true;
    await new Promise((r) => setTimeout(r, 600)); // long enough to see the "Submitting" screen
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":{"code":"error","message":"Something broke on the server."}}' });
  });
  await page.getByRole('button', { name: 'Submit', exact: true }).first().click();
  const dlg = page.getByRole('alertdialog');
  await dlg.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(dlg.getByText('Submitting your answers...')).toBeVisible();
  await expect(dlg.getByRole('alert')).toHaveText('Something broke on the server.');
  await dlg.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/\/student\/review\//);
});
