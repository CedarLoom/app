import { z } from 'zod';

// The JSON documents of the cedarloom command. z.object drops a newer command's extra fields, and its enum-like values stay
// strings, so a value this app does not know shows as its text instead of refusing the document.

/** A start of the watcher's start order: held with its reason, or null when it started. */
const Start = z.object({
  class: z.string(),
  source: z.string(),
  repo: z.string(),
  number: z.int().nullable(),
  title: z.string(),
  priority: z.string(),
  held: z.string().nullable(),
});

/** `cedarloom overview --json`: the watcher's health, its work in progress, the owner's pull requests, held and next starts. */
export const CedarloomOverview = z.object({
  since: z.string(),
  health: z.object({
    running: z.boolean(),
    pid: z.int().nullable(),
    polled: z.string().nullable(),
    ended: z.string().nullable(),
    runtime: z.string(),
    maxWorkers: z.union([z.int(), z.string()]),
  }),
  inProgress: z.array(
    z.object({
      kind: z.string(),
      repo: z.string(),
      numbers: z.array(z.int()),
      titles: z.array(z.string()),
      runtime: z.string(),
      started: z.string(),
      status: z.string(),
    }),
  ),
  pullRequests: z.array(
    z.object({
      repo: z.string(),
      number: z.int(),
      title: z.string(),
      url: z.string(),
      checks: z.string(),
      mergeState: z.string(),
      watcher: z.string().nullable(),
      needsOwner: z.string().nullable(),
    }),
  ),
  merged: z.array(
    z.object({ repo: z.string(), number: z.int(), title: z.string(), url: z.string(), mergedAt: z.string() }),
  ),
  held: z.array(z.object({ at: z.string(), time: z.string(), reason: z.string() })),
  next: z.array(Start),
});

/** `cedarloom queue --json`: the last poll's start order, then the local queue's entries it did not reach. */
export const CedarloomQueue = z.object({ starts: z.array(Start), unreached: z.array(z.string()) });

/** `cedarloom doctor --json`: each check of the machine's CedarLoom setup. */
export const CedarloomDoctor = z.object({
  checks: z.array(z.object({ id: z.string(), status: z.string(), text: z.string() })),
});

/** `cedarloom todo --json`: the steps only the owner can take, each with its command (an argv) or its page. */
export const CedarloomTodo = z.object({
  steps: z.array(
    z.object({
      kind: z.string(),
      target: z.string(),
      reason: z.string(),
      command: z.array(z.string()).optional(),
      page: z.string().optional(),
    }),
  ),
});

/**
 * An issue of a watched repository as the queue names it, within GitHub's name lengths; it starts with no dash, so it is
 * never read as an option, and holds no character a shell reads.
 */
const QueuedIssue = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9._-]{1,100}#[1-9][0-9]{0,9}$/);

/** Moves an entry of the local queue to its top or its bottom. */
export const QueueMove = z.strictObject({ issue: QueuedIssue, to: z.enum(['top', 'bottom']) });
