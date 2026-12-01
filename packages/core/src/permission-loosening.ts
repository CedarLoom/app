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

const SETTINGS = 'settings.json';
const PRE_MERGE = 'pre-merge.json';
const ROLE = 'CEDARLOOM_ROLE';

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

const permissionsLoosening = (before: JsonValue | undefined, after: JsonValue | undefined): Found[] => {
  const [was, is] = [before ?? {}, after ?? {}];
  if (!isMembers(was) || !isMembers(is)) return same(before, after) ? [] : [{ key: 'permissions', rule: null }];
  const names = [...new Set([...Object.keys(was), ...Object.keys(is)])].toSorted();
  return names.flatMap((name) => {
    const key = `permissions.${name}`;
    if (name === 'allow') return listLoosening(key, was[name], is[name], true);
    if (name === 'deny' || name === 'ask') return listLoosening(key, was[name], is[name], false);
    return same(was[name], is[name]) ? [] : [{ key, rule: null }];
  });
};

const roleOf = (members: Members): JsonValue | undefined => {
  const env = members['env'];
  return isMembers(env) ? env[ROLE] : env;
};

const settingsLoosening = (before: string | null, after: string | null): Found[] => {
  const [was, is] = [membersOf(before), membersOf(after)];
  if (was === undefined || is === undefined) return [{ key: '', rule: null }];
  return [
    ...permissionsLoosening(was['permissions'], is['permissions']),
    ...(same(was['sandbox'], is['sandbox']) ? [] : [{ key: 'sandbox', rule: null }]),
    ...(same(roleOf(was), roleOf(is)) ? [] : [{ key: `env.${ROLE}`, rule: null }]),
  ];
};

/**
 * How changing one home-relative file from `before` to `after` (null: no file) loosens the home's permissions. In
 * `settings.json`: an added `permissions.allow` rule, a removed `permissions.deny` or `permissions.ask` rule, any other
 * change under `permissions` (such as `defaultMode`), any change under `sandbox` or of `env.CEDARLOOM_ROLE`, and a text
 * on either side that is not a JSON object. `pre-merge.json`: any change, its creation and removal included.
 */
export const loosening = (path: string, before: string | null, after: string | null): Loosening[] => {
  if (before === after) return [];
  if (path === PRE_MERGE) return [{ path, key: '', rule: null }];
  return path === SETTINGS ? settingsLoosening(before, after).map(({ key, rule }) => ({ path, key, rule })) : [];
};
