import { Stack } from '@mantine/core';
import type { ReactNode } from 'react';
import type { Api } from './api.ts';
import { Listing } from './listing.tsx';
import { Load } from './load.tsx';
import { text } from './message.ts';
import { Warnings } from './warnings.tsx';

/** The checks of `cedarloom doctor`: the plugin, gh, the accounts, disk, the config, the rulesets and the watcher. */
export const Setup = ({ client }: { client: Api }): ReactNode => (
  <Load request={() => client.GET('/api/cedarloom/doctor')}>
    {({ checks, warnings }) => (
      <Stack>
        <Warnings warnings={warnings} />
        <Listing
          columns={['check', 'status', 'detail']}
          empty={text('ui.empty')}
          rows={checks.map(({ id, status, text: detail }) => [id, id, text('ui.doctor.status', { status }), detail])}
        />
      </Stack>
    )}
  </Load>
);
