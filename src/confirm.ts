import readline from 'readline';
import { ParsedShellBlock } from './commands/apply';
import { ConfirmAnswer, RunBlocksOptions } from './run';

/**
 * Map a typed answer to a confirmation. Empty means no; unknown is undefined
 */
export const parseAnswer = (
  input: string,
): Exclude<ConfirmAnswer, 'interrupt'> | undefined => {
  switch (input.trim().toLowerCase()) {
    case 'y':
    case 'yes':
      return 'yes';
    case '':
    case 'n':
    case 'no':
      return 'no';
    case 'a':
    case 'all':
      return 'all';
    default:
      return undefined;
  }
};

/**
 * Make control characters visible (except newline and tab), so a command
 * can't hide what it really runs with `\r` or terminal escape sequences
 */
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

export const displaySafe = (text: string): string =>
  text.replace(
    CONTROL_CHARS,
    (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`,
  );

const RUN_IT = 'Run it? [y]es / [n]o / [a]ll: ';

const promptText = (block: ParsedShellBlock, blockNumber: number): string =>
  [
    `Shell command detected (#${blockNumber}):`,
    ...(block.description ? [`  ${displaySafe(block.description)}`] : []),
    `  $ ${displaySafe(block.command)}`,
    RUN_IT,
  ].join('\n');

/**
 * Interactive confirmation on the given streams. Ctrl+C or end of input
 * resolves 'interrupt'
 */
export const createPromptConfirm =
  (
    input: NodeJS.ReadableStream,
    output: NodeJS.WritableStream,
  ): RunBlocksOptions['confirm'] =>
  (block, blockNumber) =>
    new Promise<ConfirmAnswer>((resolve) => {
      const rl = readline.createInterface({ input, output });
      let done = false;
      const finish = (answer: ConfirmAnswer) => {
        if (done) return;
        done = true;
        rl.close();
        resolve(answer);
      };

      rl.on('SIGINT', () => {
        output.write('\n');
        finish('interrupt');
      });
      rl.on('close', () => finish('interrupt'));

      output.write('\n');
      const ask = (text: string) =>
        rl.question(text, (typed) => {
          const answer = parseAnswer(typed);
          if (answer) finish(answer);
          else ask(RUN_IT);
        });
      ask(promptText(block, blockNumber));
    });
