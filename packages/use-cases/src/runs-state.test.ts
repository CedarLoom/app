import { RunsState } from '@cedarloom/core';
import { expect, it } from 'vitest';
import type { Exec } from './process-output.ts';
import { runsState } from './runs-state.ts';

const QUERY =
  'gh api graphql -f query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {';
const BRANCH = `${QUERY} defaultBranchRef`;
const OPEN_PULLS =
  'gh pr list -R acme/widgets --state open --limit 100 --json number,title,url,isDraft,reviewDecision,statusCheckRollup';
const ALL_PULLS = 'gh pr list -R acme/widgets --state all --limit 1000 --json headRefName,state,isCrossRepository';
const QUESTIONS = 'gh issue list -R acme/widgets --label cl:needs-human --state open --limit 1000 --json author,body';

const branch = (policy: string, state: string) =>
  JSON.stringify({
    data: {
      repository: {
        defaultBranchRef: { name: 'main', target: { statusCheckRollup: { state } } },
        policy: { text: policy },
      },
    },
  });

// A REST issue in the slurped list of gh api --paginate.
const issue = (number: number, created: string, labels: string[], [association, login] = ['OWNER', 'acme']) => ({
  number,
  title: `issue ${number}`,
  html_url: `u${number}`,
  created_at: `2026-11-${created}T10:00:00Z`,
  labels: labels.map((name) => ({ name })),
  user: { login },
  author_association: association,
});

// Recorded gh output, by the start of the command it answers.
const recorded =
  (recordings: [string, string][]): Exec =>
  (program, args) => {
    const line = [program, ...args].join(' ');
    const stdout = recordings.find(([start]) => line.startsWith(start))?.[1];
    return stdout === undefined ? { status: 1, stdout: '', stderr: 'unrecorded' } : { status: 0, stdout, stderr: '' };
  };

const PICK = recorded([
  [BRANCH, branch('{"startLabel":"agent:go","issues":{"labels":["area:core"]}}', 'FAILURE')],
  [
    'gh api --paginate --slurp repos/acme/widgets/issues?state=open&per_page=100&labels=agent%3Ago,area%3Acore',
    JSON.stringify([
      [
        issue(7, '20', ['agent:go', 'area:core']),
        issue(5, '01', ['agent:go', 'area:core', 'cl:in-progress']),
        issue(3, '02', ['agent:go', 'area:core']),
        issue(4, '03', ['agent:go', 'area:core'], ['MEMBER', 'writer']),
        issue(6, '04', ['agent:go']),
      ],
      [
        issue(8, '05', ['agent:go', 'area:core']),
        issue(9, '06', ['agent:go', 'area:core'], ['COLLABORATOR', 'reader']),
        issue(11, '07', ['agent:go', 'area:core'], ['NONE', 'stranger']),
        { ...issue(2, '08', ['agent:go', 'area:core']), pull_request: {} },
      ],
    ]),
  ],
  [
    ALL_PULLS,
    JSON.stringify([
      { headRefName: 'feat/8-parser', state: 'OPEN', isCrossRepository: false },
      { headRefName: 'fix/3-typo', state: 'CLOSED', isCrossRepository: false },
      { headRefName: 'feat/7-fork', state: 'OPEN', isCrossRepository: true },
    ]),
  ],
  [QUESTIONS, '[]'],
  ['gh api repos/acme/widgets/collaborators/writer/permission', '{"permission":"write"}'],
  ['gh api repos/acme/widgets/collaborators/reader/permission', '{"permission":"read"}'],
  [
    `${QUERY} i7: issue(number: 7)`,
    '{"data":{"repository":{"i7":{"number":7,"issueFieldValues":{"nodes":[{"name":"High","field":{"name":"Priority"}}]}},"i3":{"number":3,"issueFieldValues":{"nodes":[]}},"i4":{"number":4,"issueFieldValues":{"nodes":[]}}}}}',
  ],
  [
    OPEN_PULLS,
    JSON.stringify([
      {
        number: 9,
        title: 'feat: parser',
        url: 'u9',
        isDraft: false,
        reviewDecision: 'CHANGES_REQUESTED',
        statusCheckRollup: [
          { status: 'COMPLETED', conclusion: 'SUCCESS' },
          { status: 'COMPLETED', conclusion: 'FAILURE' },
        ],
      },
      {
        number: 10,
        title: 'docs: usage',
        url: 'u10',
        isDraft: true,
        reviewDecision: '',
        statusCheckRollup: [{ status: 'IN_PROGRESS', conclusion: null }, { state: 'SUCCESS' }],
      },
    ]),
  ],
]);

it('lists the issues the policy lets the coordinator pick in pick order, the open pull requests and a red branch', () => {
  const answer = runsState({ exec: PICK, cwd: '.', repositories: ['acme/widgets'] });

  expect(RunsState.parse(answer.result)).toEqual({
    projects: [
      {
        repository: 'acme/widgets',
        defaultBranch: 'main',
        defaultBranchRed: true,
        ready: [
          { number: 7, title: 'issue 7', url: 'u7', priority: 'high' },
          { number: 3, title: 'issue 3', url: 'u3', priority: null },
          { number: 4, title: 'issue 4', url: 'u4', priority: null },
        ],
        pullRequests: [
          { number: 9, title: 'feat: parser', url: 'u9', draft: false, checks: 'failing', review: 'changes-requested' },
          { number: 10, title: 'docs: usage', url: 'u10', draft: true, checks: 'pending', review: 'none' },
        ],
      },
    ],
  });
});

// Issues 12 and 13 carry only the start label; the second question is of an asker without write access.
const held = (questions: { author: { login: string }; body: string }[], labels: string[][]) =>
  recorded([
    [BRANCH, branch('{"startLabel":"cl:ready-for-agent"}', 'SUCCESS')],
    [
      'gh api --paginate --slurp repos/acme/widgets/issues?state=open&per_page=100&labels=cl%3Aready-for-agent',
      JSON.stringify([[issue(12, '01', labels[0] ?? []), issue(13, '02', labels[1] ?? [])]]),
    ],
    [ALL_PULLS, '[]'],
    [QUESTIONS, JSON.stringify(questions)],
    ['gh api repos/acme/widgets/collaborators/owner/permission', '{"permission":"admin"}'],
    ['gh api repos/acme/widgets/collaborators/mallory/permission', '{"permission":"read"}'],
    [`${QUERY} i`, '{"data":{"repository":{}}}'],
    [OPEN_PULLS, '[]'],
  ]);

const readyOf = (exec: Exec) =>
  RunsState.parse(runsState({ exec, cwd: '.', repositories: ['acme/widgets'] }).result).projects[0]?.ready;

it('leaves out an issue that an open owner question of a trusted asker names', () => {
  const exec = held(
    [
      { author: { login: 'owner' }, body: 'What: merge acme/widgets#9: ship it\r\nIssue: acme/widgets#12\r\n' },
      { author: { login: 'mallory' }, body: 'Issue: acme/widgets#13' },
    ],
    [['cl:ready-for-agent'], ['cl:ready-for-agent']],
  );

  expect(readyOf(exec)).toEqual([{ number: 13, title: 'issue 13', url: 'u13', priority: null }]);
});

it('compares labels without case', () => {
  const exec = held([], [['cl:ready-for-agent', 'CL:Deferred'], ['CL:Ready-For-Agent']]);

  expect(readyOf(exec)).toEqual([{ number: 13, title: 'issue 13', url: 'u13', priority: null }]);
});
