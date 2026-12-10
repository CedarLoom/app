import {
  CedarloomDoctor,
  CedarloomOverview,
  CedarloomQueue,
  CedarloomTodo,
  printable,
  printableLines,
  QueueMove,
  type Refusal,
} from '@cedarloom/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { z } from 'zod';
import { ERRORS } from './api.ts';
import type { Cedarloom, Ran } from './command.ts';

// Named components of the OpenAPI document, so the client generated from it names its types.
const BODIES = {
  overview: CedarloomOverview.meta({ id: 'CedarloomOverview' }),
  queue: CedarloomQueue.meta({ id: 'CedarloomQueue' }),
  doctor: CedarloomDoctor.meta({ id: 'CedarloomDoctor' }),
  todo: CedarloomTodo.meta({ id: 'CedarloomTodo' }),
  move: QueueMove.meta({ id: 'QueueMove' }),
};

type Answer<T> = { ok: true; value: T } | { ok: false; status: number; refusal: Refusal };

// A command that is not installed, or that ran without an answer: the last line of its stderr says why, the log has all of it.
const failed = (args: readonly string[], ran: Ran, log: (text: string) => void): Answer<never> => {
  if (ran === 'missing') return { ok: false, status: 503, refusal: { code: 'cedarloom.missing', params: {} } };
  log(`cedarloom ${args.join(' ')} exited with ${String(ran.status)}:\n${printableLines(ran.stderr)}\n`);
  const reason = printable(ran.stderr.trimEnd().split('\n').at(-1) ?? '');
  return { ok: false, status: 502, refusal: { code: 'cedarloom.failed', params: { command: args.join(' '), reason } } };
};

// The document the command printed: doctor, todo and overview print it with exit status 1 too, so only its output counts.
const read = async <S extends z.ZodType>(
  cedarloom: Cedarloom,
  log: (text: string) => void,
  args: readonly string[],
  schema: S,
): Promise<Answer<z.output<S>>> => {
  const ran = await cedarloom(args);
  if (ran === 'missing') return failed(args, ran, log);
  let parsed: unknown;
  try {
    parsed = JSON.parse(ran.stdout);
  } catch {
    return failed(args, ran, log);
  }
  const document = schema.safeParse(parsed);
  return document.success ? { ok: true, value: document.data } : failed(args, ran, log);
};

const send = <T>(reply: FastifyReply, answer: Answer<T>): T | FastifyReply =>
  answer.ok ? answer.value : reply.code(answer.status).send(answer.refusal);

/**
 * GET /api/cedarloom/overview, /queue, /doctor and /todo: the JSON of the cedarloom command of that name; POST
 * /api/cedarloom/queue/move: moves a local queue entry with `cedarloom queue move`, then answers the queue.
 */
export const cedarloomRoutes = (app: FastifyInstance, cedarloom: Cedarloom, log: (text: string) => void): void => {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const reads = [
    ['overview', BODIES.overview],
    ['queue', BODIES.queue],
    ['doctor', BODIES.doctor],
    ['todo', BODIES.todo],
  ] as const;
  for (const [name, body] of reads) {
    routes.get(`/api/cedarloom/${name}`, { schema: { response: { 200: body, ...ERRORS } } }, async (_req, reply) =>
      send(reply, await read(cedarloom, log, [name, '--json'], body)),
    );
  }
  const move = { body: BODIES.move, response: { 200: BODIES.queue, ...ERRORS } };
  routes.post('/api/cedarloom/queue/move', { schema: move }, async ({ body }, reply) => {
    const args = ['queue', 'move', body.issue, String(body.position)];
    // The move prints the queue as text: its exit status alone says whether it moved.
    const ran = await cedarloom(args);
    if (ran === 'missing' || ran.status !== 0) return send(reply, failed(args, ran, log));
    return send(reply, await read(cedarloom, log, ['queue', '--json'], BODIES.queue));
  });
};
