import { readdir, readFile, realpath, stat } from 'fs/promises';
import os from 'os';
import path from 'path';
import { isBinaryFile } from './binary';

export const SKILL_FILE = 'SKILL.md';

/** looked up in the project and in the home, in order of precedence */
export const SKILL_DIRS = [
  '.agents/skills',
  '.claude/skills',
  '.codex/skills',
  '.opencode/skills',
  '.config/opencode/skills',
  '.cursor/skills',
  '.github/skills',
];

/** skills may be grouped in folders, e.g. `synced/<group>/<skill>` */
const MAX_DEPTH = 3;

export interface Skill {
  name: string;
  description: string;
  /** absolute path of the skill folder */
  dir: string;
  scope: 'project' | 'home';
  /** folders of other skills hidden by this one because they share its name */
  shadowed: string[];
}

export interface SkillFilter {
  /** `false` hides the skills of the home */
  global?: boolean;
  /** `false` hides the skills of the project */
  local?: boolean;
  /** only names matching one of these patterns (`*` and `?`) */
  include?: string[];
  /** hidden names, wins over `include` */
  exclude?: string[];
}

const toRegExp = (pattern: string): RegExp => {
  const source = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(`^${source}$`);
};

const matches = (name: string, patterns: string[]) =>
  patterns.some((pattern) => toRegExp(pattern).test(name));

const isVisible = (name: string, filter: SkillFilter): boolean => {
  if (filter.exclude && matches(name, filter.exclude)) return false;
  return !filter.include || matches(name, filter.include);
};

const unquote = (value: string): string => {
  const quote = value[0];
  if (
    value.length < 2 ||
    (quote !== '"' && quote !== "'") ||
    !value.endsWith(quote)
  )
    return value;
  const inner = value.slice(1, -1);
  return quote === "'" ? inner.replace(/''/g, "'") : inner.replace(/\\"/g, '"');
};

/**
 * Read the top-level keys of the YAML frontmatter. Only what a SKILL.md needs:
 * plain, quoted and multiline (`>`, `|` or indented) values
 */
export const parseFrontmatter = (content: string): Record<string, string> => {
  const match = content
    .replace(/^\uFEFF/, '')
    .match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(\r?\n|$)/);
  if (!match) return {};

  const data: Record<string, string[]> = {};
  let key: string | undefined;
  for (const line of match[1].split(/\r?\n/)) {
    const entry = line.match(/^([\w-]+):(?:\s+(.*))?$/);
    if (entry) {
      key = entry[1];
      const value = (entry[2] ?? '').trim();
      data[key] = /^[>|][+-]?$/.test(value) ? [] : [value];
    } else if (key && /^\s+\S/.test(line)) {
      data[key].push(line.trim());
    }
  }

  return Object.fromEntries(
    Object.entries(data).map(([k, v]) => [
      k,
      unquote(v.join(' ').replace(/\s+/g, ' ').trim()),
    ]),
  );
};

type FoundSkill = Omit<Skill, 'shadowed'>;

const scanDir = async (
  dir: string,
  scope: Skill['scope'],
  depth: number,
): Promise<FoundSkill[]> => {
  let names: string[];
  try {
    names = (await readdir(dir)).sort();
  } catch {
    return [];
  }

  const skills: FoundSkill[] = [];
  for (const entry of names) {
    // hidden folders hold things like `.trash`
    if (entry.startsWith('.') || entry === 'node_modules') continue;
    const skillDir = path.join(dir, entry);
    try {
      // stat follows symlinks, a common way to share skills
      if (!(await stat(skillDir)).isDirectory()) continue;
    } catch {
      continue;
    }

    let content: string;
    try {
      content = await readFile(path.join(skillDir, SKILL_FILE), 'utf-8');
    } catch {
      if (depth < MAX_DEPTH) {
        skills.push(...(await scanDir(skillDir, scope, depth + 1)));
      }
      continue;
    }

    const meta = parseFrontmatter(content);
    skills.push({
      name: meta.name || entry,
      description: meta.description || '',
      dir: skillDir,
      scope,
    });
  }
  return skills;
};

/**
 * Visible skills of the project and of the home. When a name is repeated, the
 * first one wins: project before home, then the order of `SKILL_DIRS`
 */
export const discoverSkills = async (
  baseDir: string,
  filter: SkillFilter = {},
  homeDir: string = os.homedir(),
): Promise<Skill[]> => {
  const roots: [string, Skill['scope']][] = [];
  if (filter.local !== false) roots.push([baseDir, 'project']);
  if (filter.global !== false) roots.push([homeDir, 'home']);

  const found = new Map<string, Skill>();
  // the same folder may be reached twice (symlinks, project inside the home)
  const seen = new Set<string>();
  for (const [root, scope] of roots) {
    for (const skillDir of SKILL_DIRS) {
      const dir = path.resolve(root, skillDir);
      for (const skill of await scanDir(dir, scope, 1)) {
        if (!isVisible(skill.name, filter)) continue;
        const real = await realpath(skill.dir);
        if (seen.has(real)) continue;
        seen.add(real);

        const winner = found.get(skill.name);
        if (winner) winner.shadowed.push(skill.dir);
        else found.set(skill.name, { ...skill, shadowed: [] });
      }
    }
  }
  return [...found.values()];
};

/**
 * Read a file of a skill (`SKILL.md` by default). Hidden skills and anything
 * outside the skill folder can't be read
 */
export const readSkill = async (
  baseDir: string,
  name: string,
  file: string = SKILL_FILE,
  filter: SkillFilter = {},
): Promise<{ dir: string; content: string }> => {
  const skills = await discoverSkills(baseDir, filter);
  const skill = skills.find((s) => s.name === name);
  if (!skill) {
    const available = skills.map((s) => s.name).join(', ') || 'none';
    throw new Error(`skill not found: ${name} (available: ${available})`);
  }

  const root = await realpath(skill.dir);
  let target: string;
  try {
    target = await realpath(path.resolve(root, file));
  } catch {
    throw new Error(`file not found in skill ${name}: ${file}`);
  }
  if (!target.startsWith(root + path.sep)) {
    throw new Error('path traversal blocked');
  }

  const buffer = await readFile(target);
  if (isBinaryFile(buffer)) throw new Error('is binary');
  return { dir: skill.dir, content: buffer.toString('utf-8') };
};

/**
 * Harness section listing the available skills, empty when there are none
 */
export const formatSkillsSection = (skills: Skill[]): string => {
  if (skills.length === 0) return '';
  return [
    '## Skills',
    '',
    'Skills are instructions written for specific kinds of task. When a task matches the description of a skill, read it before doing anything else and follow it.',
    '',
    'Skill block — read a skill; its content arrives in the next report, so end your reply and wait for it:',
    '',
    '```@codepicker-skill',
    '{"name": "skill-name"}',
    '```',
    '',
    'Add `"file": "relative/path"` to read another file of the same skill.',
    '',
    'Available skills:',
    '',
    ...skills.map(
      (s) =>
        `- **${s.name}** (${s.scope}): ${s.description || 'no description'}`,
    ),
  ].join('\n');
};
