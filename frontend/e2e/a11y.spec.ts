import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { ADMIN, ADMIN_PW, ok, PW, seedClass } from './helpers';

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

test('quiz player option tiles', async ({ page, request }) => {
  const c = await seedClass(request);
  const t = await ok<{ access_token: string }>(await request.post('/api/v1/auth/login', { data: { privacy_accepted: true, email: c.facEmail, password: PW } }));
  const H = { Authorization: `Bearer ${t.access_token}` };
  const act = await ok<{ id: string }>(await request.post('/api/v1/activities', { headers: H, data: { title: `A11y ${c.tag}`, kind: 'quiz', section_ids: [c.sectionId] } }));
  await ok(
    await request.post(`/api/v1/activities/${act.id}/questions`, {
      headers: H,
      data: { type: 'mcq', stem: 'Pick one option', marks: 1, options: [{ text: 'First option' }, { text: 'Second option', correct: true }] },
    }),
  );
  await ok(await request.post(`/api/v1/activities/${act.id}/assign`, { headers: H, data: { section_ids: [c.sectionId], require_fullscreen: false } }));
  await signIn(page, c.stuEmail, PW);
  await page.locator('article', { has: page.getByRole('heading', { name: `A11y ${c.tag}` }) }).getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Option 1: First option' })).toBeVisible();
  await audit(page);
});

/** The same checks with the phone or laptop set to dark mode (colour contrast flips with the theme). */
test.describe('dark mode', () => {
  test.use({ colorScheme: 'dark' });

  test('landing page', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Quizzes that play like a game/i })).toBeVisible();
    await audit(page);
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
