import { spawn, ChildProcess } from 'child_process';
import { existsSync } from 'fs';

/** max characters kept per stream; the rest is streamed but not captured */
export const OUTPUT_LIMIT = 30000;

export interface CommandResult {
  /** null when killed or not spawned */
  exitCode: number | null;
  /** first OUTPUT_LIMIT characters */
  stdout: string;
  stderr: string;
  /** characters not captured because of OUTPUT_LIMIT */
  stdoutOmitted?: number;
  stderrOmitted?: number;
  timedOut: boolean;
  interrupted: boolean;
  spawnError?: string;
}

export interface RunCommandOptions {
  cwd: string;
  timeout: number;
  /** aborting interrupts the command */
  signal?: AbortSignal;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
}

const isWindows = process.platform === 'win32';

const spawnShell = (command: string, cwd: string): ChildProcess => {
  const stdio: ['ignore', 'pipe', 'pipe'] = ['ignore', 'pipe', 'pipe'];
  if (isWindows) {
    return spawn(command, { cwd, shell: true, stdio, windowsHide: true });
  }
  const shell = existsSync('/bin/bash') ? '/bin/bash' : '/bin/sh';
  // own process group: Ctrl+C reaches only codepicker, and we can kill
  // the command together with its children
  return spawn(shell, ['-c', command], { cwd, stdio, detached: true });
};

/**
 * Kill the command and everything in its process group. On POSIX the group
 * can outlive the shell (background children), so it is killed even when the
 * shell already exited
 */
const killTree = (child: ChildProcess) => {
  if (child.pid === undefined) return;
  if (isWindows) {
    if (child.exitCode === null) child.kill('SIGKILL');
    return;
  }
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // group already gone
  }
};

/**
 * Run a shell command with stdin closed, capturing (and optionally streaming)
 * its output. Never rejects: failures are reported in the result
 */
export const runCommand = (
  command: string,
  options: RunCommandOptions,
): Promise<CommandResult> =>
  new Promise((resolve) => {
    const result: CommandResult = {
      exitCode: null,
      stdout: '',
      stderr: '',
      stdoutOmitted: 0,
      stderrOmitted: 0,
      timedOut: false,
      interrupted: false,
    };
    const capture = (stream: 'stdout' | 'stderr', chunk: string) => {
      const room = OUTPUT_LIMIT - result[stream].length;
      if (room > 0) result[stream] += chunk.slice(0, room);
      const omitted = Math.max(0, chunk.length - Math.max(0, room));
      if (stream === 'stdout') result.stdoutOmitted! += omitted;
      else result.stderrOmitted! += omitted;
    };

    if (options.signal?.aborted) {
      result.interrupted = true;
      resolve(result);
      return;
    }

    const child = spawnShell(command, options.cwd);

    child.stdout?.setEncoding('utf-8');
    child.stderr?.setEncoding('utf-8');
    child.stdout?.on('data', (chunk: string) => {
      capture('stdout', chunk);
      options.onStdout?.(chunk);
    });
    child.stderr?.on('data', (chunk: string) => {
      capture('stderr', chunk);
      options.onStderr?.(chunk);
    });

    const timer = setTimeout(() => {
      result.timedOut = true;
      killTree(child);
    }, options.timeout);

    const onAbort = () => {
      result.interrupted = true;
      killTree(child);
    };
    options.signal?.addEventListener('abort', onAbort, { once: true });

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onAbort);
      resolve(result);
    };

    child.on('error', (error) => {
      result.spawnError = error.message;
      finish();
    });
    // when the shell exits, kill background children it left behind:
    // they would keep stdout open and hold the run until the timeout
    child.on('exit', () => killTree(child));
    child.on('close', (code) => {
      result.exitCode = code;
      finish();
    });
  });

export const commandSucceeded = (r: CommandResult): boolean =>
  r.exitCode === 0 && !r.timedOut && !r.interrupted && !r.spawnError;
