import { join } from 'node:path';
import type { Run, RunDiff } from '@cedarloom/core';
import { createTwoFilesPatch, FILE_HEADERS_ONLY } from 'diff';
import { wayRefusal } from './apply.ts';
import { type FileFound, fileAt, sha256 } from './project-files.ts';
import type { Opened, RunView, ViewReads } from './store.ts';
import { inWriteRoots, isCredentials, isDenied } from './write-roots.ts';

export interface DiffRequest {
  /** The project root, absolute; the run's paths are relative to it. */
  root: string;
  /** The id of the run, as the caller gave it. */
  run: string;
}

type Step = RunDiff['steps'][number];
// A step's texts, null for no file, or why it shows none.
type Texts = { path: string; before: string | null; after: string | null } | Extract<Step, { withheld: unknown }>;

// The diff runs on the server's one thread: a replace that changes more lines than this shows none.
const MAX_EDIT_LENGTH = 2000;

// The text in the file at `path` when its bytes have this hash; a file the app may not read holds none.
const textIn = (path: string, hash: string): string | undefined => {
  let found: FileFound;
  try {
    found = fileAt(path);
  } catch (error) {
    if (isDenied(error)) return undefined;
    throw error;
  }
  return typeof found === 'object' && sha256(found.bytes) === hash ? found.bytes.toString('utf8') : undefined;
};

// The text with this hash: the project's file at the step's path, else a backup a step made of a file with this hash.
// The backup of a credentials file is never read.
const textOf = (root: string, store: ViewReads, path: string, hash: string): string | undefined => {
  if (inWriteRoots(path) && wayRefusal(root, path) === undefined) {
    const here = textIn(join(root, path), hash);
    if (here !== undefined) return here;
  }
  for (const { path: of, backup } of store.backupsOf(hash)) {
    const text = isCredentials(of) ? undefined : textIn(backup, hash);
    if (text !== undefined) return text;
  }
  return undefined;
};

const textsOf = (
  root: string,
  store: ViewReads,
  { path, status, beforeHash, afterHash }: Run['operations'][number],
): Texts => {
  if (isCredentials(path)) return { path, withheld: 'credentials' };
  if (status === 'pending' || status === 'untouched') return { path, withheld: 'unwritten' };
  const before = beforeHash === null ? null : textOf(root, store, path, beforeHash);
  const after = afterHash === null ? null : textOf(root, store, path, afterHash);
  return before === undefined || after === undefined ? { path, withheld: 'missing' } : { path, before, after };
};

const named = (side: 'a' | 'b', path: string, text: string | null): string =>
  text === null ? '/dev/null' : `${side}/${path}`;

// A create or a delete shows its whole file, as one side is empty.
const diffOf = (texts: Texts): Step => {
  if ('withheld' in texts) return texts;
  const { path, before, after } = texts;
  const diff = createTwoFilesPatch(
    named('a', path, before),
    named('b', path, after),
    before ?? '',
    after ?? '',
    undefined,
    undefined,
    {
      headerOptions: FILE_HEADERS_ONLY,
      maxEditLength: before === null || after === null ? Number.POSITIVE_INFINITY : MAX_EDIT_LENGTH,
    },
  );
  return diff === undefined ? { path, withheld: 'oversized' } : { path, diff };
};

/**
 * Each step of a run as the unified diff from the text it found to the text it wrote, or why it shows none; undefined
 * when the store has no such run. The texts come from one snapshot of the store, and the diffs are built after it.
 */
export const runDiff = (view: RunView, { root, run }: DiffRequest): Opened<RunDiff | undefined> => {
  const read = view.reads((store) => store.run(run)?.operations.map((step) => textsOf(root, store, step)));
  if (!read.ok) return read;
  return { ok: true, value: read.value && { steps: read.value.map(diffOf) } };
};
