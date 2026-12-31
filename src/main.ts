import { Command } from 'commander';
import { version } from '../package.json';
import clipboard from 'clipboardy';
import { pickFiles, PickOptions } from './commands/pick';
import { parseBlocks, ParsedBlock } from './commands/apply';
import { runBlocks, RunBlocksResult, Step } from './run';
import { createPromptConfirm, displaySafe } from './confirm';
import { formatReport } from './report';
import { runAgent } from './commands/agent';
import { runWebAgent, DEFAULT_WEB_PORT } from './commands/web';
import { SkillFilter } from './utils/skills';
import {
  addSkillOptions,
  registerSkillsCommand,
  SkillCliOptions,
  toSkillFilter,
} from './commands/skills';

export const main = async () => {
  const program = new Command();

  program
    .name('codepicker')
    .description(
      'Pick file contents into structured Markdown, or apply them back.',
    )
    .version(version);

  // Pick subcommand (default)
  program
    .command('pick', { isDefault: true })
    .description('Pick defined files in glob patterns and print into Markdown.')
    .argument('[patterns...]', 'Glob patterns to match files')
    .option('--paths', 'Output only matching file paths, no content', false)
    .option(
      '-a, --absolute',
      'Show absolute paths instead of relative ones',
      false,
    )
    .option(
      '-c, --clipboard',
      'Copy the output to clipboard instead of stdout',
      false,
    )
    .option(
      '--include-line-numbers',
      'Prefix lines with their line numbers',
      false,
    )
    .option(
      '-D, --include-docs',
      'Prepend Codepick format documentation at the beginning of the output',
      false,
    )
    .option('--no-gitignore', "Don't use .gitignore rules", true)
    .option('--no-codeignore', "Don't use .codeignore rules", true)
    .option('--no-dot-ignore', "Don't use .ignore rules", true)
    .option(
      '--no-default-patterns',
      "Don't use default ignore patterns (node_modules, .git, etc...)",
      true,
    )
    .option('--remote <url>', 'Clone a remote repository and operate inside it')
    .option(
      '--remote-branch <branch>',
      'Branch, tag, or commit to checkout after cloning (default: default branch)',
    )
    .action(
      async (
        patterns: string[],
        options: {
          paths?: boolean; // --paths
          absolute?: boolean; // -a, --absolute
          clipboard?: boolean; // -c, --clipboard
          includeDocs?: boolean; // -D, --include-docs
          includeLineNumbers?: boolean; // --include-line-numbers
          gitignore?: boolean; // --no-gitignore
          codeignore?: boolean; // --no-codeignore
          dotIgnore?: boolean; // --no-dot-ignore
          defaultPatterns?: boolean; // --no-default-patterns
          remote?: string; // --remote
          remoteBranch?: string; // --remote-branch
        },
      ) => {
        try {
          const pickOptions: PickOptions = {
            patterns,
            paths: options.paths,
            absolute: options.absolute,
            includeLineNumbers: options.includeLineNumbers,
            includeDocs: options.includeDocs,
            gitignore: options.gitignore,
            codeignore: options.codeignore,
            dotIgnore: options.dotIgnore,
            defaultPatterns: options.defaultPatterns,
            remote: options.remote,
            remoteBranch: options.remoteBranch,
          };

          const output = await pickFiles(pickOptions);

          if (options.clipboard) {
            try {
              await clipboard.write(output);
              console.log('✔ Copied to clipboard successfully.');
            } catch (error) {
              throw new Error(`Error copying to clipboard: ${error}`, {
                cause: error,
              });
            }
          } else {
            console.log(output);
          }
        } catch (error) {
          console.error(
            '✖ Error:',
            error instanceof Error ? error.message : String(error),
          );
          process.exitCode = 1;
        }
      },
    );

  // Skills subcommand
  registerSkillsCommand(program);

  // Apply subcommand
  const apply = program
    .command('apply')
    .description(
      'Read a Markdown file and extract/write its code blocks to disk, running its shell blocks.',
    )
    .argument(
      '[dump-file]',
      'Markdown file containing code blocks (optional, reads from clipboard if use -c flag)',
    )
    .option(
      '-d, --dir <path>',
      'Base directory to write files to and run commands in',
      process.cwd(),
    )
    .option(
      '-c, --clipboard',
      'Read code blocks from clipboard (and copy the shell report back if a command ran)',
      false,
    )
    .option('--dry-run', 'Preview changes without writing to disk', false)
    .option(
      '-y, --yes',
      'Run shell commands without asking for confirmation',
      false,
    )
    .action(
      async (
        inputFile: string | undefined,
        options: {
          dir: string;
          dryRun: boolean;
          clipboard: boolean;
          yes: boolean;
        } & SkillCliOptions,
      ) => {
        try {
          let content: string;

          if (options.clipboard) {
            try {
              content = await clipboard.read();
              if (!content || content.trim().length === 0) {
                throw new Error('Clipboard is empty.');
              }
            } catch (error) {
              throw new Error(`Error reading from clipboard: ${error}`, {
                cause: error,
              });
            }
          } else {
            if (!inputFile) {
              throw new Error(
                'No input file provided. Use --clipboard if you want to use the clipboard.',
              );
            }
            const { readFile } = await import('fs/promises');
            content = await readFile(inputFile, 'utf-8');
          }

          const blocks = parseBlocks(content);

          if (blocks.length === 0) {
            throw new Error('No valid code blocks found in the input.');
          }

          printBlocks(blocks);

          const hasShell = blocks.some((b) => b.kind === 'shell');
          if (
            hasShell &&
            !options.yes &&
            !options.dryRun &&
            !process.stdin.isTTY
          ) {
            throw new Error(
              'Shell blocks need confirmation but stdin is not a terminal. Use -y to run them without asking.',
            );
          }

          const result = await runApply(blocks, {
            ...options,
            skillFilter: toSkillFilter(options),
          });

          printOutcome(result, options.dryRun);

          const hasOutput =
            result.commandsLaunched > 0 ||
            result.steps.some((s) => s.kind === 'skill');
          if (options.clipboard && hasOutput) {
            await clipboard.write(formatReport(result));
            console.log('✔ Report copied to clipboard.');
          }

          if (!result.ok) process.exitCode = 1;
        } catch (error) {
          console.error(
            '✖ Error:',
            error instanceof Error ? error.message : String(error),
          );
          process.exitCode = 1;
        }
      },
    );

  addSkillOptions(apply);

  // Agent subcommand
  const agent = program
    .command('agent')
    .description(
      'Bridge any AI chat with your project through the clipboard, until Ctrl+C or Ctrl+D.',
    )
    .option(
      '-d, --dir <path>',
      'Base directory to write files to and run commands in',
      process.cwd(),
    )
    .option(
      '-y, --yes',
      'Run shell commands without asking for confirmation',
      false,
    )
    .option(
      '--web',
      'Bridge through a local web page instead of the clipboard',
      false,
    )
    .option('--port <number>', 'Port for --web', String(DEFAULT_WEB_PORT))
    .option('--sound', 'Ring the terminal bell when a run finishes', false)
    .action(
      async (
        options: {
          dir: string;
          yes: boolean;
          web: boolean;
          port: string;
          sound: boolean;
        } & SkillCliOptions,
      ) => {
        try {
          const skillFilter = toSkillFilter(options);
          if (options.web) {
            const port = Number(options.port);
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
              throw new Error(`Invalid port: ${options.port}`);
            }
            await runWebAgent({
              dir: options.dir,
              yes: options.yes,
              port,
              sound: options.sound,
              skillFilter,
            });
            return;
          }
          await runAgent({
            dir: options.dir,
            skillFilter,
            yes: options.yes,
            sound: options.sound,
            execute: async (blocks, input) => {
              printBlocks(blocks);
              const run = {
                dir: options.dir,
                yes: options.yes,
                dryRun: false,
                skillFilter,
              };
              const result = await runApply(blocks, run, input);
              printOutcome(result, false);
              return result;
            },
          });
        } catch (error) {
          console.error(
            '✖ Error:',
            error instanceof Error ? error.message : String(error),
          );
          process.exitCode = 1;
        }
      },
    );

  addSkillOptions(agent);

  await program.parseAsync(process.argv);
};

const printBlocks = (blocks: ParsedBlock[]) => {
  console.log(`Found ${blocks.length} block(s) to process:\n`);

  for (const block of blocks) {
    if (block.kind === 'shell') {
      console.log(
        `  [SHELL] ${'error' in block ? '(invalid)' : displaySafe(block.command)}`,
      );
      continue;
    }
    if (block.kind === 'skill') {
      console.log(
        `  [SKILL] ${'error' in block ? '(invalid)' : displaySafe(block.name)}`,
      );
      continue;
    }
    let status: string;
    if (block.kind === 'edit') status = '[EDIT]';
    else if (block.isBinary) status = '[SKIP - binary]';
    else status = '[OK]';
    console.log(`  ${status} ${block.filePath ?? '(invalid edit)'}`);
  }
};

const printOutcome = (result: RunBlocksResult, dryRun: boolean) => {
  if (result.preErrors.length > 0) {
    console.log(`\nErrors: ${result.preErrors.length}`);
    result.preErrors.forEach((e) =>
      console.log(`  #${e.block} ${e.path ?? '(no path)'}: ${e.cause}`),
    );
    console.log('\nNothing was run. No files were modified.');
  } else if (!result.ok) {
    const stopped =
      result.steps.findIndex((s) =>
        ['failed', 'rejected', 'interrupted'].includes(s.status),
      ) + 1;
    console.log(
      `\nStopped at step ${stopped} of ${result.steps.length}; later steps were not run.`,
    );
  } else if (dryRun) {
    console.log('\n[Dry run] No files were modified.');
  }
};

const printFilesStep = (step: Step & { kind: 'files' }, dryRun: boolean) => {
  const r = step.result;
  if (step.status === 'not-validated') {
    console.log(
      `\n[Dry run] Blocks ${step.blocks.map((b) => `#${b}`).join(', ')} not validated (they depend on an earlier command).`,
    );
    return;
  }
  if (!r) return;

  if (r.errors.length > 0) {
    console.log(`\nErrors: ${r.errors.length}`);
    r.errors.forEach((e) =>
      console.log(`  #${e.block} ${e.path ?? '(no path)'}: ${e.cause}`),
    );
    console.log('No files of this step were modified.');
    return;
  }

  console.log(
    dryRun ? '\n[Dry run] All blocks are valid. Would apply:' : '\nResults:',
  );
  if (r.created.length > 0) {
    console.log(`  Created: ${r.created.length}`);
    r.created.forEach((f) => console.log(`    + ${f}`));
  }
  if (r.updated.length > 0) {
    console.log(`  Updated: ${r.updated.length}`);
    r.updated.forEach((f) => console.log(`    ~ ${f}`));
  }
  if (r.skipped.length > 0) {
    console.log(`  Skipped: ${r.skipped.length}`);
    r.skipped.forEach((f) => console.log(`    - ${f.path}: ${f.cause}`));
  }
  if (r.writeErrors.length > 0) {
    console.log(`  Failed to write: ${r.writeErrors.length}`);
    r.writeErrors.forEach((f) => console.log(`    ! ${f.path}: ${f.cause}`));
  }
};

const printShellStep = (step: Step & { kind: 'shell' }) => {
  const r = step.result;
  if (step.status === 'rejected') console.log('✖ Rejected.');
  else if (step.status === 'dry-run')
    console.log(
      `\n[Dry run] Would run (#${step.block}): ${displaySafe(step.command)}`,
    );
  else if (step.status === 'interrupted') console.log('\n✖ Interrupted.');
  else if (r?.spawnError) console.log(`✖ Could not start: ${r.spawnError}`);
  else if (r?.timedOut) console.log('✖ Timed out.');
  else if (r && r.exitCode !== 0) console.log(`✖ Exit code ${r.exitCode}.`);
  else if (r) console.log('✔ Done.');
};

const printSkillStep = (step: Step & { kind: 'skill' }) => {
  if (step.status === 'done')
    console.log(`\n✔ Skill read: ${displaySafe(step.name)}`);
  else if (step.error) console.log(`\n✖ ${displaySafe(step.error)}`);
};

/**
 * Run the blocks with interactive confirmation (or -y), live output and
 * Ctrl+C handling
 */
const runApply = async (
  blocks: ParsedBlock[],
  options: {
    dir: string;
    dryRun: boolean;
    yes: boolean;
    skillFilter?: SkillFilter;
  },
  input: NodeJS.ReadableStream = process.stdin,
): Promise<RunBlocksResult> => {
  const controller = new AbortController();
  const onSigint = () => controller.abort();
  process.on('SIGINT', onSigint);

  const prompt = createPromptConfirm(input, process.stdout);
  let autoAccept = options.yes;

  try {
    return await runBlocks(blocks, options.dir, {
      dryRun: options.dryRun,
      signal: controller.signal,
      skillFilter: options.skillFilter,
      confirm: async (block, n) => {
        if (options.yes) return 'all';
        const answer = await prompt(block, n);
        if (answer === 'all') autoAccept = true;
        return answer;
      },
      onStepStart: (step) => {
        if (step.kind === 'shell' && autoAccept && !options.dryRun) {
          console.log(
            `\nRunning (#${step.block}): ${displaySafe(step.command)}`,
          );
        }
      },
      onStepDone: (step) => {
        if (step.kind === 'files') printFilesStep(step, options.dryRun);
        else if (step.kind === 'skill') printSkillStep(step);
        else printShellStep(step);
      },
      onStdout: (chunk) => process.stdout.write(chunk),
      onStderr: (chunk) => process.stderr.write(chunk),
    });
  } finally {
    process.off('SIGINT', onSigint);
  }
};
