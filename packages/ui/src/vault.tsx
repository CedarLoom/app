import { Stack, Switch } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import type { Api } from './api.ts';
import { Load } from './load.tsx';
import { text } from './message.ts';

/**
 * The second-brain dashboard page in a frame that may run scripts only, so it reaches neither the API nor the session;
 * the switch opens the page's own shared view.
 */
export const Vault = ({ client }: { client: Api }): ReactNode => {
  const [share, setShare] = useState(false);
  return (
    <Load request={() => client.GET('/api/vault')}>
      {() => (
        <Stack gap="xs">
          <Switch
            label={text('ui.vault.share')}
            checked={share}
            onChange={(event) => setShare(event.currentTarget.checked)}
          />
          {/* A new frame per view: a changed src would add a history entry that Back turns into the other view. */}
          <iframe
            key={String(share)}
            title={text('ui.view', { view: 'vault' })}
            sandbox="allow-scripts"
            src={share ? '/api/vault/dashboard?share=1' : '/api/vault/dashboard'}
            style={{ border: 0, width: '100%', height: '80vh' }}
          />
        </Stack>
      )}
    </Load>
  );
};
