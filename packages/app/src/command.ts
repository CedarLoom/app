import { execFile } from 'node:child_process';
import { posix, win32 } from 'node:path';

/** What a command run left: its exit status (null when a signal or the timeout ended it) and output, or that it is not installed. */
export type Ran = { status: number | null; stdout: string; stderr: string } | 'missing';

/** Runs the cedarloom command in the project's folder. */
export type Cedarloom = (args: readonly string[]) => Promise<Ran>;

/** Runs a command with the given arguments in a folder. */
export type Runner = (args: readonly string[], cwd: string) => Promise<Ran>;

// The slowest read, cedarloom doctor, takes seconds per watched repository.
const TIMEOUT_MS = 120_000;

/**
 * The file of the command `name` in the absolute folders of `pathVariable`, the first that holds it; npm installs
 * `name.cmd` on Windows. A relative folder, and the working folder, which Windows searches first for a bare name, never
 * count: the working folder is the project, which may ship a file of that name.
 */
export const located = (
  name: string,
  platform: NodeJS.Platform,
  pathVariable: string | undefined,
  isFile: (path: string) => boolean,
): string | undefined => {
  const path = platform === 'win32' ? win32 : posix;
  const files = platform === 'win32' ? [`${name}.exe`, `${name}.cmd`] : [name];
  return (pathVariable ?? '')
    .split(path.delimiter)
    .filter((folder) => path.isAbsolute(folder))
    .flatMap((folder) => files.map((file) => path.join(folder, file)))
    .find(isFile);
};

/**
 * How to start `file` with `args`: a `.cmd` through cmd by its full path, whose arguments reach it verbatim, so each
 * argument must hold no character cmd reads; anything else directly.
 */
export const invocation = (
  file: string,
  args: readonly string[],
  systemRoot: string | undefined,
): { command: string; args: string[]; verbatim: boolean } => {
  if (!file.toLowerCase().endsWith('.cmd')) return { command: file, args: [...args], verbatim: false };
  const command = win32.join(systemRoot || 'C:\\Windows', 'System32', 'cmd.exe');
  // /s strips the outer quotes, which keep a path with spaces whole.
  return { command, args: ['/d', '/s', '/c', `""${file}" ${args.join(' ')}"`], verbatim: true };
};

/** A runner of the file `find` names at each run, or `'missing'` when it names none. */
export const runner =
  (find: () => string | undefined, systemRoot?: string): Runner =>
  (args, cwd) => {
    const file = find();
    if (file === undefined) return Promise.resolve('missing');
    const started = invocation(file, args, systemRoot);
    const options = {
      cwd,
      timeout: TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
      windowsVerbatimArguments: started.verbatim,
    };
    return new Promise((resolve, reject) => {
      const child = execFile(started.command, started.args, options, (error, stdout, stderr) => {
        if (error === null) return resolve({ status: 0, stdout, stderr });
        if (typeof error.code === 'number') return resolve({ status: error.code, stdout, stderr });
        // A signal or the timeout ended it; any other error is a spawn that failed.
        if (error.signal != null || error.killed === true) return resolve({ status: null, stdout, stderr });
        reject(error);
      });
      // A read of stdin gets its end at once instead of waiting for the timeout.
      child.stdin?.end();
    });
  };
