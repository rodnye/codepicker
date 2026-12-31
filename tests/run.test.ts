import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, readFile, writeFile, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import os from 'os';
import path from 'path';
import { parseBlocks } from '../src/commands/apply';
import { runBlocks, ConfirmAnswer } from '../src/run';

const bt = (n: number) => '`'.repeat(n);
const fileBlock = (p: string, content: string) =>
  `${bt(5)}\n// ${p}\n${content}\n${bt(5)}`;
const editBlock = (obj: unknown) =>
  `${bt(5)}@codepicker-edit\n${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n${bt(5)}`;
const shellBlock = (command: string) =>
  `${bt(5)}@codepicker-shell\n${JSON.stringify({ command })}\n${bt(5)}`;
const doc = (...blocks: string[]) => blocks.join('\nnoise\n');

describe.skipIf(process.platform === 'win32')('runBlocks', () => {
  let dir: string;
  const cwd = process.cwd();
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'codepicker-run-'));
  });
  afterEach(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true, force: true });
  });

  const read = (p: string) => readFile(path.join(dir, p), 'utf-8');
  const exists = (p: string) => existsSync(path.join(dir, p));
  const answers = (...a: ConfirmAnswer[]) => {
    const fn = vi.fn();
    a.forEach((x) => fn.mockResolvedValueOnce(x));
    fn.mockResolvedValue('yes');
    return fn;
  };
  const run = (input: string, confirm = answers(), dryRun = false) =>
    runBlocks(parseBlocks(input), dir, { confirm, dryRun });

  it('runs steps in document order', async () => {
    const result = await run(
      doc(
        fileBlock('a.ts', 'let x = 1;'),
        shellBlock('mv a.ts b.ts'),
        editBlock({ file_path: 'b.ts', old_string: 'x', new_string: 'y' }),
      ),
    );
    expect(result.steps.map((s) => s.status)).toEqual(['done', 'done', 'done']);
    expect(await read('b.ts')).toBe('let y = 1;');
    expect(exists('a.ts')).toBe(false);
    expect(result.commandsLaunched).toBe(1);
    expect(result.ok).toBe(true);
  });

  it('groups consecutive file blocks into one step', async () => {
    await writeFile(path.join(dir, 'e.ts'), 'old');
    const result = await run(
      doc(
        fileBlock('a.ts', 'a'),
        editBlock({ file_path: 'e.ts', old_string: 'old', new_string: 'new' }),
        shellBlock('true'),
        fileBlock('c.ts', 'c'),
      ),
    );
    expect(result.steps.map((s) => s.kind)).toEqual([
      'files',
      'shell',
      'files',
    ]);
    expect(result.steps[0]).toMatchObject({ blocks: [1, 2] });
    expect(result.steps[1]).toMatchObject({ block: 3, command: 'true' });
    expect(result.steps[2]).toMatchObject({ blocks: [4] });
  });

  it('produces no empty files steps', async () => {
    const result = await run(doc(shellBlock('true'), shellBlock('true')));
    expect(result.steps.map((s) => s.kind)).toEqual(['shell', 'shell']);
  });

  it('stops after a failing command', async () => {
    const result = await run(doc(shellBlock('exit 2'), fileBlock('c.ts', 'c')));
    expect(result.steps.map((s) => s.status)).toEqual(['failed', 'not-run']);
    expect(exists('c.ts')).toBe(false);
    expect(result.ok).toBe(false);
  });

  it('stops after a rejection', async () => {
    const result = await run(
      doc(shellBlock('touch marker'), fileBlock('c.ts', 'c')),
      answers('no'),
    );
    expect(result.steps.map((s) => s.status)).toEqual(['rejected', 'not-run']);
    expect(exists('marker')).toBe(false);
    expect(exists('c.ts')).toBe(false);
    expect(result.commandsLaunched).toBe(0);
    expect(result.ok).toBe(false);
  });

  it("stops asking after 'all'", async () => {
    const confirm = answers('all');
    const result = await run(
      doc(
        shellBlock('touch m1'),
        shellBlock('touch m2'),
        shellBlock('touch m3'),
      ),
      confirm,
    );
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(['m1', 'm2', 'm3'].every(exists)).toBe(true);
    expect(result.commandsLaunched).toBe(3);
  });

  it('passes the block and its document number to confirm', async () => {
    const confirm = answers('yes');
    await run(doc(fileBlock('a.ts', 'a'), shellBlock('true')), confirm);
    expect(confirm).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'shell', command: 'true' }),
      2,
    );
  });

  it('stops on interrupt from confirm', async () => {
    const result = await run(
      doc(shellBlock('true'), shellBlock('true')),
      answers('interrupt'),
    );
    expect(result.steps.map((s) => s.status)).toEqual([
      'interrupted',
      'not-run',
    ]);
  });

  it('stops when a files step fails validation', async () => {
    await writeFile(path.join(dir, 'e.ts'), 'content');
    const result = await run(
      doc(
        shellBlock('true'),
        editBlock({
          file_path: 'e.ts',
          old_string: 'missing',
          new_string: 'x',
        }),
        shellBlock('touch marker'),
      ),
    );
    expect(result.steps.map((s) => s.status)).toEqual([
      'done',
      'failed',
      'not-run',
    ]);
    const files = result.steps[1];
    expect(files.kind === 'files' && files.result?.errors).toEqual([
      expect.objectContaining({ block: 2, cause: 'old_string not found' }),
    ]);
    expect(exists('marker')).toBe(false);
  });

  it('catches invalid JSON anywhere before running anything', async () => {
    const confirm = answers();
    const result = await run(
      doc(
        fileBlock('a.ts', 'a'),
        shellBlock('touch marker'),
        editBlock('not json'),
      ),
      confirm,
    );
    expect(result.preErrors).toEqual([expect.objectContaining({ block: 3 })]);
    expect(result.steps.every((s) => s.status === 'not-run')).toBe(true);
    expect(exists('a.ts')).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
  });

  it('catches path traversal anywhere before running anything', async () => {
    const confirm = answers();
    const result = await run(
      doc(shellBlock('touch marker'), fileBlock('../x.ts', 'x')),
      confirm,
    );
    expect(result.preErrors).toEqual([
      { block: 2, path: '../x.ts', cause: 'path traversal blocked' },
    ]);
    expect(confirm).not.toHaveBeenCalled();
    expect(exists('marker')).toBe(false);
  });

  it('dry-run validates only the files before the first command', async () => {
    const confirm = answers();
    const result = await run(
      doc(
        fileBlock('a.ts', 'a'),
        shellBlock('touch m'),
        fileBlock('b.ts', 'b'),
      ),
      confirm,
      true,
    );
    expect(result.steps.map((s) => s.status)).toEqual([
      'done',
      'dry-run',
      'not-validated',
    ]);
    expect(exists('a.ts') || exists('b.ts') || exists('m')).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    expect(result.commandsLaunched).toBe(0);
    expect(result.ok).toBe(true);
  });

  it('runs commands in a relative baseDir', async () => {
    process.chdir(dir);
    await mkdir('sub');
    const result = await runBlocks(
      parseBlocks(doc(fileBlock('x.ts', 'x'), shellBlock('ls'))),
      'sub',
      { confirm: answers() },
    );
    expect(result.baseDir).toBe(path.resolve('sub'));
    const step = result.steps[1];
    expect(step.kind === 'shell' && step.result?.stdout).toContain('x.ts');
  });
});
