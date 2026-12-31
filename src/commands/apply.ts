import { writeFile, mkdir, stat, readFile } from 'fs/promises';
import { isBinaryFile } from '../utils/binary';
import path from 'path';

export interface ParsedFile {
  filePath: string;
  content: string;
  isBinary: boolean;
}

export const EDIT_BLOCK_TAG = '@codepicker-edit';

export interface ParsedFileBlock extends ParsedFile {
  kind: 'file';
}

export interface ParsedEditBlock {
  kind: 'edit';
  filePath: string;
  oldString: string;
  newString: string;
  replaceAll: boolean;
}

export interface InvalidEditBlock {
  kind: 'edit';
  filePath?: string;
  error: string;
}

export const SHELL_BLOCK_TAG = '@codepicker-shell';
export const DEFAULT_SHELL_TIMEOUT = 120000;
export const MAX_SHELL_TIMEOUT = 600000;

export interface ParsedShellBlock {
  kind: 'shell';
  command: string;
  description?: string;
  timeout: number;
}

export interface InvalidShellBlock {
  kind: 'shell';
  error: string;
}

export const SKILL_BLOCK_TAG = '@codepicker-skill';

export interface ParsedSkillBlock {
  kind: 'skill';
  name: string;
  /** file inside the skill folder, `SKILL.md` when omitted */
  file?: string;
}

export interface InvalidSkillBlock {
  kind: 'skill';
  error: string;
}

export type ParsedBlock =
  | ParsedSkillBlock
  | InvalidSkillBlock
  | ParsedFileBlock
  | ParsedEditBlock
  | InvalidEditBlock
  | ParsedShellBlock
  | InvalidShellBlock;

/**
 * Parse the JSON body of a `@codepicker-shell` block
 */
const parseShellBody = (body: string): ParsedShellBlock | InvalidShellBlock => {
  const fail = (error: string): InvalidShellBlock => ({ kind: 'shell', error });

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch (error) {
    return fail(
      `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return fail('body must be a JSON object');
  }

  const obj = data as Record<string, unknown>;
  if (typeof obj.command !== 'string' || obj.command.trim() === '')
    return fail('command must be a non-empty string');
  if (obj.description !== undefined && typeof obj.description !== 'string')
    return fail('description must be a string');
  if (
    obj.timeout !== undefined &&
    (typeof obj.timeout !== 'number' ||
      !Number.isFinite(obj.timeout) ||
      obj.timeout <= 0 ||
      obj.timeout > MAX_SHELL_TIMEOUT)
  )
    return fail(
      `timeout must be a number of milliseconds between 1 and ${MAX_SHELL_TIMEOUT}`,
    );

  const block: ParsedShellBlock = {
    kind: 'shell',
    command: obj.command,
    timeout: (obj.timeout as number | undefined) ?? DEFAULT_SHELL_TIMEOUT,
  };
  if (obj.description !== undefined) block.description = obj.description;
  return block;
};

/**
 * Parse the JSON body of a `@codepicker-skill` block
 */
const parseSkillBody = (body: string): ParsedSkillBlock | InvalidSkillBlock => {
  const fail = (error: string): InvalidSkillBlock => ({ kind: 'skill', error });

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch (error) {
    return fail(
      `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return fail('body must be a JSON object');
  }

  const obj = data as Record<string, unknown>;
  if (typeof obj.name !== 'string' || obj.name.trim() === '')
    return fail('name must be a non-empty string');
  if (
    obj.file !== undefined &&
    (typeof obj.file !== 'string' || obj.file.trim() === '')
  )
    return fail('file must be a non-empty string');

  const block: ParsedSkillBlock = { kind: 'skill', name: obj.name.trim() };
  if (typeof obj.file === 'string') block.file = obj.file.trim();
  return block;
};

/**
 * Whether `fullPath` stays inside `resolvedBase` (path traversal protection)
 */
export const isInsideBase = (resolvedBase: string, fullPath: string): boolean =>
  fullPath === resolvedBase || fullPath.startsWith(resolvedBase + path.sep);

/**
 * Parse the JSON body of a `@codepicker-edit` block
 */
const parseEditBody = (body: string): ParsedEditBlock | InvalidEditBlock => {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch (error) {
    return {
      kind: 'edit',
      error: `invalid JSON: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  if (typeof data !== 'object' || data === null || Array.isArray(data)) {
    return { kind: 'edit', error: 'body must be a JSON object' };
  }

  const obj = data as Record<string, unknown>;
  const filePath =
    typeof obj.file_path === 'string' && obj.file_path.trim() !== ''
      ? obj.file_path.trim()
      : undefined;

  const fail = (error: string): InvalidEditBlock => ({
    kind: 'edit',
    filePath,
    error,
  });

  if (!filePath) return fail('file_path must be a non-empty string');
  if (typeof obj.old_string !== 'string' || obj.old_string === '')
    return fail('old_string must be a non-empty string');
  if (typeof obj.new_string !== 'string')
    return fail('new_string must be a string');
  if (obj.replace_all !== undefined && typeof obj.replace_all !== 'boolean')
    return fail('replace_all must be a boolean');
  if (obj.old_string === obj.new_string)
    return fail('old_string and new_string are identical');

  return {
    kind: 'edit',
    filePath,
    oldString: obj.old_string,
    newString: obj.new_string,
    replaceAll: obj.replace_all ?? false,
  };
};

/**
 * Parse a document containing codepick blocks and `@codepicker-edit` blocks,
 * in document order. Handles varying numbers of backticks and ignores "noise"
 * between blocks
 */
export const parseBlocks = (input: string): ParsedBlock[] => {
  const blocks: ParsedBlock[] = [];
  const lines = input.split('\n');

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];

    // Check if this line is a code block opening (3+ backticks followed by optional extension)
    const backtickMatch = line.match(/^(`{3,})(\S*)\s*$/);

    if (backtickMatch) {
      const numBackticks = backtickMatch[1].length;
      const closingLine = '`'.repeat(numBackticks);

      let j = i + 1;
      while (j < lines.length && lines[j].trim() !== closingLine) {
        j++;
      }

      if (j < lines.length) {
        // found closing!! - extract content between opening and closing
        const contentLines = lines.slice(i + 1, j);

        if (backtickMatch[2] === EDIT_BLOCK_TAG) {
          blocks.push(parseEditBody(contentLines.join('\n')));
        } else if (backtickMatch[2] === SHELL_BLOCK_TAG) {
          blocks.push(parseShellBody(contentLines.join('\n')));
        } else if (backtickMatch[2] === SKILL_BLOCK_TAG) {
          blocks.push(parseSkillBody(contentLines.join('\n')));
        } else if (contentLines.length > 0) {
          // First line should be file path comment
          // For example: `// src/some/thinghs.java`
          const firstLine = contentLines[0].trim();
          if (firstLine.startsWith('// ')) {
            const filePath = firstLine.slice(3).trim();
            // Content is everything after the first line
            let content = contentLines.slice(1).join('\n');

            if (content.indexOf('\n') === 0) content = content.slice(1);

            // binary placeholder written by `pick` instead of the real bytes
            const isBinary = content.trimStart().startsWith('// [BINARY FILE]');

            blocks.push({ kind: 'file', filePath, content, isBinary });
          }
        }

        i = j + 1;
        continue;
      }
    }

    i++;
  }

  return blocks;
};

/**
 * Parse a document containing code blocks and extract file paths and contents
 * Handles varying numbers of backticks and ignores "noise" between blocks
 */
export const parseCodeBlocks = (input: string): ParsedFile[] =>
  parseBlocks(input)
    .filter((b): b is ParsedFileBlock => b.kind === 'file')
    .map(({ filePath, content, isBinary }) => ({
      filePath,
      content,
      isBinary,
    }));

export interface ApplyResult {
  created: string[];
  updated: string[];
  skipped: { path: string; cause: string }[];
}

/**
 * Apply parsed files
 */
export const applyFiles = async (
  files: ParsedFile[],
  baseDir?: string,
): Promise<ApplyResult> => {
  const created: ApplyResult['created'] = [];
  const updated: ApplyResult['updated'] = [];
  const skipped: ApplyResult['skipped'] = [];

  const resolvedBase = path.resolve(baseDir || process.cwd());

  for (const file of files) {
    const fullPath = path.resolve(resolvedBase, file.filePath);

    // path Traversal Protection
    if (!isInsideBase(resolvedBase, fullPath)) {
      skipped.push({
        path: file.filePath,
        cause: 'path traversal blocked',
      });
      continue;
    }

    const dir = path.dirname(fullPath);

    if (file.isBinary) {
      skipped.push({ path: fullPath, cause: 'is binary' });
      continue;
    }

    // if it doesn't exist:
    await mkdir(dir, { recursive: true });

    let fileExists = false;
    try {
      await stat(fullPath);
      fileExists = true;
    } catch {
      // File doesn't exist
    }

    await writeFile(fullPath, file.content, 'utf-8');

    if (fileExists) {
      updated.push(fullPath);
    } else {
      created.push(fullPath);
    }
  }

  return { created, updated, skipped };
};

export interface ApplyBlocksResult {
  created: string[];
  updated: string[];
  skipped: { path: string; cause: string }[];
  /** validation errors (phase 1). When non-empty, nothing was written */
  errors: { block: number; path?: string; cause: string }[];
  /** errors while writing to disk (phase 2, best effort) */
  writeErrors: { path: string; cause: string }[];
}

export interface ApplyBlocksOptions {
  dryRun?: boolean;
}

const countOccurrences = (haystack: string, needle: string): number => {
  let count = 0;
  let pos = haystack.indexOf(needle);
  while (pos !== -1) {
    count++;
    pos = haystack.indexOf(needle, pos + needle.length);
  }
  return count;
};

const toCRLF = (s: string) => s.replace(/\r?\n/g, '\r\n');

/**
 * Apply a single edit to a content string. Returns the new content or an error cause
 */
const applyEdit = (
  content: string,
  edit: ParsedEditBlock,
): { content: string } | { error: string } => {
  let { oldString, newString } = edit;
  let count = countOccurrences(content, oldString);

  // LLMs rarely emit `\r`: retry with CRLF line endings on CRLF files
  if (count === 0 && content.includes('\r\n') && oldString.includes('\n')) {
    const crlfOld = toCRLF(oldString);
    const crlfCount = countOccurrences(content, crlfOld);
    if (crlfCount > 0) {
      oldString = crlfOld;
      newString = toCRLF(newString);
      count = crlfCount;
    }
  }

  if (count === 0) return { error: 'old_string not found' };
  if (count > 1 && !edit.replaceAll) {
    return {
      error: `old_string found ${count} times; add more context or use replace_all`,
    };
  }

  // split/join instead of String.replace to avoid `$&`-style patterns in new_string
  if (edit.replaceAll) {
    return { content: content.split(oldString).join(newString) };
  }
  const idx = content.indexOf(oldString);
  return {
    content:
      content.slice(0, idx) + newString + content.slice(idx + oldString.length),
  };
};

/**
 * Apply parsed blocks (full files and edits) all-or-nothing:
 * 1. plan every change in memory, collecting validation errors
 * 2. only if there were no errors, write the files (best effort)
 */
export const applyBlocks = async (
  blocks: ParsedBlock[],
  baseDir?: string,
  options: ApplyBlocksOptions = {},
): Promise<ApplyBlocksResult> => {
  const result: ApplyBlocksResult = {
    created: [],
    updated: [],
    skipped: [],
    errors: [],
    writeErrors: [],
  };

  const resolvedBase = path.resolve(baseDir || process.cwd());

  // planned content, in first-touch order
  const planned = new Map<string, string>();
  // whether each touched path existed on disk before applying
  const existed = new Map<string, boolean>();

  const existsOnDisk = async (fullPath: string): Promise<boolean> => {
    if (!existed.has(fullPath)) {
      let exists = false;
      try {
        await stat(fullPath);
        exists = true;
      } catch {
        // doesn't exist
      }
      existed.set(fullPath, exists);
    }
    return existed.get(fullPath)!;
  };

  for (const [index, block] of blocks.entries()) {
    const blockNum = index + 1;
    const blockPath =
      block.kind === 'file' || block.kind === 'edit'
        ? block.filePath
        : undefined;
    const addError = (cause: string) =>
      result.errors.push(
        blockPath === undefined
          ? { block: blockNum, cause }
          : { block: blockNum, path: blockPath, cause },
      );

    if ('error' in block) {
      addError(block.error);
      continue;
    }

    if (block.kind === 'shell') {
      addError('shell blocks are not supported by applyBlocks');
      continue;
    }

    if (block.kind === 'skill') {
      addError('skill blocks are not supported by applyBlocks');
      continue;
    }

    const fullPath = path.resolve(resolvedBase, block.filePath);
    if (!isInsideBase(resolvedBase, fullPath)) {
      addError('path traversal blocked');
      continue;
    }

    if (block.kind === 'file') {
      if (block.isBinary) {
        result.skipped.push({ path: fullPath, cause: 'is binary' });
        continue;
      }
      await existsOnDisk(fullPath);
      planned.set(fullPath, block.content);
      continue;
    }

    // edit block
    let current = planned.get(fullPath);
    if (current === undefined) {
      if (!(await existsOnDisk(fullPath))) {
        addError('file not found');
        continue;
      }
      let buffer: Buffer;
      try {
        buffer = await readFile(fullPath);
      } catch (error) {
        addError(
          `cannot read file: ${error instanceof Error ? error.message : String(error)}`,
        );
        continue;
      }
      if (isBinaryFile(buffer)) {
        addError('is binary');
        continue;
      }
      current = buffer.toString('utf-8');
    }

    const edited = applyEdit(current, block);
    if ('error' in edited) {
      // a failed edit changes nothing: later edits see the last valid content
      addError(edited.error);
      continue;
    }

    planned.set(fullPath, edited.content);
  }

  if (result.errors.length > 0) {
    return result;
  }

  for (const [fullPath, content] of planned) {
    if (!options.dryRun) {
      try {
        await mkdir(path.dirname(fullPath), { recursive: true });
        await writeFile(fullPath, content, 'utf-8');
      } catch (error) {
        result.writeErrors.push({
          path: fullPath,
          cause: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
    }
    if (existed.get(fullPath)) {
      result.updated.push(fullPath);
    } else {
      result.created.push(fullPath);
    }
  }

  return result;
};
