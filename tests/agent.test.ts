import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'fs/promises';
import os from 'os';
import path from 'path';
import { PassThrough } from 'stream';
import clipboard from 'clipboardy';
import { runAgent } from '../src/commands/agent';
import { runBlocks } from '../src/run';

vi.mock('clipboardy', () => ({ default: { read: vi.fn(), write: vi.fn() } }));

const bt = '`````';
const fileBlock = (p: string, c: string) => `${bt}\n// ${p}\n${c}\n${bt}`;
const shellBlock = (command: string) =>
  `${bt}@codepicker-shell\n${JSON.stringify({ command })}\n${bt}`;

describe('runAgent', () => {
  let dir: string;
  let board: string;
  let input: PassThrough & { isTTY?: boolean };
  let agent: Promise<void>;
  const execute = vi.fn();

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'codepicker-agent-'));
    board = '';
    vi.resetAllMocks();
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.mocked(clipboard.read).mockImplementation(async () => board);
    vi.mocked(clipboard.write).mockImplementation(async (text) => {
      board = text;
    });
    execute.mockImplementation((blocks) =>
      runBlocks(blocks, dir, { confirm: async () => 'all' }),
    );
    input = new PassThrough();
  });

  afterEach(async () => {
    input.end();
    await agent;
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  const start = async (yes = true) => {
    agent = runAgent({
      yes,
      execute,
      input: input as unknown as NodeJS.ReadStream,
      interval: 5,
    });
    await vi.waitFor(() => expect(board).toContain('## Request'));
  };
  const settle = () => new Promise((r) => setTimeout(r, 40));
  const waitForReport = () =>
    vi.waitFor(() =>
      expect(board.startsWith('# codepicker apply report')).toBe(true),
    );

  it('copies the harness and does not run it', async () => {
    await start();
    await settle();
    expect(board).toContain('# Codepicker Agent Harness');
    expect(execute).not.toHaveBeenCalled();
  });

  it('applies each new response once and copies the report back', async () => {
    await start();
    board = fileBlock('a.txt', 'one');
    await waitForReport();
    await settle();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(await readFile(path.join(dir, 'a.txt'), 'utf-8')).toBe('one');

    board = fileBlock('a.txt', 'two');
    await waitForReport();
    expect(execute).toHaveBeenCalledTimes(2);
    expect(await readFile(path.join(dir, 'a.txt'), 'utf-8')).toBe('two');
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('with sound %s rings %i time(s) per run', async (sound, times) => {
    const write = vi.spyOn(process.stdout, 'write');
    agent = runAgent({
      yes: true,
      sound,
      execute,
      input: input as unknown as NodeJS.ReadStream,
      interval: 5,
    });
    await vi.waitFor(() => expect(board).toContain('## Request'));
    board = fileBlock('a.txt', 'one');
    await waitForReport();
    await settle();
    const bells = write.mock.calls.filter(([chunk]) => chunk === '\x07');
    expect(bells).toHaveLength(times);
  });

  it('ignores content without blocks', async () => {
    await start();
    board = 'All done!';
    await settle();
    expect(execute).not.toHaveBeenCalled();
    expect(board).toBe('All done!');
  });

  it('does not run shell blocks without -y outside a terminal', async () => {
    await start(false);
    board = shellBlock('echo hi');
    await settle();
    expect(execute).not.toHaveBeenCalled();
  });

  it('stops on Ctrl+D (end of input)', async () => {
    await start();
    input.end();
    await expect(agent).resolves.toBeUndefined();
  });

  it('stops on SIGINT', async () => {
    await start();
    process.emit('SIGINT');
    await expect(agent).resolves.toBeUndefined();
  });
});
