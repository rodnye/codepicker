import path from 'path';
import { findMaxConsecutiveBackticks } from './commands/pick';
import { FilesStep, RunBlocksResult, ShellStep, SkillStep } from './run';
import { OUTPUT_LIMIT } from './shell';

export const REPORT_OUTPUT_LIMIT = OUTPUT_LIMIT;

const truncate = (text: string, alreadyOmitted = 0): string => {
  const omitted =
    Math.max(0, text.length - REPORT_OUTPUT_LIMIT) + alreadyOmitted;
  if (omitted === 0) return text;
  return `${text.slice(0, REPORT_OUTPUT_LIMIT).replace(/\n$/, '')}\n... [${omitted} characters truncated]`;
};

const fenced = (label: string, text: string, omitted?: number): string[] => {
  const body = truncate(text, omitted).replace(/\n$/, '');
  const fence = '`'.repeat(Math.max(3, findMaxConsecutiveBackticks(body) + 1));
  return [`${label}:`, '', fence, body, fence, ''];
};

const shellSection = (step: ShellStep): string[] => {
  const lines: string[] = [];
  if (step.description) lines.push(step.description, '');
  lines.push(`\`$ ${step.command}\``, '');

  const r = step.result;
  switch (step.status) {
    case 'rejected':
      lines.push('rejected by the user; nothing after it was run', '');
      return lines;
    case 'not-run':
      lines.push('not run', '');
      return lines;
    case 'dry-run':
      lines.push('not run (dry run)', '');
      return lines;
  }

  if (!r) {
    // interrupted before launching
    lines.push('interrupted by the user', '');
    return lines;
  }
  if (r.spawnError) lines.push(`could not start: ${r.spawnError}`);
  else if (r.interrupted) lines.push('interrupted by the user');
  else if (r.timedOut) lines.push('timed out');
  else lines.push(`exit code: ${r.exitCode}`);
  lines.push('');

  if (r.stdout) lines.push(...fenced('stdout', r.stdout, r.stdoutOmitted));
  if (r.stderr) lines.push(...fenced('stderr', r.stderr, r.stderrOmitted));
  return lines;
};

const skillSection = (step: SkillStep): string[] => {
  if (step.status === 'not-run') return ['not run', ''];
  if (step.status === 'interrupted') return ['interrupted by the user', ''];
  if (!step.result) return [`error: ${step.error}`, ''];

  // never truncated: the instructions are useless if incomplete
  const body = step.result.content.replace(/\n$/, '');
  const fence = '`'.repeat(Math.max(3, findMaxConsecutiveBackticks(body) + 1));
  return [`Skill folder: \`${step.result.dir}\``, '', fence, body, fence, ''];
};

const filesSection = (step: FilesStep, baseDir: string): string[] => {
  const rel = (p: string) => path.relative(baseDir, p) || p;
  const lines: string[] = [];
  const r = step.result;

  if (step.status === 'not-run') return ['not run', ''];
  if (step.status === 'not-validated') return ['not validated (dry run)', ''];
  if (step.status === 'interrupted' && !r) {
    return ['interrupted by the user', ''];
  }
  if (!r) return lines;

  r.created.forEach((p) => lines.push(`- created ${rel(p)}`));
  r.updated.forEach((p) => lines.push(`- updated ${rel(p)}`));
  r.skipped.forEach((s) => lines.push(`- skipped ${rel(s.path)}: ${s.cause}`));
  if (r.errors.length > 0) {
    lines.push('', 'errors (no file of this step was modified):');
    r.errors.forEach((e) =>
      lines.push(`- #${e.block} ${e.path ?? '(no path)'}: ${e.cause}`),
    );
  }
  r.writeErrors.forEach((e) =>
    lines.push(`- failed to write ${rel(e.path)}: ${e.cause}`),
  );
  lines.push('');
  return lines;
};

/**
 * Markdown report of a run, meant to be pasted back to the LLM
 */
export const formatReport = (result: RunBlocksResult): string => {
  const lines: string[] = ['# codepicker apply report', ''];

  if (result.preErrors.length > 0) {
    lines.push('Nothing was run. Errors:', '');
    result.preErrors.forEach((e) =>
      lines.push(`- #${e.block} ${e.path ?? '(no path)'}: ${e.cause}`),
    );
    lines.push('');
  }

  let stoppedAt: number | undefined;
  result.steps.forEach((step, index) => {
    const n = index + 1;
    if (
      stoppedAt === undefined &&
      ['failed', 'rejected', 'interrupted'].includes(step.status)
    ) {
      stoppedAt = n;
    }
    if (step.kind === 'shell') {
      lines.push(`## Step ${n}: shell (block #${step.block})`, '');
      lines.push(...shellSection(step));
    } else if (step.kind === 'skill') {
      const file = step.file ? ` ${step.file}` : '';
      lines.push(
        `## Step ${n}: skill ${step.name}${file} (block #${step.block})`,
        '',
      );
      lines.push(...skillSection(step));
    } else {
      const blocks = step.blocks.map((b) => `#${b}`).join(', ');
      lines.push(`## Step ${n}: files (blocks ${blocks})`, '');
      lines.push(...filesSection(step, result.baseDir));
    }
  });

  if (stoppedAt !== undefined) lines.push(`Stopped at step ${stoppedAt}.`);
  else if (result.preErrors.length === 0) lines.push('All steps completed.');

  return lines.join('\n') + '\n';
};
