import { Inbox } from '@cedarloom/core';
import { expect, it } from 'vitest';
import { inbox } from './inbox.ts';
import type { Exec } from './process-output.ts';

const LAYOUT = [
  'What: merge acme/widgets#12: ship the parser now',
  '',
  'Context: The parser passes its tests.',
  '',
  '| Option | Impact | Trade-off |',
  '|---|---|---|',
  '| (a) Merge now (Recommended) | The parser ships today | No second review |',
  '| (b) Review again | Ships tomorrow | One more day |',
  '| (c) Hold | Nothing changes | The parser waits |',
  '',
  'Recommended: (a) Merge now, because the tests pass',
].join('\n');
const FREE = 'Can the bot pause until Monday?\n\nNo table here.';
const LIST =
  'gh issue list -R acme/widgets --label cl:needs-human --state open --limit 1000 --json number,title,url,body';
// Its recorded output.
const RECORDED = JSON.stringify([
  { number: 12, title: 'merge: parser', url: 'https://github.com/acme/widgets/issues/12', body: LAYOUT },
  { number: 14, title: 'pause the bot', url: 'https://github.com/acme/widgets/issues/14', body: FREE },
]);

const recorded: Exec = (program, args) =>
  [program, ...args].join(' ') === LIST
    ? { status: 0, stdout: RECORDED, stderr: '' }
    : { status: 1, stdout: '', stderr: 'unrecorded' };

it('gives each open owner question in the approval layout with its options, any other body as text', () => {
  const answer = inbox({ exec: recorded, cwd: '.', repositories: ['acme/widgets'] });

  expect(Inbox.parse(answer.result)).toEqual({
    entries: [
      {
        kind: 'approval',
        repository: 'acme/widgets',
        number: 12,
        title: 'merge: parser',
        url: 'https://github.com/acme/widgets/issues/12',
        what: 'merge acme/widgets#12: ship the parser now',
        options: [
          {
            id: 'a',
            text: 'Merge now',
            impact: 'The parser ships today',
            tradeOff: 'No second review',
            recommended: true,
          },
          { id: 'b', text: 'Review again', impact: 'Ships tomorrow', tradeOff: 'One more day', recommended: false },
          { id: 'c', text: 'Hold', impact: 'Nothing changes', tradeOff: 'The parser waits', recommended: false },
        ],
      },
      {
        kind: 'text',
        repository: 'acme/widgets',
        number: 14,
        title: 'pause the bot',
        url: 'https://github.com/acme/widgets/issues/14',
        text: FREE,
      },
    ],
  });
});

it('refuses a repository that is not owner/repo before running gh', () => {
  expect(inbox({ exec: recorded, cwd: '.', repositories: ['--repo=x'] }).refusals).toEqual([
    { code: 'repository.invalid', params: { repository: '--repo=x' } },
  ]);
});
