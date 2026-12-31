import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, writeFile, readFile, mkdir } from 'fs/promises';
import os from 'os';
import path from 'path';
import {
  parseBlocks,
  parseCodeBlocks,
  applyBlocks,
} from '../src/commands/apply';

const bt = (n: number) => '`'.repeat(n);
const editBlock = (obj: unknown, n = 5) =>
  `${bt(n)}@codepicker-edit\n${JSON.stringify(obj, null, 2)}\n${bt(n)}`;

describe('parseBlocks', () => {
  it('parses an edit block', () => {
    const blocks = parseBlocks(
      editBlock({
        file_path: 'src/a.ts',
        old_string: 'let x = 7;',
        new_string: 'let y = 7;',
      }),
    );
    expect(blocks).toEqual([
      {
        kind: 'edit',
        filePath: 'src/a.ts',
        oldString: 'let x = 7;',
        newString: 'let y = 7;',
        replaceAll: false,
      },
    ]);
  });

  it('keeps document order across file and edit blocks with noise', () => {
    const input = [
      'Here is the change:',
      `${bt(5)}ts\n// a.ts\nconst a = 1;\n${bt(5)}`,
      'and an edit:',
      editBlock({ file_path: 'b.ts', old_string: 'x', new_string: 'y' }),
      `${bt(3)}\n// c.ts\nc\n${bt(3)}`,
    ].join('\n');

    const blocks = parseBlocks(input);
    expect(blocks.map((b) => [b.kind, b.filePath])).toEqual([
      ['file', 'a.ts'],
      ['edit', 'b.ts'],
      ['file', 'c.ts'],
    ]);
  });

  it('parses replace_all', () => {
    const [b] = parseBlocks(
      editBlock({
        file_path: 'a',
        old_string: 'x',
        new_string: 'y',
        replace_all: true,
      }),
    );
    expect(b).toMatchObject({ replaceAll: true });
  });

  it('accepts triple backtick fences', () => {
    const blocks = parseBlocks(
      editBlock({ file_path: 'a', old_string: 'x', new_string: 'y' }, 3),
    );
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe('edit');
  });

  it('reports invalid JSON as an invalid edit block', () => {
    const [b] = parseBlocks(`${bt(5)}@codepicker-edit\n{nope\n${bt(5)}`);
    expect(b.kind).toBe('edit');
    expect(b).toHaveProperty('error');
    expect((b as { error: string }).error).toMatch(/invalid JSON/);
  });

  it.each([
    [{ old_string: 'x', new_string: 'y' }, /file_path/],
    [{ file_path: 'a', new_string: 'y' }, /old_string/],
    [{ file_path: 'a', old_string: '', new_string: 'y' }, /old_string/],
    [{ file_path: 'a', old_string: 'x' }, /new_string/],
    [
      { file_path: 'a', old_string: 'x', new_string: 'y', replace_all: 'yes' },
      /replace_all/,
    ],
    [{ file_path: 'a', old_string: 'x', new_string: 'x' }, /identical/],
    [['not', 'an', 'object'], /object/],
  ])('validates fields: %j', (obj, re) => {
    const [b] = parseBlocks(editBlock(obj));
    expect((b as { error: string }).error).toMatch(re);
  });

  it('keeps file_path on invalid blocks when present', () => {
    const [b] = parseBlocks(editBlock({ file_path: 'a.ts', old_string: 'x' }));
    expect(b.filePath).toBe('a.ts');
  });

  it('parseCodeBlocks ignores edit blocks', () => {
    const input = [
      `${bt(5)}ts\n// a.ts\nconst a = 1;\n${bt(5)}`,
      editBlock({ file_path: 'b.ts', old_string: 'x', new_string: 'y' }),
    ].join('\n');
    expect(parseCodeBlocks(input)).toEqual([
      { filePath: 'a.ts', content: 'const a = 1;', isBinary: false },
    ]);
  });
});

describe('applyBlocks', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'codepicker-'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const read = (p: string) => readFile(path.join(dir, p), 'utf-8');
  const put = async (p: string, content: string | Buffer) => {
    await mkdir(path.dirname(path.join(dir, p)), { recursive: true });
    await writeFile(path.join(dir, p), content);
  };
  const run = (input: string, dryRun = false) =>
    applyBlocks(parseBlocks(input), dir, { dryRun });

  it('applies a single edit', async () => {
    await put('a.ts', 'let x = 7;\nconsole.log(x);\n');
    const result = await run(
      editBlock({
        file_path: 'a.ts',
        old_string: 'let x = 7;',
        new_string: 'let y = 7;',
      }),
    );
    expect(result.errors).toEqual([]);
    expect(result.updated).toEqual([path.join(dir, 'a.ts')]);
    expect(await read('a.ts')).toBe('let y = 7;\nconsole.log(x);\n');
  });

  it('accepts absolute paths inside the base dir', async () => {
    await put('a.ts', 'x');
    await run(
      editBlock({
        file_path: path.join(dir, 'a.ts'),
        old_string: 'x',
        new_string: 'y',
      }),
    );
    expect(await read('a.ts')).toBe('y');
  });

  it('applies several edits to the same file in order', async () => {
    await put('a.ts', 'one\ntwo\n');
    await run(
      [
        editBlock({ file_path: 'a.ts', old_string: 'one', new_string: '1' }),
        editBlock({
          file_path: 'a.ts',
          old_string: '1\ntwo',
          new_string: '1\n2',
        }),
      ].join('\n'),
    );
    expect(await read('a.ts')).toBe('1\n2\n');
  });

  it('applies an edit on top of a full file block from the same response', async () => {
    const result = await run(
      [
        `${bt(5)}ts\n// new.ts\nconst a = 1;\n${bt(5)}`,
        editBlock({ file_path: 'new.ts', old_string: '1', new_string: '2' }),
      ].join('\n'),
    );
    expect(result.created).toEqual([path.join(dir, 'new.ts')]);
    expect(await read('new.ts')).toBe('const a = 2;');
  });

  it('fails when old_string is not unique without replace_all', async () => {
    await put('a.ts', 'x x');
    const result = await run(
      editBlock({ file_path: 'a.ts', old_string: 'x', new_string: 'y' }),
    );
    expect(result.errors).toEqual([
      expect.objectContaining({
        block: 1,
        cause: expect.stringMatching(/2 times/),
      }),
    ]);
    expect(await read('a.ts')).toBe('x x');
  });

  it('replaces all occurrences with replace_all', async () => {
    await put('a.ts', 'x x x');
    await run(
      editBlock({
        file_path: 'a.ts',
        old_string: 'x',
        new_string: 'y',
        replace_all: true,
      }),
    );
    expect(await read('a.ts')).toBe('y y y');
  });

  it('does not interpret $ patterns in new_string', async () => {
    await put('a.ts', 'price');
    await run(
      editBlock({
        file_path: 'a.ts',
        old_string: 'price',
        new_string: "$&$1$'",
      }),
    );
    expect(await read('a.ts')).toBe("$&$1$'");
  });

  it('matches CRLF files when the edit uses LF', async () => {
    await put('a.ts', 'a\r\nb\r\nc\r\n');
    const result = await run(
      editBlock({ file_path: 'a.ts', old_string: 'a\nb', new_string: 'A\nB' }),
    );
    expect(result.errors).toEqual([]);
    expect(await read('a.ts')).toBe('A\r\nB\r\nc\r\n');
  });

  it('is all-or-nothing: one failing edit writes nothing', async () => {
    await put('a.ts', 'a');
    await put('b.ts', 'b');
    const result = await run(
      [
        `${bt(5)}ts\n// c.ts\nnew file\n${bt(5)}`,
        editBlock({ file_path: 'a.ts', old_string: 'a', new_string: 'A' }),
        editBlock({
          file_path: 'b.ts',
          old_string: 'missing',
          new_string: 'B',
        }),
      ].join('\n'),
    );
    expect(result.errors).toEqual([
      { block: 3, path: 'b.ts', cause: 'old_string not found' },
    ]);
    expect(result.created).toEqual([]);
    expect(result.updated).toEqual([]);
    expect(await read('a.ts')).toBe('a');
    await expect(read('c.ts')).rejects.toThrow();
  });

  it('collects every error, not just the first', async () => {
    const result = await run(
      [
        editBlock({
          file_path: 'missing.ts',
          old_string: 'a',
          new_string: 'b',
        }),
        `${bt(5)}@codepicker-edit\n{bad\n${bt(5)}`,
        `${bt(5)}ts\n// ../outside.ts\nx\n${bt(5)}`,
      ].join('\n'),
    );
    expect(result.errors.map((e) => [e.block, e.cause])).toEqual([
      [1, 'file not found'],
      [2, expect.stringMatching(/invalid JSON/)],
      [3, 'path traversal blocked'],
    ]);
  });

  it('rejects edits on binary files', async () => {
    await put('img.png', Buffer.from([0, 1, 2, 3]));
    const result = await run(
      editBlock({ file_path: 'img.png', old_string: 'a', new_string: 'b' }),
    );
    expect(result.errors[0].cause).toBe('is binary');
  });

  it('skips binary placeholder blocks without failing', async () => {
    const result = await run(
      [
        `${bt(5)}png\n// logo.png\n// [BINARY FILE] - Size: 0.024 MB\n${bt(5)}`,
        `${bt(5)}ts\n// a.ts\na\n${bt(5)}`,
      ].join('\n'),
    );
    expect(result.errors).toEqual([]);
    expect(result.skipped).toHaveLength(1);
    expect(await read('a.ts')).toBe('a');
  });

  it('dry run validates and reports without writing', async () => {
    await put('a.ts', 'a');
    const result = await run(
      [
        editBlock({ file_path: 'a.ts', old_string: 'a', new_string: 'A' }),
        `${bt(5)}ts\n// b.ts\nb\n${bt(5)}`,
      ].join('\n'),
      true,
    );
    expect(result.updated).toEqual([path.join(dir, 'a.ts')]);
    expect(result.created).toEqual([path.join(dir, 'b.ts')]);
    expect(await read('a.ts')).toBe('a');
    await expect(read('b.ts')).rejects.toThrow();
  });

  it('reports write failures and keeps writing the rest (best effort)', async () => {
    // a directory where a file should go makes writeFile fail
    await mkdir(path.join(dir, 'taken.ts'));
    const result = await run(
      [
        `${bt(5)}ts\n// taken.ts\nx\n${bt(5)}`,
        `${bt(5)}ts\n// ok.ts\nok\n${bt(5)}`,
      ].join('\n'),
    );
    expect(result.errors).toEqual([]);
    expect(result.writeErrors).toEqual([
      expect.objectContaining({ path: path.join(dir, 'taken.ts') }),
    ]);
    expect(await read('ok.ts')).toBe('ok');
  });
});

const shellBlock = (obj: unknown, n = 5) =>
  `${bt(n)}@codepicker-shell\n${typeof obj === 'string' ? obj : JSON.stringify(obj)}\n${bt(n)}`;

describe('parseBlocks with shell blocks', () => {
  it('parses a shell block with default timeout', () => {
    expect(
      parseBlocks(shellBlock({ command: 'rm -r x', description: 'Remove x' })),
    ).toEqual([
      {
        kind: 'shell',
        command: 'rm -r x',
        description: 'Remove x',
        timeout: 120000,
      },
    ]);
  });

  it('keeps document order across file, edit and shell blocks', () => {
    const input = [
      `${bt(5)}ts\n// a.ts\nconst a = 1;\n${bt(5)}`,
      'then run:',
      shellBlock({ command: 'ls' }),
      editBlock({ file_path: 'b.ts', old_string: 'x', new_string: 'y' }),
    ].join('\n');
    expect(parseBlocks(input).map((b) => b.kind)).toEqual([
      'file',
      'shell',
      'edit',
    ]);
  });

  it('ignores unknown shell fields', () => {
    expect(
      parseBlocks(shellBlock({ command: 'ls', run_in_background: true })),
    ).toEqual([{ kind: 'shell', command: 'ls', timeout: 120000 }]);
  });

  it('accepts timeout 600000', () => {
    expect(parseBlocks(shellBlock({ command: 'ls', timeout: 600000 }))).toEqual(
      [{ kind: 'shell', command: 'ls', timeout: 600000 }],
    );
  });

  it.each([
    ['not json'],
    [[]],
    [{}],
    [{ command: '' }],
    [{ command: 'ls', description: 3 }],
    [{ command: 'ls', timeout: 0 }],
    [{ command: 'ls', timeout: 600001 }],
    [{ command: 'ls', timeout: '5' }],
  ])('rejects invalid shell body %j', (body) => {
    const blocks = parseBlocks(shellBlock(body));
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe('shell');
    expect(blocks[0]).toHaveProperty('error', expect.any(String));
  });

  it('parseCodeBlocks ignores shell blocks', () => {
    const input = [
      `${bt(5)}\n// a.ts\na\n${bt(5)}`,
      shellBlock({ command: 'ls' }),
    ].join('\n');
    expect(parseCodeBlocks(input).map((f) => f.filePath)).toEqual(['a.ts']);
  });
});

describe('applyBlocks with shell blocks', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'codepicker-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('reports shell blocks as errors and writes nothing', async () => {
    const input = [
      `${bt(5)}\n// a.ts\na\n${bt(5)}`,
      shellBlock({ command: 'ls' }),
    ].join('\n');
    const result = await applyBlocks(parseBlocks(input), dir);
    expect(result.errors).toEqual([
      { block: 2, cause: 'shell blocks are not supported by applyBlocks' },
    ]);
    await expect(readFile(path.join(dir, 'a.ts'), 'utf-8')).rejects.toThrow();
  });
});
