import { Code, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import type { Api } from './api.ts';
import { ExternalLink } from './external-link.tsx';
import { Listing } from './listing.tsx';
import { Load } from './load.tsx';
import { text } from './message.ts';

/** The steps of `cedarloom todo` that only the owner can take, each with its command or its page; the app runs none. */
export const OwnerSteps = ({ client }: { client: Api }): ReactNode => (
  <Load request={() => client.GET('/api/cedarloom/todo')}>
    {({ steps }) => (
      <Stack>
        <Text>{text('ui.steps.note')}</Text>
        <Listing
          columns={['kind', 'target', 'reason', 'action']}
          empty={text('ui.empty')}
          rows={steps.map(({ kind, target, reason, command, page }) => [
            `${kind} ${target}`,
            kind,
            target,
            reason,
            command === undefined ? (
              page !== undefined && <ExternalLink href={page}>{page}</ExternalLink>
            ) : (
              <Code>{command.join(' ')}</Code>
            ),
          ])}
        />
      </Stack>
    )}
  </Load>
);
