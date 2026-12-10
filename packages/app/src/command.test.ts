import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { runner } from './command.ts';

describe('runner', () => {
  it('answers the output and exit status of the command run with the arguments', async () => {
    const script = 'console.log(process.argv.slice(1).join(" ")); console.error("warned"); process.exitCode = 1';
    const node = runner(process.execPath, ['-e', script]);
    expect(await node(['queue', '--json'], tmpdir())).toEqual({
      status: 1,
      stdout: 'queue --json\n',
      stderr: 'warned\n',
    });
  });

  it('answers missing for a command that is not installed', async () => {
    expect(await runner('cedarloom-not-installed')(['--json'], tmpdir())).toBe('missing');
  });
});
