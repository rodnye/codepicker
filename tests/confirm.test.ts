import { describe, it, expect } from 'vitest';
import { PassThrough } from 'stream';
import { parseAnswer, createPromptConfirm, displaySafe } from '../src/confirm';

describe('parseAnswer', () => {
  it.each([
    ['y', 'yes'],
    ['Y', 'yes'],
    ['yes', 'yes'],
    ['n', 'no'],
    ['NO', 'no'],
    ['', 'no'],
    ['a', 'all'],
    [' all ', 'all'],
    ['x', undefined],
    ['s', undefined],
  ])('%j → %s', (input, expected) => {
    expect(parseAnswer(input)).toBe(expected);
  });
});

describe('createPromptConfirm', () => {
  const setup = () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let written = '';
    output.on('data', (c) => (written += c.toString()));
    const confirm = createPromptConfirm(input, output);
    return { input, confirm, written: () => written };
  };
  const block = (description?: string) => ({
    kind: 'shell' as const,
    command: 'rm -r src/legacy',
    timeout: 120000,
    ...(description ? { description } : {}),
  });

  it('prints the prompt and resolves yes', async () => {
    const { input, confirm, written } = setup();
    const answer = confirm(block('Remove unused legacy module'), 3);
    input.write('y\n');
    expect(await answer).toBe('yes');
    expect(written()).toContain(
      'Shell command detected (#3):\n  Remove unused legacy module\n  $ rm -r src/legacy\nRun it? [y]es / [n]o / [a]ll: ',
    );
  });

  it('omits the description line when absent', async () => {
    const { input, confirm, written } = setup();
    const answer = confirm(block(), 1);
    input.write('n\n');
    expect(await answer).toBe('no');
    expect(written()).toContain(
      'Shell command detected (#1):\n  $ rm -r src/legacy\n',
    );
  });

  it('asks again on an unknown answer', async () => {
    const { input, confirm, written } = setup();
    const answer = confirm(block(), 1);
    input.write('x\n');
    await new Promise((r) => setTimeout(r, 20));
    input.write('a\n');
    expect(await answer).toBe('all');
    expect(written().match(/Run it\?/g)).toHaveLength(2);
  });

  it('resolves interrupt when input ends', async () => {
    const { input, confirm } = setup();
    const answer = confirm(block(), 1);
    input.end();
    expect(await answer).toBe('interrupt');
  });
});

describe('displaySafe', () => {
  it('makes control characters visible', () => {
    expect(displaySafe('touch PWNED #\r\u001b[2K  $ ls')).toBe(
      'touch PWNED #\\x0d\\x1b[2K  $ ls',
    );
    expect(displaySafe('a\u009bb\u007f')).toBe('a\\x9bb\\x7f');
  });

  it('keeps newlines and tabs', () => {
    expect(displaySafe('a\n\tb')).toBe('a\n\tb');
  });

  it('is used by the prompt for command and description', async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    let written = '';
    output.on('data', (c) => (written += c.toString()));
    const answer = createPromptConfirm(input, output)(
      {
        kind: 'shell',
        command: 'touch PWNED #\r\u001b[2K  $ ls -la',
        description: 'List\u001b[2K files',
        timeout: 1000,
      },
      1,
    );
    input.write('n\n');
    await answer;
    expect(written).toContain('$ touch PWNED #\\x0d\\x1b[2K  $ ls -la');
    expect(written).toContain('List\\x1b[2K files');
    expect(written).not.toContain('\u001b[2K');
  });
});
