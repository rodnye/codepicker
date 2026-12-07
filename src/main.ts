import { Command } from 'commander';
import { version } from '../package.json';
import clipboard from 'clipboardy';
import { pickFiles, PickOptions } from './pick';
import { applyBlocks, parseBlocks } from './apply';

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
      '-l, --lines <number>',
      'Limit the number of lines per file',
      parseInt,
    )
    .option(
      '--include-line-numbers',
      'Prefix lines with their line numbers',
      false,
    )
    .option(
      '-D, --include-docs',
      'Append Codepick format documentation at the end of the output',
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
          lines?: number; // -l, --lines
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
            lines: options.lines,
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

  // Apply subcommand
  program
    .command('apply')
    .description(
      'Read a Markdown file and extract/write its code blocks to disk.',
    )
    .argument(
      '[dump-file]',
      'Markdown file containing code blocks (optional, reads from clipboard if use -c flag)',
    )
    .option(
      '-d, --dir <path>',
      'Base directory to write files to',
      process.cwd(),
    )
    .option('-c, --clipboard', 'Read code blocks from clipboard', false)
    .option('--dry-run', 'Preview changes without writing to disk', false)
    .action(
      async (
        inputFile: string | undefined,
        options: { dir: string; dryRun: boolean; clipboard: boolean },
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

          console.log(`Found ${blocks.length} block(s) to process:\n`);

          for (const block of blocks) {
            let status: string;
            if (block.kind === 'edit') status = '[EDIT]';
            else if (block.isBinary) status = '[SKIP - binary]';
            else status = '[OK]';
            console.log(`  ${status} ${block.filePath ?? '(invalid edit)'}`);
          }

          const result = await applyBlocks(blocks, options.dir, {
            dryRun: options.dryRun,
          });

          if (result.errors.length > 0) {
            console.log(`\nErrors: ${result.errors.length}`);
            result.errors.forEach((e) =>
              console.log(`  #${e.block} ${e.path ?? '(no path)'}: ${e.cause}`),
            );
            console.log('\nNo files were modified.');
            process.exitCode = 1;
            return;
          }

          if (options.dryRun) {
            console.log('\n[Dry run] All blocks are valid. Would apply:');
          } else {
            console.log('\nResults:');
          }
          if (result.created.length > 0) {
            console.log(`  Created: ${result.created.length}`);
            result.created.forEach((f) => console.log(`    + ${f}`));
          }
          if (result.updated.length > 0) {
            console.log(`  Updated: ${result.updated.length}`);
            result.updated.forEach((f) => console.log(`    ~ ${f}`));
          }
          if (result.skipped.length > 0) {
            console.log(`  Skipped: ${result.skipped.length}`);
            result.skipped.forEach((f) =>
              console.log(`    - ${f.path}: ${f.cause}`),
            );
          }
          if (result.writeErrors.length > 0) {
            console.log(`  Failed to write: ${result.writeErrors.length}`);
            result.writeErrors.forEach((f) =>
              console.log(`    ! ${f.path}: ${f.cause}`),
            );
            process.exitCode = 1;
          }
          if (options.dryRun) {
            console.log('\n[Dry run] No files were modified.');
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

  await program.parseAsync(process.argv);
};
