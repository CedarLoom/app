import { realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import {
  type BotHomeRun,
  type Finding,
  type Loosening,
  loosening,
  type PlanPreview,
  type Refusal,
} from '@cedarloom/core';
import { agentHome } from './agent-home.ts';
import { type Applied, type At, fileKey } from './apply.ts';
import { errorCode } from './project-files.ts';
import { resolvedStoreDir } from './state-dir.ts';
import { openStore, type RunStore, type StoreClock } from './store.ts';

/** What every agent home command takes. */
export interface HomeRequest {
  /** The account's home folder, absolute: the CLI reads it from the user database; tests pass a temporary folder. */
  account: string;
  name: string;
  /** The store folder of a home, by the home's absolute path. */
  storeDirOf: (home: string) => string;
  clock: StoreClock;
  /** Apply the plan; without it the plan is only shown. */
  yes: boolean;
  /** Apply a plan that loosens the home's permissions too; the second confirmation. */
  loosen: boolean;
  at?: At;
}

/** A command's result, its findings, and the refusal that stopped it; a result once there is a plan. */
export interface HomeOutcome {
  result: BotHomeRun | null;
  findings: Finding[];
  refusal: Refusal | null;
}

/** Where a command works: the home, relative to the account's home folder, and the home's held store. */
export interface Place {
  home: string;
  store: RunStore;
}

export const stopped = (refusal: Refusal, findings: Finding[] = []): HomeOutcome => ({
  result: null,
  findings,
  refusal,
});

// Where a path lies on disk: the real path of its nearest existing folder, so a linked state folder counts where it points.
const physical = (path: string): string => {
  try {
    return realpathSync(path);
  } catch (error) {
    const missing = errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR';
    if (!missing || dirname(path) === path) throw error;
    return join(physical(dirname(path)), basename(path));
  }
};

/** Runs work on the named home and its store, held for the call; refused before anything opens when the home is not one. */
export const inHome = (request: HomeRequest, work: (place: Place) => HomeOutcome): HomeOutcome => {
  const home = agentHome(request.account, request.name);
  if (typeof home !== 'string') return stopped(home);
  const dir = resolvedStoreDir(join(request.account, home), request.storeDirOf);
  if (typeof dir !== 'string') return stopped(dir);
  // The store is written outside every run, so in the home it would change the home before any confirmation.
  const real = resolvedStoreDir(dir, physical);
  if (typeof real !== 'string') return stopped(real);
  const below = relative(realpathSync(join(request.account, home)), real);
  if (below !== '..' && !below.startsWith(`..${sep}`) && !isAbsolute(below))
    return stopped({ code: 'bots.store-in-home', params: { path: dir } });
  const store = openStore(dir, request.clock);
  if (!store.ok) return stopped(store.refusal);
  try {
    return work({ home, store: store.value });
  } finally {
    store.value.close();
  }
};

/** How a plan loosens the home's permissions, each with the operation's path. */
const planLoosening = (home: string, plan: PlanPreview): Loosening[] =>
  plan.operations.flatMap(({ path, before, after }) =>
    // By the file's key, as a case-insensitive disk takes `Settings.json` for `settings.json`.
    loosening(fileKey(path.slice(home.length + 1)), before, after).map(({ key, rule }) => ({ path, key, rule })),
  );

/** The plan as shown, and what planning it reported. */
export interface Shown {
  action: BotHomeRun['action'];
  snapshot: string | null;
  plan: PlanPreview;
  findings: Finding[];
}

/**
 * Shows the plan without `yes`; with it, refuses a plan that loosens the home's permissions until `loosen` confirms it a
 * second time, then writes it.
 */
export const confirmed = (request: HomeRequest, home: string, shown: Shown, write: () => Applied): HomeOutcome => {
  const { action, snapshot, plan, findings } = shown;
  const result: BotHomeRun = {
    name: request.name,
    action,
    snapshot,
    plan,
    loosening: planLoosening(home, plan),
    applied: false,
    run: null,
  };
  if (!request.yes) return { result, findings, refusal: null };
  if (result.loosening.length > 0 && !request.loosen) {
    return { result, findings, refusal: { code: 'bots.loosening-unconfirmed', params: {} } };
  }
  const done = write();
  return {
    result: { ...result, applied: done.refusal === null, run: done.run },
    findings: [...findings, ...done.findings],
    refusal: done.refusal,
  };
};
