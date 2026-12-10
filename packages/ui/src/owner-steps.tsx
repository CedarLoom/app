import { shellLine } from '@cedarloom/core';
import { Anchor, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import type { Api } from './api.ts';
import { CopyLine } from './copy-line.tsx';
import { Listing } from './listing.tsx';
import { Load } from './load.tsx';
import { text } from './message.ts';

const SCRIPT = 'cedarloom todo --script owner-steps.sh';

/** The steps of `cedarloom todo --json`, each with its reason and its command or page, then the script of them all. */
export const OwnerSteps = ({ client }: { client: Api }): ReactNode => (
  <Load request={() => client.GET('/api/todo')}>
    {({ steps }) => (
      <Stack>
        <Listing
          columns={['target', 'reason', 'action']}
          rows={steps.map(({ kind, target, reason, command, page }) => [
            `${kind} ${target}`,
            target === '' ? text('ui.steps.machine') : target,
            reason,
            command !== undefined ? <CopyLine line={shellLine(command)} /> : <Anchor href={page}>{page}</Anchor>,
          ])}
          empty={text('ui.steps.empty')}
        />
        <Text>{text('ui.steps.script')}</Text>
        <CopyLine line={SCRIPT} />
      </Stack>
    )}
  </Load>
);
