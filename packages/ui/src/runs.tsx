import { Anchor, Button, Stack, Text, Title } from '@mantine/core';
import type { Api } from './api.ts';
import { Link, useLocation, useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { text } from './message.ts';
import { Listing } from './listing.tsx';
import { focused, Load } from './load.tsx';
import { Undo } from './undo.tsx';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** On a list's entry, the run it was left for: its link takes the focus back when the list returns. */
    run?: string;
  }
}

/** A run's operations and its undo, with a link back to the list. */
export const Run = ({ client, id }: { client: Api; id: string }): ReactNode => (
  <Stack align="flex-start">
    {/* The link that opened the run is gone: focus moves into the run. */}
    <Button variant="subtle" renderRoot={(props) => <Link to="/runs" state={{ run: id }} {...props} />} ref={focused}>
      {text('ui.runs.back')}
    </Button>
    {/* A run that is gone answers with an alert, which takes the focus from the button. */}
    <Load request={() => client.GET('/api/runs/{id}', { params: { path: { id } } })} focus>
      {(run) => (
        <>
          <Title order={2}>{run.id}</Title>
          <Text>{text('ui.run.status', { status: run.status })}</Text>
          <Listing
            columns={['operation', 'path', 'status']}
            rows={run.operations.map(({ kind, path, status }, index) => [
              // A run may hold more than one operation on a path.
              String(index),
              text('ui.operation.kind', { kind }),
              path,
              text('ui.operation.status', { status }),
            ])}
            empty={text('ui.run.empty')}
          />
          <Undo client={client} id={id} />
        </>
      )}
    </Load>
  </Stack>
);

/** The project's runs, newest first as the server lists them; a run's id opens its operations. */
export const Runs = ({ client }: { client: Api }): ReactNode => {
  const run = useLocation({ select: ({ state }) => state.run });
  const { history } = useRouter();
  return (
    // Back from a run whose link cannot come back, the list's alert takes the focus.
    <Load request={() => client.GET('/api/runs')} focus={run !== undefined}>
      {({ runs }) => (
        <Listing
          columns={['run', 'action', 'subject', 'status', 'started']}
          rows={runs.map(({ id, action, subject, status, startedAt }) => [
            id,
            <Anchor
              key={id}
              renderRoot={(props) => <Link to="/runs/$id" params={{ id }} {...props} />}
              // Back to this entry from the run, its link takes the focus; flushed, as the history batches it with the push.
              onClick={() => {
                history.replace(history.location.href, { run: id });
                history.flush();
              }}
              ref={id === run ? focused : undefined}
            >
              {id}
            </Anchor>,
            action,
            subject,
            text('ui.run.status', { status }),
            startedAt,
          ])}
          empty={text('ui.runs.empty')}
        />
      )}
    </Load>
  );
};
