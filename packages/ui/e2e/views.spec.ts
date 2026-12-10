import { type ChildProcessByStdio, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

// The built UI, served by cedarloom-app from packages/app/dist/ui (`pnpm run build`), in an empty project.
let root: string | undefined;
let server: ChildProcessByStdio<null, Readable, null> | undefined;
let url: string;

test.beforeAll(async () => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'cedarloom-ui-')));
  mkdirSync(join(root, '.git'));
  const bin = fileURLToPath(new URL('../../app/bin/cedarloom-app.js', import.meta.url));
  server = spawn(process.execPath, [bin, '--no-open', '--json', '--port', '0'], {
    cwd: root,
    env: { ...process.env, CEDARLOOM_STATE_DIR: join(root, '.state') },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  // A server that exits before its first line fails the run instead of leaving it waiting.
  const [line] = await Promise.race([
    once(createInterface({ input: server.stdout }), 'line'),
    once(server, 'exit').then(([code]) => Promise.reject(new Error(`cedarloom-app exited with ${code}`))),
  ]);
  url = JSON.parse(String(line)).result.url;
});

// beforeAll may have failed before the spawn, or the server may have exited already.
test.afterAll(async () => {
  try {
    if (server?.exitCode === null && server.signalCode === null) {
      server.kill();
      await once(server, 'exit');
    }
  } finally {
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  }
});

const accessible = async (page: Page): Promise<void> => {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations).toEqual([]);
};

// The view at `path`, opened by URL, once its request is answered without an error.
const opened = async (page: Page, path: string, tab: string): Promise<void> => {
  await page.goto(new URL(path, url).href);
  await expect(page.getByRole('tab', { name: tab, selected: true })).toBeVisible();
  await expect(page.getByRole('tabpanel', { name: tab })).toBeVisible();
  await expect(page.getByRole('status')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
};

test('the token in the fragment opens the session, leaves the address and each view renders', async ({ page }) => {
  // The printed link pasted into a tab that already shows the page without a session.
  await page.goto(new URL('/', url).href);
  await expect(page.getByRole('alert')).toBeVisible();
  await page.goto(url);
  await expect(page.getByRole('tabpanel', { name: 'Doctor' }).getByRole('table')).toBeVisible();
  const plugin = 'https://cedarloom.github.io/cedarloom/';
  await expect(page.getByRole('link', { name: plugin })).toHaveAttribute('href', plugin);
  expect(page.url()).toBe(new URL('/', url).href);
  await accessible(page);
  await opened(page, '/runs', 'Runs');
  await accessible(page);
  await opened(page, '/', 'Doctor');
  // A tab changes the URL, and Back returns to the view before it.
  await page.getByRole('tab', { name: 'Runs' }).click();
  await expect(page).toHaveURL(new URL('/runs', url).href);
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Doctor', selected: true })).toBeVisible();
  // The printed link opened again: its token is spent, the cookie of the first opening holds.
  const again = await page.context().newPage();
  await again.goto(url);
  await expect(again.getByRole('tabpanel', { name: 'Doctor' }).getByRole('table')).toBeVisible();
});

test.describe('with a browser that prefers German', () => {
  test.use({ locale: 'de-DE' });

  test('the page and the refusal of the server speak German', async ({ page }) => {
    await page.goto(new URL('/', url).href);
    await expect(page.getByRole('alert')).toContainText('Keine gültige Sitzung.');
    await expect(page.locator('html')).toHaveAttribute('lang', 'de');
    await accessible(page);
  });
});

test('without the token the session is refused and no view renders', async ({ page }) => {
  await page.goto(new URL('/', url).href);
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('tab')).toHaveCount(0);
  await accessible(page);
});

const r1 = {
  id: 'r1',
  kind: 'apply',
  action: 'workflow.new',
  subject: 'notes',
  status: 'done',
  startedAt: '2026-11-19T06:00:00.000Z',
  endedAt: '2026-11-19T06:00:00.000Z',
  undoes: null,
  undoneBy: null,
};
const HASH = 'a'.repeat(64);
const created = { kind: 'create', path: '.claude/notes.md', beforeHash: null, afterHash: HASH };
const steps = [{ ...created, status: 'done', entries: null, mode: null, madeFolders: 0 }];
const deleted = {
  kind: 'delete',
  path: '.claude/notes.md',
  beforeHash: HASH,
  afterHash: null,
  before: 'notes',
  after: null,
};
const preview = {
  planHash: HASH,
  plan: { planHash: HASH, operations: [deleted], skipped: [] },
  refusals: [],
  findings: [],
};
// A line longer than the view, so the diff block scrolls.
const diff = {
  steps: [
    {
      path: '.claude/notes.md',
      diff: `--- /dev/null\n+++ b/.claude/notes.md\n@@ -0,0 +1,1 @@\n+notes ${'n'.repeat(400)}\n`,
    },
    { path: '.claude/.credentials.json', withheld: 'credentials' },
  ],
};
const start = (number: number, title: string, source: string, held: string | null = null) => ({
  class: source === 'follow-up' ? 'follow-up' : 'ready',
  source,
  repo: 'acme/app',
  number,
  title,
  priority: 'normal',
  held,
});
const overview = {
  since: '2026-11-18T06:00:00Z',
  health: {
    running: true,
    pid: 4242,
    polled: '2026-11-19T05:58:00.000Z',
    ended: null,
    runtime: 'plain',
    maxWorkers: 'auto',
  },
  inProgress: [
    {
      kind: 'coordinator',
      repo: 'acme/app',
      numbers: [12, 13],
      titles: ['Add the export', 'Fix the import'],
      runtime: 'plain',
      started: '2026-11-19T05:40:00.000Z',
      status: 'running',
    },
  ],
  pullRequests: [
    {
      repo: 'acme/app',
      number: 20,
      title: 'Add the export',
      url: 'https://github.com/acme/app/pull/20',
      checks: 'pending',
      mergeState: 'blocked',
      watcher: 'skip: its follow-up worker runs',
      needsOwner: null,
    },
  ],
  merged: [
    {
      repo: 'acme/site',
      number: 7,
      title: 'Fix the footer',
      url: 'https://github.com/acme/site/pull/7',
      mergedAt: '2026-11-19T04:00:00Z',
    },
  ],
  held: [{ at: 'acme/app#14', time: '2026-11-19T05:50:00.000Z', reason: 'not picked: blocked by acme/app#12' }],
  next: [start(20, 'Add the export', 'follow-up')],
  warnings: ['note: the newest 100 of 140 merged pull requests of the gh login read'],
};
const queue = {
  starts: [
    start(20, 'Add the export', 'follow-up'),
    start(14, 'Sort the list', 'queue'),
    start(15, 'Name the files', 'queue', 'not picked: it waits for room under the worker cap, behind acme/app#14'),
  ],
  unreached: ['acme/site#3'],
  warnings: [],
};
const doctor = {
  checks: [
    { id: 'gh', status: 'pass', text: 'gh: logged in' },
    { id: 'disk', status: 'fail', text: 'free disk 12 GiB, at or below the floor of 20 GiB' },
    { id: 'cswap', status: 'skipped', text: 'cswap: not on the PATH' },
  ],
  warnings: [],
};
const todo = {
  steps: [
    {
      kind: 'merge',
      target: 'acme/app#20',
      reason: 'green and clean, with needs-owner',
      command: ['gh', 'pr', 'merge', '20', '--repo', 'acme/app'],
    },
    {
      kind: 'needs-owner',
      target: 'acme/site#8',
      reason: 'a conflict',
      page: 'https://github.com/acme/site/pull/8',
    },
  ],
  warnings: [],
};
type Answers = Record<string, (() => [number, unknown] | Promise<[number, unknown]>) | undefined>;

// The view at `path`, by default Runs, with the API answered by `answers`, by method and path: no recorded run and no
// cedarloom command is needed. An unlisted request fails as one the server never answered.
const viewWith = async (page: Page, answers: Answers, path = '/runs'): Promise<void> => {
  const all: Answers = {
    'GET /api/session': () => [200, { csrf: 'csrf' }],
    'GET /api/runs': () => [200, { runs: [r1] }],
    'GET /api/runs/r1': () => [200, { ...r1, planHash: HASH, operations: steps, generatedFrom: [] }],
    'GET /api/runs/r1/undo': () => [200, preview],
    'GET /api/runs/r1/diff': () => [200, diff],
    'GET /api/cedarloom/overview': () => [200, overview],
    'GET /api/cedarloom/queue': () => [200, queue],
    'GET /api/cedarloom/doctor': () => [200, doctor],
    'GET /api/cedarloom/todo': () => [200, todo],
    ...answers,
  };
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const answer = all[`${request.method()} ${new URL(request.url()).pathname}`];
    if (answer === undefined) return route.abort();
    const [status, json] = await answer();
    return route.fulfill({ status, json });
  });
  await page.goto(new URL(path, url).href);
};

test('the Runs view previews the undo of a run, applies it and shows its findings', async ({ page }) => {
  const recovered = { code: 'apply.recovered', severity: 'info', params: { run: 'x', path: '.claude/other.md' } };
  const undone = { ...r1, id: 'u1', kind: 'undo', action: 'undo', subject: 'r1', undoes: 'r1' };
  let sent: unknown;
  await viewWith(page, {
    'POST /api/runs/r1/undo': () => [200, { run: undone, findings: [recovered] }],
  });
  page.on('request', (request) => {
    if (request.method() === 'POST') sent = request.postDataJSON();
  });
  await page.getByRole('link', { name: 'r1' }).click();
  await expect(page.getByRole('table')).toHaveCount(2);
  await accessible(page);
  await page.getByRole('button', { name: 'Undo this run' }).click();
  await expect(page.locator(':focus')).toContainText('u1');
  await expect(page.getByRole('listitem')).toContainText('.claude/other.md');
  expect(sent).toEqual({ planHash: HASH });
  await accessible(page);
});

test('the Runs view shows the diff of each step and withholds a credentials file', async ({ page }) => {
  await viewWith(page, {});
  await page.getByRole('link', { name: 'r1' }).click();
  await expect(page.getByRole('heading', { name: '0 .claude/notes.md' })).toBeVisible();
  await expect(page.getByText('+notes', { exact: false })).toBeVisible();
  await expect(page.getByText('This file holds credentials: its text is never shown.')).toBeVisible();
  await accessible(page);
});

test("a failed step's 500 shows the run it recorded in an alert that takes the focus", async ({ page }) => {
  await viewWith(page, { 'POST /api/runs/r1/undo': () => [500, { code: 'api.internal', params: {}, run: 'u1' }] });
  await page.getByRole('link', { name: 'r1' }).click();
  await page.getByRole('button', { name: 'Undo this run' }).click();
  await expect(page.getByRole('alert')).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('u1');
});

test('a run that is gone shows an alert that takes the focus', async ({ page }) => {
  await viewWith(page, { 'GET /api/runs/r1': () => [404, { code: 'run.not-found', params: { run: 'r1' } }] });
  await page.getByRole('link', { name: 'r1' }).click();
  await expect(page.getByRole('alert')).toBeFocused();
});

test('All runs that fails shows an alert that takes the focus', async ({ page }) => {
  let listed = 0;
  await viewWith(page, {
    'GET /api/runs': () =>
      listed++ === 0 ? [200, { runs: [r1] }] : [500, { code: 'store.unreadable', params: { path: 'runs.sqlite' } }],
  });
  await page.getByRole('link', { name: 'r1' }).click();
  await page.getByRole('link', { name: 'All runs' }).click();
  await expect(page.getByRole('alert')).toBeFocused();
});

test('a run opened by URL stays on reload, and its list link focuses the run it left', async ({ page }) => {
  await viewWith(page, {}, '/runs/r1');
  await expect(page.getByRole('tab', { name: 'Runs', selected: true })).toBeVisible();
  await expect(page.getByRole('table')).toHaveCount(2);
  await accessible(page);
  await page.reload();
  await expect(page.getByRole('table')).toHaveCount(2);
  await page.getByRole('link', { name: 'All runs' }).click();
  await expect(page.getByRole('link', { name: 'r1' })).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(new URL('/runs/r1', url).href);
  await expect(page.getByRole('table')).toHaveCount(2);
});

test('browser Back from a run focuses the link of the run it left', async ({ page }) => {
  await viewWith(page, {});
  await page.getByRole('link', { name: 'r1' }).click();
  await expect(page.getByRole('table')).toHaveCount(2);
  await page.goBack();
  await expect(page.getByRole('link', { name: 'r1' })).toBeFocused();
});

// The page in a color scheme passes axe and matches its screenshot (compared in CI only).
const inScheme = async (page: Page, name: string, colorScheme: 'light' | 'dark'): Promise<void> => {
  await page.emulateMedia({ colorScheme });
  // The brand tokens follow the media query at once, Mantine's own colors once its listener sets the scheme.
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', colorScheme);
  await accessible(page);
  // Soft: one run renders every missing or changed screenshot, light and dark.
  await expect.soft(page).toHaveScreenshot(`${name}-${colorScheme}.png`, { fullPage: true });
};
const inBothSchemes = async (page: Page, name: string): Promise<void> => {
  await inScheme(page, name, 'light');
  await inScheme(page, name, 'dark');
};

test('the Overview view shows the watcher and keeps it while it asks again a minute later', async ({ page }) => {
  await page.clock.install();
  let asked = 0;
  const again = Promise.withResolvers<void>();
  const stopped = { ...overview, health: { ...overview.health, running: false, pid: null } };
  await viewWith(
    page,
    {
      'GET /api/cedarloom/overview': async () => [
        200,
        asked++ === 0 ? overview : await again.promise.then(() => stopped),
      ],
    },
    '/overview',
  );
  const panel = page.getByRole('tabpanel', { name: 'Overview' });
  await expect(panel).toContainText('The watcher runs as process 4242.');
  await expect(panel.getByRole('note')).toContainText('the newest 100 of 140 merged pull requests');
  await expect(panel.getByRole('link', { name: 'acme/app#20' })).toHaveAttribute(
    'href',
    'https://github.com/acme/app/pull/20',
  );
  await expect(panel).toContainText('not picked: blocked by acme/app#12');
  await inBothSchemes(page, 'overview');
  await page.clock.runFor(60_000);
  await expect.poll(() => asked).toBe(2);
  // While the second answer is open, the first stays and no loader shows.
  await expect(panel).toContainText('The watcher runs as process 4242.');
  await expect(page.getByRole('status')).toHaveCount(0);
  again.resolve();
  await expect(panel).toContainText('The watcher does not run.');
});

test('the Queue view moves local entries to the top or the bottom with the queue command', async ({ page }) => {
  const sent: unknown[] = [];
  const reordered = { ...queue, unreached: [] };
  await viewWith(page, { 'POST /api/cedarloom/queue/move': () => [200, reordered] }, '/queue');
  page.on('request', (request) => {
    if (request.method() === 'POST') sent.push(request.postDataJSON());
  });
  const panel = page.getByRole('tabpanel', { name: 'Queue' });
  await expect(panel.getByRole('table')).toHaveCount(2);
  // The local queue as shown: acme/app#14, acme/app#15, then acme/site#3, which the last poll did not reach.
  await expect(panel.getByRole('button', { name: 'To top: acme/app#14' })).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'To bottom: acme/site#3' })).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'To top: acme/app#20' })).toHaveCount(0);
  await inBothSchemes(page, 'queue');
  await panel.getByRole('button', { name: 'To top: acme/site#3' }).click();
  await expect(page.locator(':focus')).toHaveText(
    "acme/site#3 moves to the top of your queue. The start order shows this after the watcher's next poll.",
  );
  await expect(panel.getByRole('table')).toHaveCount(1);
  await panel.getByRole('button', { name: 'To bottom: acme/app#14' }).click();
  await expect(page.locator(':focus')).toContainText('acme/app#14 moves to the bottom of your queue.');
  expect(sent).toEqual([
    { issue: 'acme/site#3', to: 'top' },
    { issue: 'acme/app#14', to: 'bottom' },
  ]);
});

test('the Owner steps view lists each command and page without running them', async ({ page }) => {
  await viewWith(page, {}, '/steps');
  const panel = page.getByRole('tabpanel', { name: 'Owner steps' });
  await expect(panel).toContainText('gh pr merge 20 --repo acme/app');
  await expect(panel.getByRole('link', { name: 'https://github.com/acme/site/pull/8' })).toBeVisible();
  await expect(panel.getByRole('button')).toHaveCount(0);
  await inBothSchemes(page, 'steps');
});

test('the Setup view shows the checks of cedarloom doctor', async ({ page }) => {
  await viewWith(page, {}, '/setup');
  const panel = page.getByRole('tabpanel', { name: 'Setup' });
  await expect(panel.getByRole('row', { name: /disk Failed/ })).toBeVisible();
  await expect(panel).toContainText('cswap: not on the PATH');
  await inBothSchemes(page, 'setup');
});

test('a missing cedarloom command shows how to install it', async ({ page }) => {
  await viewWith(
    page,
    { 'GET /api/cedarloom/doctor': () => [503, { code: 'cedarloom.missing', params: {} }] },
    '/setup',
  );
  await expect(page.getByRole('alert')).toContainText('npm install --global @cedarloom/cli');
});
