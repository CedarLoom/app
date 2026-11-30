import { Priority, type RunsState } from '@cedarloom/core';
import { z } from 'zod';
import { failed, type Output, parsedOutput, type Runner, runnerOf } from './process-output.ts';
import { type RepositoriesRequest, repositoriesOf } from './repositories.ts';
import { type Answer, stopped } from './workflows.ts';

type Project = RunsState['projects'][number];
type PullRequest = Project['pullRequests'][number];

const START_LABEL = 'cl:ready-for-agent';
// An owner question, a held issue and a parked one wait whatever their start label.
const HELD = new Set(['cl:needs-human', 'cl:in-progress', 'cl:deferred']);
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
    }),
  }),
});
const Issues = z.array(
  z.object({
    number: z.number().int().positive(),
    title: z.string(),
    url: z.string(),
    createdAt: z.string(),
    labels: z.array(z.object({ name: z.string() })),
  }),
);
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

// The open issues with the start label that no label holds, in pick order: by Priority, then oldest first.
const readyOf = (run: Runner, repository: string): Output<Project['ready']> => {
  const args = ['issue', 'list', '-R', repository, '--label', START_LABEL, '--state', 'open', '--limit', '1000'];
  const listed = run.json('gh', [...args, '--json', 'number,title,url,createdAt,labels'], Issues);
  if ('refusal' in listed) return listed;
  const startable = listed.value.filter(({ labels }) => !labels.some((label) => HELD.has(label.name)));
  const levels = priorities(
    run,
    repository,
    startable.map(({ number }) => number),
  );
  if ('refusal' in levels) return levels;
  const ordered = startable
    .map((issue) => ({ issue, priority: levels.value.get(issue.number) ?? null, at: Date.parse(issue.createdAt) }))
    .toSorted((a, b) => rank(a.priority) - rank(b.priority) || a.at - b.at);
  return { value: ordered.map(({ issue: { number, title, url }, priority }) => ({ number, title, url, priority })) };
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
  const selection = 'defaultBranchRef { name target { ... on Commit { statusCheckRollup { state } } } }';
  const branch = run.json('gh', graphql(repository, selection), Branch);
  if ('refusal' in branch) return branch;
  const { name, target } = branch.value.data.repository.defaultBranchRef;
  const ready = readyOf(run, repository);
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
