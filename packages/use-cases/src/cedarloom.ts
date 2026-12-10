import { ConfigCompare, OwnerSteps, RepoName, type WatchedRepos, type WatcherShortcuts } from '@cedarloom/core';
import { z } from 'zod';
import type { Exec } from './command-runner.ts';
import type { Opened } from './store.ts';

type Command = Parameters<Exec>[0];

// What a command printed on stdout and stderr, or why it did not run to exit code 0.
const printed = async (exec: Exec, command: Command, args: readonly string[]): Promise<Opened<string>> => {
  const done = await exec(command, args);
  if (done === null) return { ok: false, refusal: { code: 'command.missing', params: { command } } };
  if (done.exitCode !== 0) {
    const params = { command: [command, ...args].join(' '), exitCode: done.exitCode };
    return { ok: false, refusal: { code: 'command.failed', params } };
  }
  return { ok: true, value: `${done.stdout}${done.stderr}` };
};

const parsedJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
};

// The document a command printed on stdout; doctor and todo exit 1 with a whole document after a failed check.
const document = async <T>(
  exec: Exec,
  command: Command,
  args: readonly string[],
  schema: z.ZodType<T>,
): Promise<Opened<T>> => {
  const done = await exec(command, args);
  if (done === null) return { ok: false, refusal: { code: 'command.missing', params: { command } } };
  const parsed = schema.safeParse(parsedJson(done.stdout));
  if (parsed.success) return { ok: true, value: parsed.data };
  const name = [command, ...args].join(' ');
  return done.exitCode === 0
    ? { ok: false, refusal: { code: 'command.unreadable', params: { command: name } } }
    : { ok: false, refusal: { code: 'command.failed', params: { command: name, exitCode: done.exitCode } } };
};

/** Each host's config against CedarLoom's suggestions, from `cedarloom config compare`. */
export const configCompare = (exec: Exec): Promise<Opened<ConfigCompare>> =>
  document(exec, 'cedarloom', ['config', 'compare'], ConfigCompare);

/** The steps only the owner can take, from `cedarloom todo --json`. */
export const ownerSteps = (exec: Exec): Promise<Opened<OwnerSteps>> =>
  document(exec, 'cedarloom', ['todo', '--json'], OwnerSteps);

const DoctorChecks = z.object({ checks: z.array(z.object({ id: z.string() })) });

/** The repositories the machine config names: doctor checks a ruleset in each, as `ruleset:<owner/repo>`. */
export const watchedRepos = async (exec: Exec): Promise<Opened<WatchedRepos>> => {
  const doctor = await document(exec, 'cedarloom', ['doctor', '--json'], DoctorChecks);
  if (!doctor.ok) return doctor;
  const repos = doctor.value.checks.flatMap(({ id }) => {
    const repo = id.startsWith('ruleset:') ? id.slice('ruleset:'.length) : '';
    return RepoName.safeParse(repo).success ? [repo] : [];
  });
  return { ok: true, value: { repos } };
};

const NEEDS_OWNER = ['search', 'prs', '--label', 'needs-owner', '--state', 'open', '--author', '@me'];
const SearchedPulls = z.array(
  z.object({
    repository: z.object({ nameWithOwner: RepoName }),
    number: z.number().int(),
    title: z.string(),
    url: z.url({ protocol: /^https$/ }),
  }),
);

/** The watcher's status, its last 20 log lines, `cedarloom list`, and the owner's open pull requests labelled needs-owner. */
export const watcherShortcuts = async (exec: Exec): Promise<Opened<WatcherShortcuts>> => {
  const [status, logs, list, pulls] = await Promise.all([
    printed(exec, 'cedarloom', ['status']),
    printed(exec, 'cedarloom', ['logs', '-n', '20']),
    printed(exec, 'cedarloom', ['list']),
    document(exec, 'gh', [...NEEDS_OWNER, '--json', 'repository,number,title,url', '--limit', '100'], SearchedPulls),
  ]);
  if (!status.ok) return status;
  if (!logs.ok) return logs;
  if (!list.ok) return list;
  if (!pulls.ok) return pulls;
  const pullRequests = pulls.value.map(({ repository, number, title, url }) => ({
    repo: repository.nameWithOwner,
    number,
    title,
    url,
  }));
  return { ok: true, value: { status: status.value, logs: logs.value, list: list.value, pullRequests } };
};

/** Wakes the watcher for a poll now, or pauses or resumes a watched repository; each changes only the local watcher. */
export const watcherCommand = (
  exec: Exec,
  command: readonly ['poll'] | readonly ['pause' | 'resume', string],
): Promise<Opened<string>> => printed(exec, 'cedarloom', command);
