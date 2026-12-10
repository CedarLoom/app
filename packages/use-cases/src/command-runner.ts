import { execFile } from 'node:child_process';

/** What a finished command printed, and its exit code. */
export interface Executed {
  exitCode: number;
  stdout: string;
  stderr: string;
}

/** Runs one of the commands the app reads; null when it is not installed. */
export type Exec = (command: 'cedarloom' | 'gh', args: readonly string[]) => Promise<Executed | null>;

/**
 * Runs a command from the PATH in cwd, without a shell, so no argument is parsed again; a command killed by its timeout
 * or over the output limit rejects.
 */
// shortcut: on Windows npm installs cedarloom as a .cmd file, which execFile cannot start without a shell; add a cmd.exe path when the watcher runs there.
export const execIn =
  (cwd: string): Exec =>
  (command, args) =>
    new Promise((resolve, reject) => {
      execFile(command, args, { cwd, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
        if (error === null) resolve({ exitCode: 0, stdout, stderr });
        else if (error.code === 'ENOENT') resolve(null);
        else if (typeof error.code === 'number') resolve({ exitCode: error.code, stdout, stderr });
        else reject(error);
      });
    });
