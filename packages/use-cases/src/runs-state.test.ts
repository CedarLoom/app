import { RunsState } from '@cedarloom/core';
import { expect, it } from 'vitest';
import type { Exec } from './process-output.ts';
import { runsState } from './runs-state.ts';

// Recorded gh output, by the start of the command it answers.
const RECORDED: [string, string][] = [
  [
    'gh api graphql -f query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { defaultBranchRef',
    '{"data":{"repository":{"defaultBranchRef":{"name":"main","target":{"statusCheckRollup":{"state":"FAILURE"}}}}}}',
  ],
  [
    'gh issue list -R acme/widgets --label cl:ready-for-agent --state open --limit 1000 --json number,title,url,createdAt,labels',
    JSON.stringify([
      {
        number: 7,
        title: 'newer, high',
        url: 'u7',
        createdAt: '2026-11-20T10:00:00Z',
        labels: [{ name: 'cl:ready-for-agent' }],
      },
      {
        number: 5,
        title: 'held',
        url: 'u5',
        createdAt: '2026-11-01T10:00:00Z',
        labels: [{ name: 'cl:ready-for-agent' }, { name: 'cl:in-progress' }],
      },
      {
        number: 3,
        title: 'oldest, none',
        url: 'u3',
        createdAt: '2026-11-02T10:00:00Z',
        labels: [{ name: 'cl:ready-for-agent' }],
      },
      {
        number: 4,
        title: 'newer, none',
        url: 'u4',
        createdAt: '2026-11-03T10:00:00Z',
        labels: [{ name: 'cl:ready-for-agent' }],
      },
    ]),
  ],
  [
    'gh api graphql -f query=query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { i7: issue(number: 7)',
    '{"data":{"repository":{"i7":{"number":7,"issueFieldValues":{"nodes":[{"name":"High","field":{"name":"Priority"}}]}},"i3":{"number":3,"issueFieldValues":{"nodes":[]}},"i4":{"number":4,"issueFieldValues":{"nodes":[]}}}}}',
  ],
  [
    'gh pr list -R acme/widgets --state open --limit 100 --json number,title,url,isDraft,reviewDecision,statusCheckRollup',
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
];

const recorded: Exec = (program, args) => {
  const line = [program, ...args].join(' ');
  const stdout = RECORDED.find(([start]) => line.startsWith(start))?.[1];
  return stdout === undefined ? { status: 1, stdout: '', stderr: 'unrecorded' } : { status: 0, stdout, stderr: '' };
};

it('lists the ready issues in pick order, the open pull requests and a red default branch', () => {
  const answer = runsState({ exec: recorded, cwd: '.', repositories: ['acme/widgets'] });

  expect(RunsState.parse(answer.result)).toEqual({
    projects: [
      {
        repository: 'acme/widgets',
        defaultBranch: 'main',
        defaultBranchRed: true,
        ready: [
          { number: 7, title: 'newer, high', url: 'u7', priority: 'high' },
          { number: 3, title: 'oldest, none', url: 'u3', priority: null },
          { number: 4, title: 'newer, none', url: 'u4', priority: null },
        ],
        pullRequests: [
          { number: 9, title: 'feat: parser', url: 'u9', draft: false, checks: 'failing', review: 'changes-requested' },
          { number: 10, title: 'docs: usage', url: 'u10', draft: true, checks: 'pending', review: 'none' },
        ],
      },
    ],
  });
});
