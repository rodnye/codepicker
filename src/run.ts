import path from 'path';
import {
  applyBlocks,
  isInsideBase,
  ApplyBlocksResult,
  ParsedBlock,
  ParsedShellBlock,
  ParsedSkillBlock,
} from './commands/apply';
import { readSkill, SkillFilter } from './utils/skills';
import { runCommand, commandSucceeded, CommandResult } from './shell';

export type ConfirmAnswer = 'yes' | 'no' | 'all' | 'interrupt';

export type StepStatus =
  | 'done'
  | 'failed'
  | 'rejected'
  | 'interrupted'
  /** never reached because an earlier step stopped the run */
  | 'not-run'
  /** shell step listed in --dry-run */
  | 'dry-run'
  /** files step after a command in --dry-run */
  | 'not-validated';

export interface FilesStep {
  kind: 'files';
  /** 1-based document block numbers */
  blocks: number[];
  status: StepStatus;
  result?: ApplyBlocksResult;
}

export interface ShellStep {
  kind: 'shell';
  /** 1-based document block number */
  block: number;
  command: string;
  description?: string;
  status: StepStatus;
  result?: CommandResult;
}

export interface SkillStep {
  kind: 'skill';
  /** 1-based document block number */
  block: number;
  name: string;
  file?: string;
  status: StepStatus;
  result?: { dir: string; content: string };
  error?: string;
}

export type Step = FilesStep | ShellStep | SkillStep;

export interface RunBlocksOptions {
  dryRun?: boolean;
  /** skills that skill blocks are allowed to read */
  skillFilter?: SkillFilter;
  confirm: (
    block: ParsedShellBlock,
    blockNumber: number,
  ) => Promise<ConfirmAnswer>;
  signal?: AbortSignal;
  onStepStart?: (step: Step) => void;
  onStepDone?: (step: Step) => void;
  onStdout?: (chunk: string) => void;
  onStderr?: (chunk: string) => void;
}

export interface RunBlocksResult {
  /** resolved base directory */
  baseDir: string;
  /** phase 0 errors; when non-empty nothing ran and every step is 'not-run' */
  preErrors: { block: number; path?: string; cause: string }[];
  steps: Step[];
  commandsLaunched: number;
  /** no preErrors and every step is 'done' or 'dry-run'/'not-validated' */
  ok: boolean;
}

type PlannedStep =
  | { step: FilesStep; blocks: ParsedBlock[] }
  | { step: ShellStep; block: ParsedShellBlock }
  | { step: SkillStep };

const planSteps = (blocks: ParsedBlock[]): PlannedStep[] => {
  const planned: PlannedStep[] = [];
  let current: { step: FilesStep; blocks: ParsedBlock[] } | undefined;

  blocks.forEach((block, index) => {
    const blockNumber = index + 1;
    if (block.kind === 'skill') {
      current = undefined;
      const { name, file } = block as ParsedSkillBlock;
      const step: SkillStep = {
        kind: 'skill',
        block: blockNumber,
        name,
        status: 'not-run',
      };
      if (file !== undefined) step.file = file;
      planned.push({ step });
      return;
    }
    if (block.kind === 'shell') {
      current = undefined;
      const shell = block as ParsedShellBlock;
      const step: ShellStep = {
        kind: 'shell',
        block: blockNumber,
        command: shell.command,
        status: 'not-run',
      };
      if (shell.description !== undefined) step.description = shell.description;
      planned.push({ step, block: shell });
      return;
    }
    if (!current) {
      current = {
        step: { kind: 'files', blocks: [], status: 'not-run' },
        blocks: [],
      };
      planned.push(current);
    }
    current.step.blocks.push(blockNumber);
    current.blocks.push(block);
  });

  return planned;
};

/**
 * Validate everything that can be checked without touching the disk:
 * block syntax and path traversal
 */
const preValidate = (
  blocks: ParsedBlock[],
  resolvedBase: string,
): RunBlocksResult['preErrors'] => {
  const errors: RunBlocksResult['preErrors'] = [];
  blocks.forEach((block, index) => {
    const blockNumber = index + 1;
    const filePath =
      block.kind === 'file' || block.kind === 'edit'
        ? block.filePath
        : undefined;
    const push = (cause: string) =>
      errors.push(
        filePath === undefined
          ? { block: blockNumber, cause }
          : { block: blockNumber, path: filePath, cause },
      );

    if ('error' in block) {
      push(block.error);
      return;
    }
    if (
      filePath !== undefined &&
      !isInsideBase(resolvedBase, path.resolve(resolvedBase, filePath))
    ) {
      push('path traversal blocked');
    }
  });
  return errors;
};

/**
 * Run file/edit blocks and shell blocks in document order. Consecutive
 * file/edit blocks are applied together, all-or-nothing; each shell block
 * is confirmed and run on its own. The run stops at the first failure,
 * rejection or interruption
 */
export const runBlocks = async (
  blocks: ParsedBlock[],
  baseDir: string | undefined,
  options: RunBlocksOptions,
): Promise<RunBlocksResult> => {
  const resolvedBase = path.resolve(baseDir || process.cwd());
  const planned = planSteps(blocks);
  const result: RunBlocksResult = {
    baseDir: resolvedBase,
    preErrors: preValidate(blocks, resolvedBase),
    steps: planned.map((p) => p.step),
    commandsLaunched: 0,
    ok: false,
  };

  if (result.preErrors.length > 0) return result;

  let acceptAll = false;
  let commandSeen = false;

  for (const item of planned) {
    const { step } = item;
    options.onStepStart?.(step);

    if (options.signal?.aborted) {
      step.status = 'interrupted';
    } else if (step.kind === 'skill') {
      // read-only: no confirmation needed, and it also runs in dry runs
      try {
        step.result = await readSkill(
          resolvedBase,
          step.name,
          step.file,
          options.skillFilter,
        );
        step.status = 'done';
      } catch (error) {
        step.error = error instanceof Error ? error.message : String(error);
        step.status = 'failed';
      }
    } else if (step.kind === 'files') {
      const files = item as { step: FilesStep; blocks: ParsedBlock[] };
      if (options.dryRun && commandSeen) {
        step.status = 'not-validated';
      } else {
        const applied = await applyBlocks(files.blocks, resolvedBase, {
          dryRun: options.dryRun,
        });
        // applyBlocks numbers blocks within this step: map back to the document
        applied.errors = applied.errors.map((e) => ({
          ...e,
          block: step.blocks[e.block - 1],
        }));
        step.result = applied;
        step.status =
          applied.errors.length > 0 || applied.writeErrors.length > 0
            ? 'failed'
            : 'done';
      }
    } else {
      const shell = item as { step: ShellStep; block: ParsedShellBlock };
      commandSeen = true;
      if (options.dryRun) {
        step.status = 'dry-run';
      } else {
        const answer = acceptAll
          ? 'yes'
          : await options.confirm(shell.block, step.block);
        if (answer === 'all') acceptAll = true;

        if (answer === 'no') {
          step.status = 'rejected';
        } else if (answer === 'interrupt' || options.signal?.aborted) {
          step.status = 'interrupted';
        } else {
          result.commandsLaunched++;
          const run = await runCommand(shell.block.command, {
            cwd: resolvedBase,
            timeout: shell.block.timeout,
            signal: options.signal,
            onStdout: options.onStdout,
            onStderr: options.onStderr,
          });
          step.result = run;
          if (run.interrupted) step.status = 'interrupted';
          else step.status = commandSucceeded(run) ? 'done' : 'failed';
        }
      }
    }

    options.onStepDone?.(step);
    const keepGoing = ['done', 'dry-run', 'not-validated'].includes(
      step.status,
    );
    if (!keepGoing) return result;
  }

  result.ok = true;
  return result;
};
