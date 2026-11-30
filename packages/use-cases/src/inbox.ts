import type { ApprovalOption, Inbox } from '@cedarloom/core';
import { z } from 'zod';
import { runnerOf } from './process-output.ts';
import { type RepositoriesRequest, repositoriesOf } from './repositories.ts';
import { type Answer, stopped } from './workflows.ts';

const Questions = z.array(
  z.object({ number: z.number().int().positive(), title: z.string(), url: z.string(), body: z.string() }),
);

const WHAT = /^What:[ \t]*(\S.*?)\s*$/m;
// An option row of the question's table: | (a) <option> | <impact> | <trade-off> |
const OPTION = /^\|\s*\(([a-z])\)\s*(.*?)\s*\|\s*(.*?)\s*\|\s*(.*?)\s*\|\s*$/;
const RECOMMENDED = /\s*\(Recommended\)$/;

/** The What line and the lettered options of an owner question's body, or null when it has no such layout. */
const approvalLayout = (body: string): { what: string; options: ApprovalOption[] } | null => {
  const what = WHAT.exec(body)?.[1];
  const options = body.split(/\r?\n/).flatMap((line): ApprovalOption[] => {
    const [, id = '', text = '', impact = '', tradeOff = ''] = OPTION.exec(line) ?? [];
    if (id === '') return [];
    return [{ id, text: text.replace(RECOMMENDED, ''), impact, tradeOff, recommended: RECOMMENDED.test(text) }];
  });
  const unique = new Set(options.map(({ id }) => id)).size === options.length;
  return what === undefined || options.length === 0 || !unique ? null : { what, options };
};

/** The open cl:needs-human issues of each repository, read through gh. */
export const inbox = (request: RepositoriesRequest): Answer<Inbox> => {
  const run = runnerOf(request.exec, request.cwd);
  const repositories = repositoriesOf(run, request.repositories);
  if ('refusal' in repositories) return stopped([repositories.refusal]);
  const entries: Inbox['entries'] = [];
  for (const repository of repositories.value) {
    const args = ['issue', 'list', '-R', repository, '--label', 'cl:needs-human', '--state', 'open', '--limit', '1000'];
    const listed = run.json('gh', [...args, '--json', 'number,title,url,body'], Questions);
    if ('refusal' in listed) return stopped([listed.refusal]);
    for (const { body, ...issue } of listed.value) {
      const layout = approvalLayout(body);
      entries.push(
        layout === null
          ? { kind: 'text', repository, ...issue, text: body }
          : { kind: 'approval', repository, ...issue, ...layout },
      );
    }
  }
  return { result: { entries }, findings: [], refusals: [] };
};
