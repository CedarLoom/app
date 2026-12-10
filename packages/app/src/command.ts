import { execFile } from 'node:child_process';

/** What a command run left: its exit status (null when a signal or the timeout ended it) and output, or that it is not installed. */
export type Ran = { status: number | null; stdout: string; stderr: string } | 'missing';

/** Runs the cedarloom command in the project's folder. */
export type Cedarloom = (args: readonly string[]) => Promise<Ran>;

/** Runs a command with the given arguments in a folder. */
export type Runner = (args: readonly string[], cwd: string) => Promise<Ran>;

// The slowest read, cedarloom doctor, takes seconds per watched repository.
const TIMEOUT_MS = 120_000;

/**
 * A runner of `command` after `prefix`; `shell` only for npm's `.cmd` shims on Windows, which Node runs through a shell,
 * so each argument must hold no shell character.
 */
export const runner =
  (command: string, prefix: readonly string[] = [], shell = false): Runner =>
  (args, cwd) =>
    new Promise((resolve, reject) => {
      execFile(
        command,
        [...prefix, ...args],
        { cwd, shell, timeout: TIMEOUT_MS, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          if (error === null) return resolve({ status: 0, stdout, stderr });
          if (error.code === 'ENOENT') return resolve('missing');
          if (typeof error.code === 'number') return resolve({ status: error.code, stdout, stderr });
          // A signal or the timeout ended it; any other error is a spawn that failed.
          if (error.signal != null || error.killed === true) return resolve({ status: null, stdout, stderr });
          reject(error);
        },
      );
    });
