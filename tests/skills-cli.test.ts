import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { main } from '../src/main';

describe('codepicker skills', () => {
  let project: string;
  let home: string;
  let output: string;
  const argv = process.argv;
  const originalHome = process.env.HOME;
  const originalProfile = process.env.USERPROFILE;

  const addSkill = async (root: string, dir: string, body: string) => {
    const full = path.join(root, dir);
    await mkdir(full, { recursive: true });
    await writeFile(
      path.join(full, 'SKILL.md'),
      `---\nname: ${path.basename(dir)}\ndescription: ${body}\n---\n`,
    );
  };

  const cli = async (...args: string[]) => {
    output = '';
    process.argv = ['node', 'codepicker', 'skills', ...args, '-d', project];
    await main();
    return output;
  };

  beforeEach(async () => {
    project = await mkdtemp(path.join(os.tmpdir(), 'codepicker-cli-'));
    home = await mkdtemp(path.join(os.tmpdir(), 'codepicker-home-'));
    process.env.HOME = home;
    process.env.USERPROFILE = home;
    const capture = (...parts: unknown[]) => {
      output += `${parts.join(' ')}\n`;
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);

    await addSkill(project, '.agents/skills/commit', 'local commit');
    await addSkill(home, '.agents/skills/commit', 'global commit');
    await addSkill(home, '.agents/skills/peon-log', 'log reps');
  });

  afterEach(async () => {
    process.argv = argv;
    process.exitCode = 0;
    process.env.HOME = originalHome;
    process.env.USERPROFILE = originalProfile;
    vi.restoreAllMocks();
    await rm(project, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  });

  it('lists skills and the ones they hide', async () => {
    const out = await cli();
    expect(out).toContain('commit (project)');
    expect(out).toContain('peon-log (home)');
    expect(out).toContain(`hides: ${path.join(home, '.agents/skills/commit')}`);
  });

  it('filters by scope and name', async () => {
    expect(await cli('--no-local-skills')).toContain('global commit');
    expect(await cli('--no-global-skills')).not.toContain('peon-log');
    expect(await cli('--exclude-skills', 'peon-*')).not.toContain('peon-log');
    expect(await cli('--skills', 'peon-*')).not.toContain('commit');
    expect(await cli('--no-skills')).toContain('No skills found.');
  });

  it('shows a skill, but not a hidden one', async () => {
    expect(await cli('show', 'commit')).toContain('local commit');
    const hidden = await cli('show', 'peon-log', '--no-global-skills');
    expect(hidden).toContain('skill not found');
    expect(process.exitCode).toBe(1);
  });
});
