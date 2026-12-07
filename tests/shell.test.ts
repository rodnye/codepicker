import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, rm, realpath } from 'fs/promises';
import { existsSync } from 'fs';
import os from 'os';
import path from 'path';
import { runCommand, commandSucceeded, OUTPUT_LIMIT } from '../src/shell';

const posix = process.platform !== 'win32';

describe('runCommand', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), 'codepicker-shell-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  const run = (command: string, extra: Record<string, unknown> = {}) =>
    runCommand(command, { cwd: dir, timeout: 5000, ...extra });

  it('captures stdout and exit code 0', async () => {
    const r = await run('echo hi');
    expect(r.stdout).toBe('hi\n');
    expect(r.exitCode).toBe(0);
    expect(commandSucceeded(r)).toBe(true);
  });

  it.skipIf(!posix)('captures stderr and non-zero exit', async () => {
    const r = await run('echo err >&2; exit 3');
    expect(r.stderr).toBe('err\n');
    expect(r.exitCode).toBe(3);
    expect(commandSucceeded(r)).toBe(false);
  });

  it.skipIf(!posix)('runs in cwd', async () => {
    const r = await run('pwd');
    expect(r.stdout.trim()).toBe(await realpath(dir));
  });

  it.skipIf(!existsSync('/bin/bash'))('uses bash when available', async () => {
    const r = await run('[[ 1 == 1 ]] && echo ok');
    expect(r.stdout).toBe('ok\n');
  });

  it.skipIf(!posix)('does not wait for stdin', async () => {
    const r = await run('cat', { timeout: 2000 });
    expect(r.exitCode).toBe(0);
    expect(r.timedOut).toBe(false);
  });

  it.skipIf(!posix)('kills the whole group on timeout', async () => {
    const start = Date.now();
    const r = await run('sleep 5; echo after', { timeout: 200 });
    expect(r.timedOut).toBe(true);
    expect(r.stdout).not.toContain('after');
    expect(commandSucceeded(r)).toBe(false);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it.skipIf(!posix)('interrupts on abort', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 100);
    const start = Date.now();
    const r = await run('sleep 5; echo after', { signal: controller.signal });
    expect(r.interrupted).toBe(true);
    expect(commandSucceeded(r)).toBe(false);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it.skipIf(!posix)('does not wait for background children', async () => {
    const start = Date.now();
    const r = await run('sleep 5 & echo x');
    expect(r.stdout).toBe('x\n');
    expect(r.exitCode).toBe(0);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it.skipIf(!posix)('kills background children on timeout', async () => {
    const start = Date.now();
    const r = await run('sleep 5 & sleep 5', { timeout: 300 });
    expect(r.timedOut).toBe(true);
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it.skipIf(!posix)(
    'caps captured output and counts what was dropped',
    async () => {
      const r = await run("head -c 100000 /dev/zero | tr '\\0' a");
      expect(r.stdout.length).toBe(OUTPUT_LIMIT);
      expect(r.stdoutOmitted).toBe(100000 - OUTPUT_LIMIT);
      expect(r.stderrOmitted).toBe(0);
    },
  );

  it('streams output', async () => {
    const chunks: string[] = [];
    await run('echo hi', { onStdout: (c: string) => chunks.push(c) });
    expect(chunks.join('')).toBe('hi\n');
  });
});
