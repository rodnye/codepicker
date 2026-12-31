import { spawn } from 'child_process';
import { existsSync, writeFileSync } from 'fs';
import { readFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import readline from 'readline';
import clipboard from 'clipboardy';
import { parseBlocks, ParsedBlock } from './apply';
import { formatReport } from '../report';
import { RunBlocksResult } from '../run';
import {
  discoverSkills,
  formatSkillsSection,
  SkillFilter,
} from '../utils/skills';
import { BELL_WAV_BASE64 } from '../assets/bell.wav';

export const HARNESS_FILE = 'CODEPICK_HARDNESS.md';
export const POLL_INTERVAL = 500;

/** players per platform, in order of preference */
const BELL_PLAYERS: Record<
  string,
  Array<(sound: string) => [string, string[]]>
> = {
  darwin: [(sound) => ['afplay', [sound]]],
  win32: [
    (sound) => [
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `(New-Object Media.SoundPlayer '${sound.replace(/'/g, "''")}').PlaySync()`,
      ],
    ],
  ],
  linux: [
    (sound) => ['paplay', [sound]],
    (sound) => ['pw-play', [sound]],
    (sound) => ['aplay', ['-q', sound]],
    (sound) => [
      'ffplay',
      ['-nodisp', '-autoexit', '-loglevel', 'quiet', sound],
    ],
  ],
};

let bellFile: string | undefined;

/** writes the embedded WAV to the temp dir once and returns its path */
const bellSoundFile = (): string | undefined => {
  if (bellFile && existsSync(bellFile)) return bellFile;
  try {
    const file = path.join(os.tmpdir(), `codepicker-bell-${process.pid}.wav`);
    writeFileSync(file, Buffer.from(BELL_WAV_BASE64, 'base64'));
    bellFile = file;
    return file;
  } catch {
    return undefined;
  }
};

const playBell = (sound: string, index = 0): void => {
  const players = BELL_PLAYERS[process.platform] ?? BELL_PLAYERS.linux;
  const make = players[index];
  if (!make) return;
  const [command, args] = make(sound);
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  // player not installed: try the next one
  child.on('error', () => playBell(sound, index + 1));
  child.unref();
};

/**
 * Terminal bell. Modern terminals render BEL silently, so we also play a
 * short embedded WAV through the platform's built-in player (afplay on
 * macOS, PowerShell on Windows, paplay/pw-play/aplay/ffplay on Linux).
 * The BEL byte is kept for terminals (and SSH clients) that still honour it.
 */
export const ringBell = () => {
  const sound = bellSoundFile();
  if (sound) playBell(sound);
  process.stdout.write('\x07');
};

/** consecutive failed clipboard reads before warning the user */
const READ_ERRORS_BEFORE_WARNING = 10;

/** our own messages: never treated as an AI response, even if copied again */
const OWN_HEADERS = ['# Codepicker Agent Harness', '# codepicker apply report'];

export interface AgentOptions {
  /** project directory, where its skills are looked up */
  dir?: string;
  /** which skills are listed in the harness */
  skillFilter?: SkillFilter;
  /** run shell blocks without confirmation */
  yes: boolean;
  /** ring the terminal bell when a run finishes */
  sound?: boolean;
  /** apply the blocks of one response */
  execute: (
    blocks: ParsedBlock[],
    input: NodeJS.ReadStream,
  ) => Promise<RunBlocksResult>;
  input?: NodeJS.ReadStream;
  interval?: number;
}

/** clipboards may change line endings and surrounding whitespace */
const normalize = (text: string) => text.replace(/\r\n/g, '\n').trim();

const errorMessage = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const loadHarness = async (
  baseDir: string = process.cwd(),
  skillFilter?: SkillFilter,
): Promise<string> => {
  const file = path.join(__dirname, '..', '..', HARNESS_FILE);
  const harness = await readFile(file, 'utf-8');
  const skills = formatSkillsSection(
    await discoverSkills(baseDir, skillFilter),
  );
  const sections = [harness.trimEnd(), skills, '## Request'].filter(Boolean);
  return `${sections.join('\n\n')}\n\n`;
};

/**
 * Bridge between the project and any AI chat, using the clipboard as the API hehehe
 */
export const runAgent = async (options: AgentOptions): Promise<void> => {
  const input = options.input ?? process.stdin;
  const interval = options.interval ?? POLL_INTERVAL;

  const harness = await loadHarness(options.dir, options.skillFilter);
  try {
    await clipboard.write(harness);
  } catch (error) {
    throw new Error(`Error copying to clipboard: ${errorMessage(error)}`, {
      cause: error,
    });
  }
  let lastSeen = normalize(harness);

  let stopped = false;
  let wake: (() => void) | undefined;
  const stop = () => {
    stopped = true;
    wake?.();
  };
  const sleep = () =>
    new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        wake = undefined;
        resolve();
      };
      const timer = setTimeout(done, interval);
      wake = done;
    });

  // Watches Ctrl+C / Ctrl+D while idle. It is released while a response runs,
  // so the confirmation prompt is the only reader of the input
  let watcher: readline.Interface | undefined;
  const watch = () => {
    if (input.readableEnded) return stop();
    watcher = readline.createInterface({ input, output: process.stdout });
    watcher.on('SIGINT', stop);
    watcher.on('close', stop);
  };
  const unwatch = () => {
    watcher?.removeListener('close', stop);
    watcher?.close();
    watcher = undefined;
  };

  const handle = async (content: string) => {
    const blocks = parseBlocks(content);
    if (blocks.length === 0) {
      console.log(
        '\nℹ New clipboard content without Codepicker blocks, nothing to run.\n' +
          '  If the AI says it is done, you are done too. Still listening...',
      );
      return;
    }

    console.log('\n● New response detected.');
    if (
      !options.yes &&
      !input.isTTY &&
      blocks.some((b) => b.kind === 'shell')
    ) {
      console.log(
        '✖ Shell blocks need confirmation but stdin is not a terminal. Restart with -y.',
      );
      return;
    }

    unwatch();
    try {
      const result = await options.execute(blocks, input);
      if (result.steps.some((s) => s.status === 'interrupted')) stop();

      const report = formatReport(result);
      await clipboard.write(report);
      lastSeen = normalize(report);
      console.log(
        `\n✔ ${result.ok ? 'Report' : 'Report with errors'} copied to clipboard.\n` +
          '→ Paste it back into the chat, then copy the next response.',
      );
    } finally {
      // after the report is in the clipboard, or if the run broke
      if (options.sound) ringBell();
    }
  };

  process.on('SIGINT', stop);
  try {
    console.log(
      '✔ Agent harness copied to clipboard.\n' +
        '→ Paste it into any AI chat and write your request at the end.\n' +
        "→ Then click the chat's copy response button.\n\n" +
        'Listening to the clipboard... (Ctrl+C or Ctrl+D to exit)',
    );
    if (options.yes) {
      console.log(
        '⚠ -y: shell commands from the clipboard will run without asking.',
      );
    }
    watch();

    let readErrors = 0;
    while (!stopped) {
      await sleep();
      if (stopped) break;

      let content: string;
      try {
        content = await clipboard.read();
        readErrors = 0;
      } catch (error) {
        // some systems fail while the clipboard is empty or holds an image
        if (++readErrors === READ_ERRORS_BEFORE_WARNING) {
          console.error(
            `✖ Cannot read the clipboard: ${errorMessage(error)} (still trying)`,
          );
        }
        continue;
      }

      const current = normalize(content);
      if (stopped || current === '' || current === lastSeen) continue;
      lastSeen = current;
      if (OWN_HEADERS.some((header) => current.startsWith(header))) continue;

      try {
        await handle(content.replace(/\r\n/g, '\n'));
      } catch (error) {
        console.error('✖ Error:', errorMessage(error));
      }
      if (!stopped && !watcher) watch();
    }
  } finally {
    unwatch();
    process.off('SIGINT', stop);
  }

  console.log('\nAgent stopped.');
};
