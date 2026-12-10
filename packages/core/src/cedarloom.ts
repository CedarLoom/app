import { z } from 'zod';
import { JsonValue } from './canonical-json.ts';

// The JSON of the cedarloom command as its README documents it; z.object drops keys a newer command adds.

/** `cedarloom config compare`: each host's config against CedarLoom's suggestions, with the fix of each row that differs. */
export const ConfigCompare = z.object({
  rows: z.array(
    z.object({
      host: z.string(),
      key: z.string(),
      suggested: JsonValue.optional(),
      actual: JsonValue.optional(),
      state: z.enum(['match', 'differs', 'missing']),
      fix: z.string().optional(),
    }),
  ),
});
export type ConfigCompare = z.infer<typeof ConfigCompare>;

/** `cedarloom todo --json`: the steps only the owner can take, each with its command (an argv) or its page. */
export const OwnerSteps = z.object({
  steps: z.array(
    z.object({
      kind: z.string(),
      target: z.string(),
      reason: z.string(),
      command: z.array(z.string()).optional(),
      page: z.url({ protocol: /^https?$/ }).optional(),
    }),
  ),
});
export type OwnerSteps = z.infer<typeof OwnerSteps>;

/** A GitHub repository as owner/repo; never starting with "-", so no command takes it for a flag. */
export const RepoName = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/);

/** The watcher's status, its last log lines and `cedarloom list` as the command prints them, and the open needs-owner pull requests. */
export const WatcherShortcuts = z.strictObject({
  status: z.string(),
  logs: z.string(),
  list: z.string(),
  pullRequests: z.array(
    z.strictObject({
      repo: RepoName,
      number: z.number().int(),
      title: z.string(),
      url: z.url({ protocol: /^https$/ }),
    }),
  ),
});
export type WatcherShortcuts = z.infer<typeof WatcherShortcuts>;

/** The repositories the machine config names, which `cedarloom pause` and `resume` act on. */
export const WatchedRepos = z.strictObject({ repos: z.array(RepoName) });
export type WatchedRepos = z.infer<typeof WatchedRepos>;

/** What a watcher command printed. */
export const CommandOutput = z.strictObject({ output: z.string() });
export type CommandOutput = z.infer<typeof CommandOutput>;
