import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { configCompare, ownerSteps, watchedRepos, watcherCommand, watcherShortcuts } from './cedarloom.ts';
import type { Exec, Executed } from './command-runner.ts';

const recorded = (name: string): string => readFileSync(new URL(`fixtures/${name}`, import.meta.url), 'utf8');
const printed = (stdout: string, exitCode = 0): Executed => ({ exitCode, stdout, stderr: '' });

// A cedarloom and a gh that answer each command line from `answers`, and record the lines they ran.
const fake = (answers: Record<string, Executed | null>) => {
  const ran: string[] = [];
  const exec: Exec = async (command, args) => {
    const line = [command, ...args].join(' ');
    ran.push(line);
    const answer = answers[line];
    if (answer === undefined) throw new Error(`not recorded: ${line}`);
    return answer;
  };
  return { exec, ran };
};

const NEEDS_OWNER =
  'gh search prs --label needs-owner --state open --author @me --json repository,number,title,url --limit 100';

describe('the cedarloom reads', () => {
  it('gives the rows of cedarloom config compare', async () => {
    const { exec } = fake({ 'cedarloom config compare': printed(recorded('config-compare.json')) });
    const compared = await configCompare(exec);
    expect(compared.ok && compared.value.rows.map(({ key, state, fix }) => [key, state, fix])).toEqual([
      ['version', 'match', undefined],
      ['features.monitor', 'differs', 'cedarloom config set features.monitor false'],
      ['installed', 'missing', 'opencode plugin add cedarloom'],
    ]);
  });

  it('gives the steps of a todo that exits 1 after a warning', async () => {
    const { exec } = fake({ 'cedarloom todo --json': printed(recorded('todo.json'), 1) });
    const steps = await ownerSteps(exec);
    expect(steps.ok && steps.value.steps.map(({ target, command, page }) => [target, command?.[0], page])).toEqual([
      ['acme/site#12', 'gh', undefined],
      ['acme/docs#7', undefined, 'https://github.com/acme/docs/pull/7'],
    ]);
  });

  it('names the repositories of the ruleset checks of cedarloom doctor', async () => {
    const { exec } = fake({ 'cedarloom doctor --json': printed(recorded('doctor.json'), 1) });
    expect(await watchedRepos(exec)).toEqual({ ok: true, value: { repos: ['acme/site', 'acme/docs'] } });
  });

  it('gives the watcher texts and the needs-owner pull requests', async () => {
    const { exec } = fake({
      'cedarloom status': printed('watcher: running, process 4\n'),
      'cedarloom logs -n 20': printed('no watcher log yet: /state/watcher.log\n'),
      'cedarloom list': printed('no workers\n'),
      [NEEDS_OWNER]: printed(recorded('gh-needs-owner.json')),
    });
    expect(await watcherShortcuts(exec)).toEqual({
      ok: true,
      value: {
        status: 'watcher: running, process 4\n',
        logs: 'no watcher log yet: /state/watcher.log\n',
        list: 'no workers\n',
        pullRequests: [
          {
            repo: 'acme/docs',
            number: 7,
            title: 'feat: add the search page',
            url: 'https://github.com/acme/docs/pull/7',
          },
        ],
      },
    });
  });
});

describe('the refusals', () => {
  it('names a command that is not installed', async () => {
    const { exec } = fake({ 'cedarloom config compare': null });
    expect(await configCompare(exec)).toEqual({
      ok: false,
      refusal: { code: 'command.missing', params: { command: 'cedarloom' } },
    });
  });

  it('names the exit code of a command that printed no document', async () => {
    const { exec } = fake({ 'cedarloom todo --json': printed('', 1) });
    expect(await ownerSteps(exec)).toEqual({
      ok: false,
      refusal: { code: 'command.failed', params: { command: 'cedarloom todo --json', exitCode: 1 } },
    });
  });

  it('refuses a document of another shape', async () => {
    const { exec } = fake({ 'cedarloom config compare': printed('{"rows": [{"host": "codex"}]}') });
    expect(await configCompare(exec)).toEqual({
      ok: false,
      refusal: { code: 'command.unreadable', params: { command: 'cedarloom config compare' } },
    });
  });

  it('refuses the shortcuts when gh is not installed', async () => {
    const { exec } = fake({
      'cedarloom status': printed(''),
      'cedarloom logs -n 20': printed(''),
      'cedarloom list': printed(''),
      [NEEDS_OWNER]: null,
    });
    expect(await watcherShortcuts(exec)).toEqual({
      ok: false,
      refusal: { code: 'command.missing', params: { command: 'gh' } },
    });
  });
});

describe('the watcher commands', () => {
  it('pauses a repository and gives what the command printed', async () => {
    const { exec, ran } = fake({ 'cedarloom pause acme/site': printed('paused acme/site\n') });
    expect(await watcherCommand(exec, ['pause', 'acme/site'])).toEqual({ ok: true, value: 'paused acme/site\n' });
    expect(ran).toEqual(['cedarloom pause acme/site']);
  });

  it('refuses a poll that fails', async () => {
    const { exec } = fake({ 'cedarloom poll': printed('', 1) });
    expect(await watcherCommand(exec, ['poll'])).toEqual({
      ok: false,
      refusal: { code: 'command.failed', params: { command: 'cedarloom poll', exitCode: 1 } },
    });
  });
});
