import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, ADMIN_PW, PW, login, seedQuiz } from './helpers';

/** Automated WCAG 2.1 AA checks (axe-core) on the main screens. */
const STUDENT = process.env.E2E_STUDENT_EMAIL ?? 'student@openqz.dev';
const STUDENT_PW = process.env.E2E_STUDENT_PASSWORD ?? 'Student@2026';
const FACULTY = process.env.E2E_FACULTY_EMAIL ?? 'faculty@openqz.dev';
const FACULTY_PW = process.env.E2E_FACULTY_PASSWORD ?? 'Faculty@2026';

async function audit(page: Page) {
  // Measure colours on the settled page: during an entrance fade text is part transparent and
  // axe would report low contrast that no one ever sees.
  await page.evaluate(() => Promise.all(document.getAnimations().filter((x) => x.effect?.getComputedTiming().iterations !== Infinity).map((x) => x.finished.catch(() => undefined))));
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const serious = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

async function signIn(page: Page, email: string, pw: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('textbox', { name: 'Password', exact: true }).fill(pw);
  await page.getByRole('checkbox', { name: /agree to the privacy policy/i }).check();
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('landing page', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Quizzes that play like a game/i })).toBeVisible();
  await audit(page);
});

test('login page', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await audit(page);
});

test('privacy policy page', async ({ page }) => {
  await page.goto('/privacy');
  await expect(page.getByRole('heading', { name: 'Privacy Policy', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'osscdbit@gmail.com' }).first()).toHaveAttribute('href', 'mailto:osscdbit@gmail.com');
  await audit(page);
});

test('terms of use page', async ({ page }) => {
  await page.goto('/terms');
  await expect(page.getByRole('heading', { name: 'Terms of Use', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Privacy Policy' }).first()).toHaveAttribute('href', '/privacy');
  await audit(page);
});

test('student home', async ({ page }) => {
  await signIn(page, STUDENT, STUDENT_PW);
  await expect(page.getByRole('heading', { name: /Hi,/ })).toBeVisible();
  await audit(page);
});

test('join with code page', async ({ page }) => {
  await signIn(page, STUDENT, STUDENT_PW);
  await expect(page.getByRole('heading', { name: /Hi,/ })).toBeVisible();
  await page.goto('/join');
  await expect(page.getByRole('heading', { name: 'Join an activity' })).toBeVisible();
  await audit(page);
});

test('create dialog with the class picker', async ({ page }) => {
  await signIn(page, FACULTY, FACULTY_PW);
  await expect(page.getByRole('heading', { name: /Hello/ })).toBeVisible();
  await page.goto('/faculty/library?create=1');
  await page.getByRole('button', { name: /^Quiz/ }).click();
  await audit(page);
});

test('faculty library', async ({ page }) => {
  await signIn(page, FACULTY, FACULTY_PW);
  await expect(page.getByRole('heading', { name: /Hello/ })).toBeVisible();
  await page.goto('/faculty/library');
  await expect(page.getByRole('heading', { name: 'My library' })).toBeVisible();
  await audit(page);
});

test('faculty home', async ({ page }) => {
  await signIn(page, FACULTY, FACULTY_PW);
  await expect(page.getByRole('heading', { name: /Hello/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Recently assigned' })).toBeVisible();
  await audit(page);
  // a quick-create tile opens the create dialog straight at the title step
  await page.getByRole('link', { name: /^Quiz/ }).click();
  await expect(page.getByRole('dialog', { name: 'New quiz' })).toBeVisible();
});

/** The pre-quiz checklist, then the pause screen shown while the connection is down. */
async function checklistAndPause(page: Page, title: string, request: Parameters<typeof seedQuiz>[0]) {
  const { c } = await seedQuiz(request, title);
  await login(page, c.stuEmail);
  await page.locator('article', { has: page.getByRole('heading', { name: title }) }).getByRole('button', { name: 'Start', exact: true }).click();
  const d = page.getByRole('dialog', { name: /^Before you start/ });
  await d.getByRole('radio', { name: 'No' }).check(); // the "turn it on first" alert is checked too
  await expect(d.getByRole('alert')).toBeVisible();
  await audit(page);
  await d.getByRole('radio', { name: 'Yes, it is on' }).check();
  await d.getByRole('checkbox', { name: /I have read these instructions/ }).check();
  await d.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();
  await page.context().setOffline(true);
  await expect(page.getByRole('alertdialog', { name: 'Connection lost: quiz paused' })).toBeVisible();
  await audit(page);
  await page.context().setOffline(false);
}

test('pre-quiz checklist and the offline pause', async ({ page, request }) => {
  await checklistAndPause(page, 'A11y checklist quiz', request);
});

/** Camera proctoring: the checklist with the camera on (Chrome's fake camera, see playwright.config.ts), then the camera gate. */
test.describe('camera proctoring', () => {
  test.use({ permissions: ['camera'] });
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`checklist camera step and the camera gate (${colorScheme})`, async ({ page, request }) => {
      test.slow();
      await page.emulateMedia({ colorScheme });
      const title = `A11y camera ${colorScheme}`;
      const { c, asg } = await seedQuiz(request, title, { require_camera: true });
      await login(page, c.stuEmail);
      await page.locator('article', { has: page.getByRole('heading', { name: title }) }).getByRole('button', { name: 'Start', exact: true }).click();
      const d = page.getByRole('dialog', { name: /^Before you start/ });
      await d.getByRole('button', { name: 'Turn on the camera' }).click();
      await expect(d.getByText(/^Look at the screen/).first()).toBeVisible({ timeout: 60_000 });
      await audit(page);
      await d.getByRole('button', { name: 'Not now' }).click();

      // the gate: a resumed attempt whose camera stopped
      const t = await (await request.post('/api/v1/auth/login', { data: { privacy_accepted: true, email: c.stuEmail, password: PW } })).json();
      const st = await (await request.post(`/api/v1/me/assignments/${asg.id}/start`, { headers: { Authorization: `Bearer ${t.access_token}` }, data: { checklist_accepted: true, dnd_confirmed: true, camera_ready: true } })).json();
      await page.goto(`/play/${st.attempt_id}`);
      await expect(page.getByRole('heading', { name: 'First question?' })).toBeVisible();
      const gate = page.getByRole('dialog', { name: 'Camera needed' });
      await expect(gate).toBeHidden({ timeout: 60_000 });
      await audit(page); // the player with the camera thumbnail
      await page.evaluate(() => {
        const tracks = new Set(Array.from(document.querySelectorAll('video')).flatMap((v) => (v.srcObject as MediaStream | null)?.getVideoTracks() ?? []));
        for (const tr of tracks) tr.dispatchEvent(new Event('ended'));
      });
      await page.getByRole('button', { name: 'Return to the quiz' }).click();
      await expect(gate.getByRole('alert')).toBeVisible();
      await audit(page);
    });
  }
});


/** The same checks with the phone or laptop set to dark mode (colour contrast flips with the theme). */
test.describe('dark mode', () => {
  test.use({ colorScheme: 'dark' });

  test('landing page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Quizzes that play like a game/i })).toBeVisible();
    await audit(page);
  });

  test('pre-quiz checklist and the offline pause', async ({ page, request }) => {
    await checklistAndPause(page, 'A11y dark checklist quiz', request);
  });

  test('login, student home and join page', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await audit(page);
    await signIn(page, STUDENT, STUDENT_PW);
    await expect(page.getByRole('heading', { name: /Hi,/ })).toBeVisible();
    await audit(page);
    await page.goto('/join');
    await expect(page.getByRole('heading', { name: 'Join an activity' })).toBeVisible();
    await audit(page);
  });

  test('faculty home, library and reports', async ({ page }) => {
    await signIn(page, FACULTY, FACULTY_PW);
    await expect(page.getByRole('heading', { name: 'Recently assigned' })).toBeVisible();
    await audit(page);
    await page.goto('/faculty/library');
    await expect(page.getByRole('heading', { name: 'My library' })).toBeVisible();
    await audit(page);
    await page.goto('/faculty/reports');
    await expect(page.getByRole('heading', { name: 'Reports' })).toBeVisible();
    await audit(page);
    // an assignment report and its activity editor, if the demo faculty has one
    const report = page.locator('a[href^="/faculty/reports/"]').first();
    if (await report.count()) {
      await report.click();
      await expect(page.getByRole('tab', { name: 'Overview' }).or(page.getByRole('button', { name: 'Overview' }))).toBeVisible();
      await audit(page);
    }
    await page.goto('/faculty/library');
    const edit = page.getByRole('link', { name: /^Edit/ }).or(page.getByRole('button', { name: /^Edit$/ })).first();
    if (await edit.count()) {
      await edit.click();
      await expect(page.getByRole('button', { name: 'Preview' })).toBeVisible();
      await audit(page);
    }
  });

  test('admin pages', async ({ page }) => {
    await signIn(page, ADMIN, ADMIN_PW);
    await expect(page).not.toHaveURL(/\/login$/);
    for (const [path, name] of [
      ['/admin', 'Admin dashboard'],
      ['/admin/users', 'Users'],
      ['/admin/stats', 'Statistics'],
      ['/admin/sections', 'Sections'],
      ['/admin/imports', 'Imports'],
      ['/admin/audit', 'Audit log'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name, exact: true }).first()).toBeVisible();
      await audit(page);
    }
  });
});

/** Protected questions: the checklist's device note and the player with letter tiles. */
for (const colorScheme of ['light', 'dark'] as const) {
  test(`protected questions: checklist and player (${colorScheme})`, async ({ page, request }) => {
    await page.emulateMedia({ colorScheme });
    const title = `A11y protected ${colorScheme}`;
    const { c, asg } = await seedQuiz(request, title, { protect_questions: true });
    await login(page, c.stuEmail);
    await page.locator('article', { has: page.getByRole('heading', { name: title }) }).getByRole('button', { name: 'Start', exact: true }).click();
    const d = page.getByRole('dialog', { name: /^Before you start/ });
    await expect(d.getByText(/basic protection|hides the questions/)).toBeVisible();
    await audit(page);
    await d.getByRole('button', { name: 'Not now' }).click();

    const t = await (await request.post('/api/v1/auth/login', { data: { privacy_accepted: true, email: c.stuEmail, password: PW } })).json();
    const st = await (await request.post(`/api/v1/me/assignments/${asg.id}/start`, { headers: { Authorization: `Bearer ${t.access_token}` }, data: { checklist_accepted: true, dnd_confirmed: true } })).json();
    await page.goto(`/play/${st.attempt_id}`);
    await expect(page.locator('[data-protection="software"], [data-protection="fallback"]')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: /^Answer A/ })).toBeVisible();
    await audit(page);
  });
}
