import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { invocation, located, runner } from './command.ts';

describe('located', () => {
  it('finds the command in the absolute folders of PATH only, never in a relative one', () => {
    const files = new Set(['bin/cedarloom', '/usr/local/bin/cedarloom', '/opt/bin/cedarloom']);
    const found = located('cedarloom', 'linux', '.:bin:/home/me/bin:/usr/local/bin:/opt/bin', (path) =>
      files.has(path),
    );
    expect(found).toBe('/usr/local/bin/cedarloom');
  });

  it("finds npm's cedarloom.cmd on Windows and skips the working folder's", () => {
    const files = new Set(['.\\cedarloom.cmd', 'C:\\Users\\me\\AppData\\Roaming\\npm\\cedarloom.cmd']);
    const path = '.;C:\\Windows\\System32;C:\\Users\\me\\AppData\\Roaming\\npm';
    expect(located('cedarloom', 'win32', path, (file) => files.has(file))).toBe(
      'C:\\Users\\me\\AppData\\Roaming\\npm\\cedarloom.cmd',
    );
  });

  it('finds nothing where no absolute folder holds it', () => {
    expect(located('cedarloom', 'darwin', undefined, () => true)).toBeUndefined();
  });
});

describe('invocation', () => {
  it('starts a .cmd through cmd by its full path, with the arguments verbatim', () => {
    expect(invocation('C:\\Program Files\\npm\\cedarloom.cmd', ['queue', '--json'], 'D:\\Windows')).toEqual({
      command: 'D:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/s', '/c', '""C:\\Program Files\\npm\\cedarloom.cmd" queue --json"'],
      verbatim: true,
    });
  });
});

describe('runner', () => {
  it('answers the output and exit status of the command run with the arguments', async () => {
    const script = 'console.log(process.argv.slice(1).join(" ")); console.error("warned"); process.exitCode = 1';
    const node = runner(() => process.execPath);
    expect(await node(['-e', script, 'queue', '--json'], tmpdir())).toEqual({
      status: 1,
      stdout: 'queue --json\n',
      stderr: 'warned\n',
    });
  });

  it('answers missing and runs nothing where the command is not found', async () => {
    expect(await runner(() => undefined)(['--json'], tmpdir())).toBe('missing');
  });
});
