import { Refusal } from '@cedarloom/core';
import { Button, Group, Stack, Text, Title } from '@mantine/core';
import { type ReactNode, useRef, useState } from 'react';
import type { Api } from './api.ts';
import { Listing } from './listing.tsx';
import { Failed, focused, Load } from './load.tsx';
import { text } from './message.ts';
import type { components } from './openapi.d.ts';
import { itemOf, START_COLUMNS, startCells } from './starts.tsx';
import { Warnings } from './warnings.tsx';

type Queued = components['schemas']['CedarloomQueue'];
type To = 'top' | 'bottom';
type Answered = { count: number; moved: { issue: string; to: To } | { failed: string } };

// The start order changes only with the watcher's poll, at least a minute apart.
const REFRESH_MS = 60_000;

// The local queue's entries in the order this answer shows them. cedarloom queue --json gives no queue.json position,
// so the entries move only to the top or the bottom, which need none.
const localQueue = ({ starts, unreached }: Queued): string[] => [
  ...starts.filter(({ source }) => source === 'queue').map(itemOf),
  ...unreached,
];

// To top and To bottom for an entry of the local queue; the shown first entry has no To top, the shown last no To bottom.
const Moves = ({
  issue,
  local,
  moving,
  move,
}: {
  issue: string;
  local: readonly string[];
  moving: boolean;
  move: (issue: string, to: To) => void;
}): ReactNode => (
  <Group gap="xs" wrap="nowrap">
    {(['top', 'bottom'] as const).map((to) => (
      <Button
        key={to}
        size="compact-sm"
        variant="default"
        aria-label={text('ui.queue.move-label', { to, issue })}
        disabled={moving || issue === (to === 'top' ? local[0] : local.at(-1))}
        onClick={() => move(issue, to)}
      >
        {text('ui.queue.move', { to })}
      </Button>
    ))}
  </Group>
);

// The moves with `cedarloom queue move`, one at a time, and the queue its last answer gave, until the next refresh.
const useMoves = (client: Api, refreshed: Queued) => {
  const [moved, setMoved] = useState<{ from: Queued; queue: Queued } | null>(null);
  const [answered, setAnswered] = useState<Answered | null>(null);
  const [moving, setMoving] = useState(false);
  // A second click before the first re-render sees no state change yet.
  const busy = useRef(false);
  const answer = (outcome: Answered['moved']): void =>
    setAnswered((last) => ({ count: (last?.count ?? 0) + 1, moved: outcome }));
  const move = async (issue: string, to: To): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setMoving(true);
    try {
      const { data, error } = await client.POST('/api/cedarloom/queue/move', { body: { issue, to } });
      if (data !== undefined) {
        setMoved({ from: refreshed, queue: data });
        answer({ issue, to });
        return;
      }
      const refusal = Refusal.safeParse(error);
      answer({ failed: refusal.success ? text(refusal.data.code, refusal.data.params) : text('ui.unreachable') });
    } catch (error) {
      answer({ failed: text('ui.unreachable') });
      throw error;
    } finally {
      busy.current = false;
      setMoving(false);
    }
  };
  const queue = moved !== null && moved.from === refreshed ? moved.queue : refreshed;
  return { queue, answered, moving, move: (issue: string, to: To) => void move(issue, to) };
};

// The rows render anew, the button with them, so a move's answer takes the focus; each answer mounts anew.
const MoveAnswer = ({ moved }: { moved: Answered['moved'] }): ReactNode =>
  'failed' in moved ? (
    <Failed message={moved.failed} focus />
  ) : (
    <Text tabIndex={-1} ref={focused}>
      {`${text('ui.queue.moved', moved)} ${text('ui.queue.later')}`}
    </Text>
  );

// The start order and the unreached entries of a queue answer, with To top and To bottom on each local entry.
const Ordered = ({ client, refreshed }: { client: Api; refreshed: Queued }): ReactNode => {
  const { queue, answered, moving, move } = useMoves(client, refreshed);
  const local = localQueue(queue);
  const moves = (issue: string): ReactNode => <Moves issue={issue} local={local} moving={moving} move={move} />;
  return (
    <Stack>
      {answered !== null && <MoveAnswer key={answered.count} moved={answered.moved} />}
      <Warnings warnings={queue.warnings} />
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
          <Listing columns={['what', 'move']} rows={queue.unreached.map((issue) => [issue, issue, moves(issue)])} />
        </>
      )}
    </Stack>
  );
};

/** What the watcher starts next, from every source, in its start order; the entries of the owner's local queue move. */
export const Queue = ({ client }: { client: Api }): ReactNode => (
  <Load request={() => client.GET('/api/cedarloom/queue')} every={REFRESH_MS}>
    {(refreshed) => <Ordered client={client} refreshed={refreshed} />}
  </Load>
);
