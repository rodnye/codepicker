import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, rm, writeFile } from 'fs/promises';
import { existsSync } from 'fs';
import os from 'os';
import path from 'path';
import clipboard from 'clipboardy';
import { main } from '../src/main';

vi.mock('clipboardy', () => ({ default: { read: vi.fn(), write: vi.fn() } }));

const bt = '`````';
const fileBlock = (p: string, c: string) => `${bt}\n// ${p}\n${c}\n${bt}`;
const shellBlock = (command: string) =>
  `${bt}@codepicker-shell\n${JSON.stringify({ command })}\n${bt}`;

describe.skipIf(process.platform === 'win32')(
  'apply CLI with shell blocks',
  () => {
    let dir: string;
    const argv = process.argv;

    beforeEach(async () => {
      dir = await mkdtemp(path.join(os.tmpdir(), 'codepicker-cli-'));
      vi.resetAllMocks();
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    });
    afterEach(async () => {
      process.argv = argv;
      process.exitCode = undefined;
      vi.restoreAllMocks();
      await rm(dir, { recursive: true, force: true });
    });

    const exists = (p: string) => existsSync(path.join(dir, p));
    const apply = async (doc: string, ...flags: string[]) => {
      const md = path.join(dir, 'answer.md');
      await writeFile(md, doc);
      process.argv = ['node', 'codepicker', 'apply', md, '-d', dir, ...flags];
      await main();
    };
    const applyFromClipboard = async (doc: string, ...flags: string[]) => {
      vi.mocked(clipboard.read).mockResolvedValue(doc);
      process.argv = ['node', 'codepicker', 'apply', '-c', '-d', dir, ...flags];
      await main();
    };
    const docWithShell = [
      fileBlock('a.txt', 'a'),
      shellBlock('echo hi > b.txt; echo hi'),
    ].join('\n');

    it('-y runs commands and writes files', async () => {
      await apply(docWithShell, '-y');
      expect(exists('a.txt')).toBe(true);
      expect(exists('b.txt')).toBe(true);
      expect(process.exitCode).toBeUndefined();
    });

    it('refuses shell blocks without -y when stdin is not a TTY', async () => {
      await apply(docWithShell);
      expect(process.exitCode).toBe(1);
      expect(exists('a.txt')).toBe(false);
      expect(exists('b.txt')).toBe(false);
    });

    it('sets exit code 1 when a command fails', async () => {
      await apply(shellBlock('exit 4'), '-y');
      expect(process.exitCode).toBe(1);
    });

    it('-c -y copies the report when a command ran', async () => {
      await applyFromClipboard(docWithShell, '-y');
      expect(clipboard.write).toHaveBeenCalledTimes(1);
      const report = vi.mocked(clipboard.write).mock.calls[0][0];
      expect(report).toContain('# codepicker apply report');
      expect(report).toContain('hi');
    });

    it('-c --dry-run leaves the clipboard untouched', async () => {
      await applyFromClipboard(docWithShell, '--dry-run');
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(exists('a.txt')).toBe(false);
    });

    it('-c leaves the clipboard untouched on phase 0 errors', async () => {
      await applyFromClipboard(
        [shellBlock('echo hi'), `${bt}@codepicker-edit\nnot json\n${bt}`].join(
          '\n',
        ),
        '-y',
      );
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    });

    it('-c leaves the clipboard untouched without shell blocks', async () => {
      await applyFromClipboard(fileBlock('a.txt', 'a'));
      expect(clipboard.write).not.toHaveBeenCalled();
      expect(exists('a.txt')).toBe(true);
    });
  },
);
