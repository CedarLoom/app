// Line coverage of the lines a change adds or edits, from vitest's lcov report and a zero-context git diff.
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';

/** Floor for the changed lines in percent; raise it when coverage rises, never lower it. */
const FLOOR = 80;

/** The hit count of each measured line, per file. */
function lineHits(lcov: string): Map<string, Map<number, number>> {
  const hits = new Map<string, Map<number, number>>();
  let lines = new Map<number, number>();
  for (const row of lcov.split('\n')) {
    if (row.startsWith('SF:')) hits.set(row.slice(3), (lines = new Map()));
    const da = /^DA:(\d+),(\d+)/.exec(row);
    if (da) lines.set(Number(da[1]), Number(da[2]));
  }
  return hits;
}

/** Counts the changed lines that lcov measures and those of them a test ran. */
export function changedLineCoverage(lcov: string, diff: string): { covered: number; total: number } {
  const hits = lineHits(lcov);
  let covered = 0;
  let total = 0;
  let file: Map<number, number> | undefined;
  for (const row of diff.split('\n')) {
    if (row.startsWith('+++ ')) file = hits.get(row.replace(/^\+\+\+ b\//, ''));
    const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(row);
    if (!hunk || !file) continue;
    const start = Number(hunk[1]);
    for (let line = start; line < start + Number(hunk[2] ?? 1); line++) {
      const count = file.get(line);
      if (count === undefined) continue;
      total++;
      if (count > 0) covered++;
    }
  }
  return { covered, total };
}

if (import.meta.main) {
  const base = process.env['COVERAGE_BASE'] ?? 'origin/main';
  const diff = execFileSync('git', ['diff', '--unified=0', '--no-color', '--no-ext-diff', '--merge-base', base], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const { covered, total } = changedLineCoverage(await readFile('coverage/lcov.info', 'utf8'), diff);
  const percent = total === 0 ? 100 : (100 * covered) / total;
  console.log(
    `Changed lines against ${base}: ${covered} of ${total} covered (${percent.toFixed(2)}%, floor ${FLOOR}%).`,
  );
  if (percent < FLOOR) process.exit(1);
}
