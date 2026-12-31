import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { loadHarness } from '../src/commands/agent';
import { parseBlocks } from '../src/commands/apply';
import { formatReport } from '../src/report';
import { runBlocks } from '../src/run';
import { discoverSkills, parseFrontmatter } from '../src/utils/skills';

const bt = '`````';
const skillBlock = (body: object) =>
  `${bt}@codepicker-skill\n${JSON.stringify(body)}\n${bt}`;

describe('parseFrontmatter', () => {
  it('reads plain, quoted and multiline values', () => {
    expect(
      parseFrontmatter(
        '---\r\nname: "a"\r\ndescription: >-\r\n  first\r\n  second\r\nmetadata:\r\n  name: other\r\n---\r\nbody',
      ),
    ).toMatchObject({ name: 'a', description: 'first second' });
  });

  it('returns nothing without frontmatter', () => {
    expect(parseFrontmatter('# title')).toEqual({});
  });
});

describe('skills', () => {
  let project: string;
  let home: string;
  const originalHome = process.env.HOME;
  const originalProfile = process.env.USERPROFILE;

  const addSkill = async (root: string, dir: string, description: string) => {
    const full = path.join(root, dir);
    await mkdir(full, { recursive: true });
    await writeFile(
      path.join(full, 'SKILL.md'),
      `---\nname: ${path.basename(dir)}\ndescription: ${description}\n---\nBody: ${description}\n`,
    );
  };

  beforeEach(async () => {
    project = await mkdtemp(path.join(os.tmpdir(), 'codepicker-skills-'));
    home = await mkdtemp(path.join(os.tmpdir(), 'codepicker-home-'));
    process.env.HOME = home;
    process.env.USERPROFILE = home;
  });

  afterEach(async () => {
    process.env.HOME = originalHome;
    process.env.USERPROFILE = originalProfile;
    await rm(project, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  });

  it('finds project and home skills, the project wins', async () => {
    await addSkill(project, '.agents/skills/commit', 'project commit');
    await addSkill(home, '.agents/skills/commit', 'home commit');
    await addSkill(home, '.claude/skills/synced/group/deep', 'nested');
    await addSkill(home, '.claude/skills/.trash/old', 'deleted');

    const skills = await discoverSkills(project);
    expect(skills.map((s) => [s.name, s.scope, s.description])).toEqual([
      ['commit', 'project', 'project commit'],
      ['deep', 'home', 'nested'],
    ]);
  });

  it('lists skills in the harness only when there are some', async () => {
    expect(await loadHarness(project)).not.toContain('## Skills');
    await addSkill(project, '.agents/skills/commit', 'how to commit');
    const harness = await loadHarness(project);
    expect(harness).toContain('- **commit** (project): how to commit');
    expect(harness.endsWith('## Request\n\n')).toBe(true);
  });

  it('reads a skill into the report without confirmation', async () => {
    await addSkill(home, '.agents/skills/commit', 'how to commit');
    const result = await runBlocks(
      parseBlocks(skillBlock({ name: 'commit' })),
      project,
      {
        confirm: async () => {
          throw new Error('must not ask');
        },
      },
    );
    expect(result.ok).toBe(true);
    expect(formatReport(result)).toContain('Body: how to commit');
  });

  it('fails on unknown skills and paths outside the skill', async () => {
    await addSkill(project, '.agents/skills/commit', 'x');
    await writeFile(path.join(project, 'secret.txt'), 'secret');
    for (const body of [
      { name: 'nope' },
      { name: 'commit', file: '../../../secret.txt' },
    ]) {
      const result = await runBlocks(parseBlocks(skillBlock(body)), project, {
        confirm: async () => 'yes',
      });
      expect(result.ok).toBe(false);
      expect(formatReport(result)).not.toContain('\nsecret\n');
    }
  });
});
