import { describe, it, expect } from 'vitest';
import { formatReport } from '../src/report';
import { RunBlocksResult, ShellStep, Step } from '../src/run';
import { CommandResult } from '../src/shell';

const base = '/proj';
const cmd = (over: Partial<CommandResult> = {}): CommandResult => ({
  exitCode: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  interrupted: false,
  ...over,
});
const shell = (over: Partial<ShellStep> = {}): ShellStep => ({
  kind: 'shell',
  block: 1,
  command: 'ls',
  status: 'done',
  ...over,
});
const report = (steps: Step[], ok = true): string =>
  formatReport({
    baseDir: base,
    preErrors: [],
    steps,
    commandsLaunched: 1,
    ok,
  } satisfies RunBlocksResult);

describe('formatReport', () => {
  it('includes command, exit code and stdout', () => {
    const out = report([
      shell({
        command: 'grep -rn foo src',
        result: cmd({ stdout: 'src/a.ts:1:foo\n' }),
      }),
    ]);
    expect(out).toContain('# codepicker apply report');
    expect(out).toContain('$ grep -rn foo src');
    expect(out).toContain('exit code: 0');
    expect(out).toContain('stdout');
    expect(out).toContain('src/a.ts:1:foo');
  });

  it('omits empty stderr', () => {
    const out = report([shell({ result: cmd({ stdout: 'x' }) })]);
    expect(out).not.toContain('stderr');
  });

  it('describes rejected, interrupted, timed out and not run steps', () => {
    const out = report(
      [
        shell({
          command: 'a',
          result: cmd({ exitCode: null, timedOut: true }),
          status: 'failed',
        }),
        shell({
          command: 'b',
          result: cmd({ exitCode: null, interrupted: true }),
          status: 'interrupted',
        }),
        shell({ command: 'c', status: 'rejected' }),
        shell({ command: 'd', status: 'not-run' }),
      ],
      false,
    );
    expect(out).toContain('timed out');
    expect(out).toContain('interrupted by the user');
    expect(out).toContain('rejected by the user; nothing after it was run');
    expect(out).toContain('not run');
  });

  it('lists file paths relative to baseDir and file errors with block numbers', () => {
    const out = report(
      [
        {
          kind: 'files',
          blocks: [1],
          status: 'done',
          result: {
            created: ['/proj/src/new.ts'],
            updated: ['/proj/a.ts'],
            skipped: [],
            errors: [],
            writeErrors: [],
          },
        },
        {
          kind: 'files',
          blocks: [3],
          status: 'failed',
          result: {
            created: [],
            updated: [],
            skipped: [],
            errors: [{ block: 3, path: 'b.ts', cause: 'old_string not found' }],
            writeErrors: [],
          },
        },
      ],
      false,
    );
    expect(out).toContain('src/new.ts');
    expect(out).not.toContain('/proj/src/new.ts');
    expect(out).toContain('a.ts');
    expect(out).toContain('#3 b.ts: old_string not found');
  });

  it('truncates output over 30000 chars', () => {
    const big = 'a'.repeat(30010);
    const out = report([shell({ result: cmd({ stdout: big }) })]);
    expect(out).toContain('a'.repeat(30000));
    expect(out).not.toContain('a'.repeat(30001));
    expect(out).toContain('[10 characters truncated]');
  });

  it('counts output dropped during capture', () => {
    const out = report([
      shell({ result: cmd({ stdout: 'abc', stdoutOmitted: 500 }) }),
    ]);
    expect(out).toContain('[500 characters truncated]');
  });

  it('uses a fence longer than backticks in output', () => {
    const out = report([shell({ result: cmd({ stdout: 'x\n`````\ny\n' }) })]);
    expect(out).toMatch(/^`{6,}/m);
  });

  it('writes a summary line', () => {
    expect(report([shell()])).toContain('All steps completed.');
    expect(
      report(
        [shell(), shell({ status: 'failed', result: cmd({ exitCode: 1 }) })],
        false,
      ),
    ).toContain('Stopped at step 2.');
  });
});
