import { Priority, type RunsState } from '@cedarloom/core';
import { z } from 'zod';
import { failed, type Output, parsedOutput, type Runner, runnerOf } from './process-output.ts';
import { type RepositoriesRequest, repositoriesOf } from './repositories.ts';
import { type Answer, stopped } from './workflows.ts';

type Project = RunsState['projects'][number];
type PullRequest = Project['pullRequests'][number];

const QUESTION_LABEL = 'cl:needs-human';
// An owner question, a held issue and a parked one wait whatever their start label.
const HELD = new Set([QUESTION_LABEL, 'cl:in-progress', 'cl:deferred']);
// A member or collaborator may have only the Read role, so each counts as trusted only with write access.
const ASSOCIATED = new Set(['MEMBER', 'COLLABORATOR']);
const WRITERS = new Set(['admin', 'write']);
const LOGIN = /^[A-Za-z0-9_-]+$/;
// The work issues an owner question holds back from the pick, one line each.
const NAMED_ISSUE = /^Issue: ([A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+)#([1-9]\d*)\r?$/gm;
const RED = new Set(['FAILURE', 'ERROR']);
const FAILING = new Set(['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']);
const WAITING = new Set(['PENDING', 'EXPECTED']);
const REVIEW = new Map<string, PullRequest['review']>([
  ['APPROVED', 'approved'],
  ['CHANGES_REQUESTED', 'changes-requested'],
  ['REVIEW_REQUIRED', 'review-required'],
]);

const Branch = z.object({
  data: z.object({
    repository: z.object({
      defaultBranchRef: z.object({
        name: z.string(),
        target: z.object({ statusCheckRollup: z.object({ state: z.string() }).nullable() }),
      }),
      policy: z.object({ text: z.string().nullable() }).nullable(),
    }),
  }),
});
// The fields of cedarloom.json that decide which issues the coordinator picks.
const Policy = z.object({
  startLabel: z.string().min(1).optional(),
  trustedAuthors: z.array(z.string()).optional(),
  issues: z.object({ labels: z.array(z.string().min(1)).min(1).optional() }).optional(),
});
type Policy = z.infer<typeof Policy>;
// gh api --paginate --slurp prints one array per page of the REST issues list.
const Issues = z.array(
  z.array(
    z.object({
      number: z.number().int().positive(),
      title: z.string(),
      html_url: z.string(),
      created_at: z.string(),
      labels: z.array(z.object({ name: z.string() })),
      user: z.object({ login: z.string() }).nullable(),
      author_association: z.string(),
      pull_request: z.unknown().optional(),
    }),
  ),
);
type Issue = z.infer<typeof Issues>[number][number];
const Branches = z.array(z.object({ headRefName: z.string(), state: z.string(), isCrossRepository: z.boolean() }));
const Questions = z.array(z.object({ author: z.object({ login: z.string() }).nullable(), body: z.string() }));
const Permission = z.object({ permission: z.string() });
const Check = z.object({
  status: z.string().optional(),
  conclusion: z.string().nullable().optional(),
  state: z.string().optional(),
});
const PullRequests = z.array(
  z.object({
    number: z.number().int().positive(),
    title: z.string(),
    url: z.string(),
    isDraft: z.boolean(),
    reviewDecision: z.string().nullable(),
    statusCheckRollup: z.array(Check).nullable(),
  }),
);
const Fields = z.object({
  data: z.object({
    repository: z.record(
      z.string(),
      z.object({
        number: z.number(),
        issueFieldValues: z.object({
          nodes: z.array(z.object({ name: z.string().optional(), field: z.object({ name: z.string() }).optional() })),
        }),
      }),
    ),
  }),
});

// A GraphQL query over one repository, as gh api graphql arguments.
const graphql = (repository: string, selection: string): string[] => {
  const [owner = '', name = ''] = repository.split('/');
  const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${selection} } }`;
  return ['api', 'graphql', '-f', `query=${query}`, '-f', `owner=${owner}`, '-f', `name=${name}`];
};

const FIELDS =
  'issueFieldValues(first: 50) { nodes { ... on IssueFieldSingleSelectValue { name field { ... on IssueFieldSingleSelect { name } } } } }';

const levelsOf = (fields: z.infer<typeof Fields>): Map<number, Priority> => {
  const found = new Map<number, Priority>();
  for (const { number, issueFieldValues } of Object.values(fields.data.repository)) {
    const value = issueFieldValues.nodes.find(({ field }) => field?.name.toLowerCase() === 'priority');
    const level = Priority.safeParse(value?.name?.toLowerCase());
    if (level.success) found.set(number, level.data);
  }
  return found;
};

// GitHub's Priority issue field of each numbered issue, read through GraphQL as REST issues carry no issue fields; an API
// without issue fields gives none, so the order stays oldest first.
const priorities = (run: Runner, repository: string, numbers: number[]): Output<Map<number, Priority>> => {
  if (numbers.length === 0) return { value: new Map() };
  const args = graphql(repository, numbers.map((n) => `i${n}: issue(number: ${n}) { number ${FIELDS} }`).join(' '));
  const ran = run.exec('gh', args);
  if (ran.status !== 0) {
    return /issueField/i.test(ran.stderr) ? { value: new Map() } : { refusal: failed('gh', args, ran) };
  }
  const parsed = parsedOutput(ran.stdout, Fields, 'gh api graphql');
  return 'refusal' in parsed ? parsed : { value: levelsOf(parsed.value) };
};

const rank = (priority: Priority | null): number =>
  priority === null ? Priority.options.length : Priority.options.indexOf(priority);

type Writes = (login: string | undefined) => Output<boolean>;

// Whether a login has write access to the repository (maintain reads as write); a failed lookup refuses, so nobody
// counts on a guess.
const writersOf = (run: Runner, repository: string): Writes => {
  const known = new Map<string, boolean>();
  return (login) => {
    if (login === undefined || !LOGIN.test(login)) return { value: false };
    const had = known.get(login);
    if (had !== undefined) return { value: had };
    const found = run.json('gh', ['api', `repos/${repository}/collaborators/${login}/permission`], Permission);
    if ('refusal' in found) return found;
    const writes = WRITERS.has(found.value.permission);
    known.set(login, writes);
    return { value: writes };
  };
};

// The issue numbers that an open owner question names in an Issue line; only a trusted asker's question holds, since
// anyone can open an issue that names one.
const heldOf = (run: Runner, repository: string, policy: Policy, writes: Writes): Output<Set<number>> => {
  const args = ['issue', 'list', '-R', repository, '--label', QUESTION_LABEL, '--state', 'open', '--limit', '1000'];
  const listed = run.json('gh', [...args, '--json', 'author,body'], Questions);
  if ('refusal' in listed) return listed;
  const held = new Set<number>();
  for (const { author, body } of listed.value) {
    const named = [...body.matchAll(NAMED_ISSUE)]
      .filter(([, name]) => name?.toLowerCase() === repository.toLowerCase())
      .map(([, , number]) => Number(number));
    if (named.length === 0) continue;
    const asks = trustedAsker(author?.login, policy, writes);
    if ('refusal' in asks) return asks;
    if (asks.value) for (const number of named) held.add(number);
  }
  return { value: held };
};

// A question's author is trusted as a trustedAuthors login or with write access; gh prints an App as app/<slug>, which
// trustedAuthors names as <slug>[bot].
const trustedAsker = (author: string | undefined, policy: Policy, writes: Writes): Output<boolean> => {
  const login = author?.replace(/^app\/(.+)$/, '$1[bot]');
  return login !== undefined && policy.trustedAuthors?.includes(login) === true ? { value: true } : writes(login);
};

// An issue's author is trusted as the repository owner, a trustedAuthors login, or a member or collaborator with write
// access.
const trustedAuthor = (issue: Issue, policy: Policy, writes: Writes): Output<boolean> => {
  if (issue.author_association === 'OWNER') return { value: true };
  if (issue.user !== null && policy.trustedAuthors?.includes(issue.user.login) === true) return { value: true };
  return ASSOCIATED.has(issue.author_association) ? writes(issue.user?.login) : { value: false };
};

// The head branches of the merged pull requests and of the open ones from the repository itself: anyone can open one
// from a fork.
const branchesOf = (run: Runner, repository: string): Output<string[]> => {
  const args = ['pr', 'list', '-R', repository, '--state', 'all', '--limit', '1000'];
  const pulls = run.json('gh', [...args, '--json', 'headRefName,state,isCrossRepository'], Branches);
  if ('refusal' in pulls) return pulls;
  return {
    value: pulls.value
      .filter(({ state, isCrossRepository }) => state === 'MERGED' || (state === 'OPEN' && !isCrossRepository))
      .map(({ headRefName }) => headRefName),
  };
};

// The issues the coordinator may pick, as its precheck filters them: open, with the start label and every issues.labels
// entry, no held label, named by no open owner question, no merged pull request or open one from the repository with a
// <type>/<number>-<slug> branch, and written by a trusted author.
const pickableOf = (run: Runner, repository: string, policy: Policy): Output<Issue[]> => {
  if (policy.startLabel === undefined) return { value: [] };
  const labels = [policy.startLabel, ...(policy.issues?.labels ?? [])];
  const query = `state=open&per_page=100&labels=${labels.map(encodeURIComponent).join(',')}`;
  const listed = run.json('gh', ['api', '--paginate', '--slurp', `repos/${repository}/issues?${query}`], Issues);
  if ('refusal' in listed) return listed;
  const branches = branchesOf(run, repository);
  if ('refusal' in branches) return branches;
  const writes = writersOf(run, repository);
  const held = heldOf(run, repository, policy, writes);
  if ('refusal' in held) return held;
  // GitHub compares label names without case.
  const names = (issue: Issue) => issue.labels.map(({ name }) => name.toLowerCase());
  const candidates = listed.value
    .flat()
    .filter(
      (issue) =>
        issue.pull_request === undefined &&
        labels.every((label) => names(issue).includes(label.toLowerCase())) &&
        !names(issue).some((name) => HELD.has(name)) &&
        !held.value.has(issue.number) &&
        !branches.value.some((branch) => branch.includes(`/${issue.number}-`)),
    );
  const pickable: Issue[] = [];
  for (const issue of candidates) {
    const trusted = trustedAuthor(issue, policy, writes);
    if ('refusal' in trusted) return trusted;
    if (trusted.value) pickable.push(issue);
  }
  return { value: pickable };
};

// The issues the coordinator may pick, in pick order: by Priority, then oldest first.
const readyOf = (run: Runner, repository: string, policy: Policy): Output<Project['ready']> => {
  const startable = pickableOf(run, repository, policy);
  if ('refusal' in startable) return startable;
  const levels = priorities(
    run,
    repository,
    startable.value.map(({ number }) => number),
  );
  if ('refusal' in levels) return levels;
  const ordered = startable.value
    .map((issue) => ({ issue, priority: levels.value.get(issue.number) ?? null, at: Date.parse(issue.created_at) }))
    .toSorted((a, b) => rank(a.priority) - rank(b.priority) || a.at - b.at);
  return {
    value: ordered.map(({ issue: { number, title, html_url: url }, priority }) => ({ number, title, url, priority })),
  };
};

// cedarloom.json on the default branch; without one, the defaults name no start label, so nothing is ready.
const policyOf = (repository: string, file: { text: string | null } | null): Output<Policy> => {
  if (file === null) return { value: {} };
  const invalid: Output<never> = { refusal: { code: 'policy.invalid', params: { repository } } };
  if (file.text === null) return invalid;
  let value: unknown;
  try {
    value = JSON.parse(file.text);
  } catch {
    return invalid;
  }
  const parsed = Policy.safeParse(value);
  return parsed.success ? { value: parsed.data } : invalid;
};

const checksOf = (checks: z.infer<typeof Check>[]): PullRequest['checks'] => {
  if (checks.length === 0) return 'none';
  if (checks.some(({ conclusion, state }) => FAILING.has(conclusion ?? state ?? ''))) return 'failing';
  const waiting = checks.some(
    ({ status, state }) => (status !== undefined && status !== 'COMPLETED') || WAITING.has(state ?? ''),
  );
  return waiting ? 'pending' : 'passing';
};

const pullRequestsOf = (run: Runner, repository: string): Output<PullRequest[]> => {
  const args = ['pr', 'list', '-R', repository, '--state', 'open', '--limit', '100'];
  const listed = run.json(
    'gh',
    [...args, '--json', 'number,title,url,isDraft,reviewDecision,statusCheckRollup'],
    PullRequests,
  );
  if ('refusal' in listed) return listed;
  return {
    value: listed.value.map(({ number, title, url, isDraft, reviewDecision, statusCheckRollup }) => ({
      number,
      title,
      url,
      draft: isDraft,
      checks: checksOf(statusCheckRollup ?? []),
      review: REVIEW.get(reviewDecision ?? '') ?? 'none',
    })),
  };
};

const projectOf = (run: Runner, repository: string): Output<Project> => {
  // On GitHub, HEAD is the default branch, so the policy comes from the head whose checks are read.
  const selection =
    'defaultBranchRef { name target { ... on Commit { statusCheckRollup { state } } } } policy: object(expression: "HEAD:cedarloom.json") { ... on Blob { text } }';
  const branch = run.json('gh', graphql(repository, selection), Branch);
  if ('refusal' in branch) return branch;
  const { defaultBranchRef, policy: file } = branch.value.data.repository;
  const { name, target } = defaultBranchRef;
  const policy = policyOf(repository, file);
  if ('refusal' in policy) return policy;
  const ready = readyOf(run, repository, policy.value);
  if ('refusal' in ready) return ready;
  const pullRequests = pullRequestsOf(run, repository);
  if ('refusal' in pullRequests) return pullRequests;
  const defaultBranchRed = RED.has(target.statusCheckRollup?.state ?? '');
  return {
    value: { repository, defaultBranch: name, defaultBranchRed, ready: ready.value, pullRequests: pullRequests.value },
  };
};

/** Per repository, a project of its own: ready issues in pick order, open pull requests and the default branch's checks. */
export const runsState = (request: RepositoriesRequest): Answer<RunsState> => {
  const run = runnerOf(request.exec, request.cwd);
  const repositories = repositoriesOf(run, request.repositories);
  if ('refusal' in repositories) return stopped([repositories.refusal]);
  const projects: Project[] = [];
  for (const repository of repositories.value) {
    const project = projectOf(run, repository);
    if ('refusal' in project) return stopped([project.refusal]);
    projects.push(project.value);
  }
  return { result: { projects }, findings: [], refusals: [] };
};
