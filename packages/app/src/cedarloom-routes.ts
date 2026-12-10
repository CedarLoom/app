import {
  CedarloomDoctor,
  CedarloomOverview,
  CedarloomQueue,
  CedarloomTodo,
  printableLines,
  QueueMove,
  type Refusal,
} from '@cedarloom/core';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { ERRORS } from './api.ts';
import type { Cedarloom, Ran } from './command.ts';

// Named components of the OpenAPI document, so the client generated from it names its types.
// Each document with the warnings and notes the command printed beside it: a part it could not read stays empty.
const BODIES = {
  overview: CedarloomOverview.extend({ warnings: z.array(z.string()) }).meta({ id: 'CedarloomOverview' }),
  queue: CedarloomQueue.extend({ warnings: z.array(z.string()) }).meta({ id: 'CedarloomQueue' }),
  doctor: CedarloomDoctor.extend({ warnings: z.array(z.string()) }).meta({ id: 'CedarloomDoctor' }),
  todo: CedarloomTodo.extend({ warnings: z.array(z.string()) }).meta({ id: 'CedarloomTodo' }),
  move: QueueMove.meta({ id: 'QueueMove' }),
};
// The largest position cedarloom queue move takes; it moves an entry past the end to the end.
const BOTTOM = '999999';

type Answer<T> = { ok: true; value: T } | { ok: false; status: number; refusal: Refusal };

// A command that is not installed, or that ran without an answer: the last line of its stderr says why, the log has all of it.
const failed = (args: readonly string[], ran: Ran, log: (text: string) => void): Answer<never> => {
  if (ran === 'missing') return { ok: false, status: 503, refusal: { code: 'cedarloom.missing', params: {} } };
  log(
    `cedarloom ${args.join(' ')} exited with ${String(ran.status)}, no answer read:\n${printableLines(ran.stderr)}\n`,
  );
  const lines = ran.stderr.split('\n').filter((line) => line.trim() !== '');
  // A usage error (status 2) says why on its first line, then prints the usage.
  const reason = (ran.status === 2 ? lines[0] : lines.at(-1)) ?? '';
  const params = { command: args.join(' '), reason: reason.slice(0, 500) };
  return { ok: false, status: 502, refusal: { code: 'cedarloom.failed', params } };
};

// The document the command printed: doctor, todo and overview print it with exit status 1 too, so only its output counts.
const read = async <S extends z.ZodType<object>>(
  cedarloom: Cedarloom,
  log: (text: string) => void,
  args: readonly string[],
  schema: S,
): Promise<Answer<z.output<S> & { warnings: string[] }>> => {
  const ran = await cedarloom(args);
  if (ran === 'missing') return failed(args, ran, log);
  let parsed: unknown;
  try {
    parsed = JSON.parse(ran.stdout);
  } catch {
    return failed(args, ran, log);
  }
  const document = schema.safeParse(parsed);
  if (!document.success) return failed(args, ran, log);
  const warnings = ran.stderr.split('\n').filter((line) => /^(warning|note): /.test(line));
  return { ok: true, value: { ...document.data, warnings } };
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
    ['overview', CedarloomOverview, BODIES.overview],
    ['queue', CedarloomQueue, BODIES.queue],
    ['doctor', CedarloomDoctor, BODIES.doctor],
    ['todo', CedarloomTodo, BODIES.todo],
  ] as const;
  for (const [name, document, body] of reads) {
    routes.get(`/api/cedarloom/${name}`, { schema: { response: { 200: body, ...ERRORS } } }, async (_req, reply) =>
      send(reply, await read(cedarloom, log, [name, '--json'], document)),
    );
  }
  const move = { body: BODIES.move, response: { 200: BODIES.queue, ...ERRORS } };
  routes.post('/api/cedarloom/queue/move', { schema: move }, async ({ body }, reply) => {
    const args = ['queue', 'move', body.issue, body.to === 'top' ? '1' : BOTTOM];
    // The move prints the queue as text: its exit status alone says whether it moved.
    const ran = await cedarloom(args);
    if (ran === 'missing' || ran.status !== 0) return send(reply, failed(args, ran, log));
    return send(reply, await read(cedarloom, log, ['queue', '--json'], CedarloomQueue));
  });
};
