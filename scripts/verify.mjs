/**
 * End-to-end smoke test against a running `npm run preview`.
 *
 *   npm run build && npm run preview &      # serves http://localhost:4173
 *   npm run verify                          # exits non-zero on any console/page error
 *
 * Walks both suites and all four views, filters to failed cases, opens the diff
 * inspector and writes docs/screenshot.png at 1440x900.
 */
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const url = process.argv[2] ?? 'http://localhost:4173/';

/** Use a Playwright-managed Chromium if one is cached, otherwise fall back to installed Chrome. */
function cachedChromium() {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(process.env.LOCALAPPDATA ?? '', 'ms-playwright'), join(homedir(), '.cache', 'ms-playwright'), join(homedir(), 'Library', 'Caches', 'ms-playwright')];
  for (const root of roots) {
    if (!root || !existsSync(root)) continue;
    for (const dir of readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
      for (const rel of ['chrome-win/chrome.exe', 'chrome-win64/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        const exe = join(root, dir, rel);
        if (existsSync(exe)) return exe;
      }
    }
  }
  return null;
}

const exe = cachedChromium();
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

const problems = [];
page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
page.on('requestfailed', (r) => problems.push(`requestfailed: ${r.url()}`));

const step = async (name, fn) => {
  await fn();
  console.log(`✓ ${name}`);
};
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

try {
  await step('loads the overview for suite A', async () => {
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.getByText('Pass rate by commit').waitFor();
    await page.getByText('Commit-over-commit regression deltas').waitFor();
  });

  for (const suite of ['claim-extraction', 'legal-time-entry']) {
    await step(`switches to ${suite} and renders every view`, async () => {
      await page.locator(`[data-suite="${suite}"]`).click();
      await page.locator('[data-tab="overview"]').click();
      await page.getByText('Pass rate by commit').waitFor();
      await page.locator('[data-tab="matrix"]').click();
      await page.getByText('Failure-mode taxonomy').waitFor();
      await page.locator('[data-tab="byok"]').click();
      await page.getByText('Your key stays in this browser tab.').waitFor();
      expect(await page.getByRole('button', { name: 'Paste a key to run' }).isDisabled(), 'BYOK run button should be disabled without a key');
      await page.locator('[data-tab="cases"]').click();
      expect((await page.locator('tr[data-case]').count()) === 30, `${suite}: expected 30 cases in the inspector`);
    });
  }

  await step('captures docs/overview.png and docs/matrix.png', async () => {
    mkdirSync('docs', { recursive: true });
    await page.locator('[data-tab="overview"]').click();
    await page.getByText('Pass rate by commit').waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'docs/overview.png' });
    await page.locator('[data-tab="matrix"]').click();
    await page.getByText('Failure-mode taxonomy').waitFor();
    await page.waitForTimeout(300);
    await page.screenshot({ path: 'docs/matrix.png' });
    await page.locator('[data-tab="cases"]').click();
  });

  await step('filters to failed cases on the regressed commit', async () => {
    await page.getByRole('button', { name: /9d07a51/ }).click();
    await page.getByRole('button', { name: 'Failed', exact: true }).click();
    const n = await page.locator('tr[data-case]').count();
    expect(n > 0 && n < 30, `expected a strict subset of failed cases, got ${n}`);
    expect((await page.locator('tr[data-case]').filter({ hasText: '✓ Pass' }).filter({ hasNotText: '✗ Fail' }).count()) === 0, 'a fully passing row survived the Failed filter');
    await page.locator('[data-filter="regressions"]').check();
    expect((await page.locator('tr[data-case]').count()) > 0, 'expected at least one regression on 9d07a51');
    expect((await page.locator('tr[data-case]').count()) === (await page.getByText('▼ Regressed').count()), 'every row should be marked Regressed');
    await page.locator('[data-filter="regressions"]').uncheck();
  });

  await step('opens the diff inspector', async () => {
    await page.locator('tr[data-case]').first().click();
    const drawer = page.getByTestId('diff-inspector');
    await drawer.waitFor();
    for (const label of ['Prompt / input', 'Expected rubric', 'Model A', 'Model B']) await drawer.getByText(label, { exact: true }).waitFor();
    expect((await drawer.getByText('Judge rationale').count()) === 2, 'expected a judge rationale for both outputs');
    await page.waitForTimeout(400);
  });

  await step('captures docs/screenshot.png at 1440x900', async () => {
    mkdirSync('docs', { recursive: true });
    await page.screenshot({ path: 'docs/screenshot.png' });
  });

  await step('closes the inspector with Escape', async () => {
    await page.keyboard.press('Escape');
    await page.getByTestId('diff-inspector').waitFor({ state: 'detached' });
  });
} catch (e) {
  problems.push(`step failed: ${e.message}`);
}

await browser.close();
if (problems.length) {
  console.error(`\n✗ ${problems.length} problem(s):\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log('\n✓ zero console errors, zero page errors, zero failed requests');
