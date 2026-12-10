import { Refusal } from '@cedarloom/core';
import { Button, Group, Stack, Text, Title } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import type { Api } from './api.ts';
import { Listing } from './listing.tsx';
import { Failed, focused, Load } from './load.tsx';
import { text } from './message.ts';
import type { components } from './openapi.d.ts';
import { itemOf, START_COLUMNS, startCells } from './starts.tsx';

type Queued = components['schemas']['CedarloomQueue'];
type Answered = { count: number; moved: { issue: string; position: number } | { failed: string } };

// shortcut: cedarloom queue --json gives no queue.json position, so the local queue is its reached entries in start order,
// then the unreached ones; an unreached entry that sits between reached ones in queue.json moves one place off. Upgrade
// once the command prints each entry's position.
const localQueue = ({ starts, unreached }: Queued): string[] => [
  ...starts.filter(({ source }) => source === 'queue').map(itemOf),
  ...unreached,
];

// Up and Down for an entry of the local queue, at its 0-based index there.
const Moves = ({
  issue,
  index,
  last,
  move,
}: {
  issue: string;
  index: number;
  last: number;
  move: (issue: string, position: number) => void;
}): ReactNode => (
  <Group gap="xs" wrap="nowrap">
    {(['up', 'down'] as const).map((direction) => (
      <Button
        key={direction}
        size="compact-sm"
        variant="default"
        aria-label={text('ui.queue.move-label', { direction, issue })}
        disabled={direction === 'up' ? index === 0 : index === last}
        onClick={() => move(issue, direction === 'up' ? index : index + 2)}
      >
        {text('ui.queue.move', { direction })}
      </Button>
    ))}
  </Group>
);

// The queue as the last answer gave it, and its moves with `cedarloom queue move`, one at a time.
const useMoves = (client: Api, first: Queued) => {
  const [queue, setQueue] = useState(first);
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [moving, setMoving] = useState(false);
  const answer = (moved: Answered['moved']): void => setAnswered((last) => ({ count: (last?.count ?? 0) + 1, moved }));
  const move = async (issue: string, position: number): Promise<void> => {
    if (moving) return;
    setMoving(true);
    try {
      const { data, error } = await client.POST('/api/cedarloom/queue/move', { body: { issue, position } });
      if (data !== undefined) {
        setQueue(data);
        answer({ issue, position });
        return;
      }
      const refusal = Refusal.safeParse(error);
      answer({ failed: refusal.success ? text(refusal.data.code, refusal.data.params) : text('ui.unreachable') });
    } catch (error) {
      answer({ failed: text('ui.unreachable') });
      throw error;
    } finally {
      setMoving(false);
    }
  };
  return { queue, answered, move: (issue: string, position: number) => void move(issue, position) };
};

// The rows render anew, the button with them, so a move's answer takes the focus; each answer mounts anew.
const MoveAnswer = ({ moved }: { moved: Answered['moved'] }): ReactNode =>
  'failed' in moved ? (
    <Failed message={moved.failed} focus />
  ) : (
    <Text tabIndex={-1} ref={focused}>
      {text('ui.queue.moved', moved)}
    </Text>
  );

// The start order and the unreached entries of a queue answer, with Up and Down on each local entry.
const Ordered = ({ client, first }: { client: Api; first: Queued }): ReactNode => {
  const { queue, answered, move } = useMoves(client, first);
  const local = localQueue(queue);
  const moves = (issue: string): ReactNode => {
    const index = local.indexOf(issue);
    if (index < 0) return null;
    return <Moves issue={issue} index={index} last={local.length - 1} move={move} />;
  };
  return (
    <Stack>
      {answered !== null && <MoveAnswer key={answered.count} moved={answered.moved} />}
      <Listing
        columns={[...START_COLUMNS, 'move']}
        empty={text('ui.empty')}
        rows={queue.starts.map((start, index) => [
          `${itemOf(start)} ${String(index)}`,
          ...startCells(start, index),
          start.source === 'queue' ? moves(itemOf(start)) : null,
        ])}
      />
      {queue.unreached.length > 0 && (
        <>
          <Title order={2} size="h4">
            {text('ui.queue.unreached')}
          </Title>
          <Listing
            columns={['position', 'what', 'move']}
            rows={queue.unreached.map((issue) => [issue, String(local.indexOf(issue) + 1), issue, moves(issue)])}
          />
        </>
      )}
    </Stack>
  );
};

/** What the watcher starts next, from every source, in its start order; the entries of the owner's local queue move. */
export const Queue = ({ client }: { client: Api }): ReactNode => (
  <Load request={() => client.GET('/api/cedarloom/queue')}>{(first) => <Ordered client={client} first={first} />}</Load>
);
