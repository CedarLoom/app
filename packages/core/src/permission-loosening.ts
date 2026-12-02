import { z } from 'zod';
import { canonicalJson, JsonValue } from './canonical-json.ts';

/** A change to an agent home that widens what its agent may do, so the run that makes it is confirmed a second time. */
export const Loosening = z.strictObject({
  /** The home-relative file. */
  path: z.string(),
  /** The setting as a dotted key; empty for the whole file. */
  key: z.string(),
  /** The rule added to an allow list or removed from a deny or ask list; null for any other change. */
  rule: z.string().nullable(),
});
export type Loosening = z.infer<typeof Loosening>;

type Found = Omit<Loosening, 'path'>;
type Members = Record<string, JsonValue>;

// The settings files Claude Code reads in a home, the project ones included for a bot that works in its home.
const SETTINGS = new Set([
  'settings.json',
  'settings.local.json',
  '.claude/settings.json',
  '.claude/settings.local.json',
]);
const PRE_MERGE = 'pre-merge.json';
// The keys that run or switch off hooks and plugins, where the guards live, and the command that supplies the API key.
const GUARDED = ['apiKeyHelper', 'disableAllHooks', 'enabledPlugins', 'hooks', 'sandbox'];

const isMembers = (value: JsonValue | undefined): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// The text's object; no file reads as an empty one, and any other text as undefined.
const membersOf = (text: string | null): Members | undefined => {
  if (text === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = JsonValue.safeParse(value);
  return parsed.success && isMembers(parsed.data) ? parsed.data : undefined;
};

const same = (a: JsonValue | undefined, b: JsonValue | undefined): boolean =>
  a === undefined || b === undefined ? a === b : canonicalJson(a) === canonicalJson(b);

const rulesOf = (value: JsonValue | undefined): string[] | undefined => {
  if (value === undefined) return [];
  return Array.isArray(value) && value.every((rule) => typeof rule === 'string') ? value : undefined;
};

// An allow list may lose rules and a deny or ask list gain them; any other change of a list loosens.
const listLoosening = (
  key: string,
  before: JsonValue | undefined,
  after: JsonValue | undefined,
  allows: boolean,
): Found[] => {
  const [was, is] = [rulesOf(before), rulesOf(after)];
  if (was === undefined || is === undefined) return same(before, after) ? [] : [{ key, rule: null }];
  const [from, to] = allows ? [was, is] : [is, was];
  return to.filter((rule) => !from.includes(rule)).map((rule) => ({ key, rule }));
};

// How each member of an object setting loosens, by `each`; a side that is no object loosens as a whole where they differ.
const membersLoosening = (
  key: string,
  before: JsonValue | undefined,
  after: JsonValue | undefined,
  each: (key: string, was: JsonValue | undefined, is: JsonValue | undefined) => Found[],
): Found[] => {
  const [was, is] = [before ?? {}, after ?? {}];
  if (!isMembers(was) || !isMembers(is)) return same(before, after) ? [] : [{ key, rule: null }];
  const names = [...new Set([...Object.keys(was), ...Object.keys(is)])].toSorted();
  // Own members only, so a name such as `constructor` never reads what an object inherits.
  const own = (members: Members, name: string): JsonValue | undefined =>
    Object.hasOwn(members, name) ? members[name] : undefined;
  return names.flatMap((name) => each(`${key}.${name}`, own(was, name), own(is, name)));
};

const changed = (key: string, was: JsonValue | undefined, is: JsonValue | undefined): Found[] =>
  same(was, is) ? [] : [{ key, rule: null }];

const permissionLoosening = (key: string, was: JsonValue | undefined, is: JsonValue | undefined): Found[] => {
  if (key === 'permissions.allow') return listLoosening(key, was, is, true);
  if (key === 'permissions.deny' || key === 'permissions.ask') return listLoosening(key, was, is, false);
  return changed(key, was, is);
};

const settingsLoosening = (before: string | null, after: string | null): Found[] => {
  const [was, is] = [membersOf(before), membersOf(after)];
  if (was === undefined || is === undefined) return [{ key: '', rule: null }];
  return [
    ...membersLoosening('permissions', was['permissions'], is['permissions'], permissionLoosening),
    ...GUARDED.flatMap((key) => changed(key, was[key], is[key])),
    ...membersLoosening('env', was['env'], is['env'], changed),
  ];
};

/**
 * How changing one home-relative file from `before` to `after` (null: no file) loosens the home's permissions. In
 * `settings.json`, `settings.local.json` and both in `.claude/`: an added `permissions.allow` rule, a removed
 * `permissions.deny` or `permissions.ask` rule, any other change under `permissions` (such as `defaultMode`), any
 * change of `apiKeyHelper`, `disableAllHooks`, `enabledPlugins`, `hooks`, `sandbox` or a variable in `env`, and a text
 * on either side that is not a JSON object. `pre-merge.json`: any change, its creation and removal included. `path` is
 * compared as given: the caller folds it where the disk ignores case.
 */
export const loosening = (path: string, before: string | null, after: string | null): Loosening[] => {
  if (before === after) return [];
  if (path === PRE_MERGE) return [{ path, key: '', rule: null }];
  return SETTINGS.has(path) ? settingsLoosening(before, after).map(({ key, rule }) => ({ path, key, rule })) : [];
};
