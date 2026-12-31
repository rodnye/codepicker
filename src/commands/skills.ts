import { Command } from 'commander';
import { displaySafe } from '../confirm';
import { discoverSkills, readSkill, Skill, SkillFilter } from '../utils/skills';

const SHORT_DESCRIPTION = 100;

export interface SkillCliOptions {
  /** `false` with --no-skills */
  skills?: string[] | false;
  excludeSkills?: string[];
  globalSkills?: boolean;
  localSkills?: boolean;
}

export const addSkillOptions = (command: Command): Command =>
  command
    .option(
      '--skills <patterns...>',
      'Only use the skills matching these names (* and ? allowed)',
    )
    .option('--exclude-skills <patterns...>', 'Hide the skills matching these')
    .option('--no-global-skills', 'Hide the skills of your home')
    .option('--no-local-skills', 'Hide the skills of the project')
    .option('--no-skills', 'Disable all skills');

const splitList = (values: string[]) =>
  values.flatMap((v) => v.split(',')).filter(Boolean);

export const toSkillFilter = (options: SkillCliOptions): SkillFilter => {
  if (options.skills === false) return { global: false, local: false };
  return {
    global: options.globalSkills,
    local: options.localSkills,
    include: options.skills && splitList(options.skills),
    exclude: options.excludeSkills && splitList(options.excludeSkills),
  };
};

/** skill files may come from a cloned repository: no terminal escapes */
const safe = (text: string) => displaySafe(text.replace(/\r\n/g, '\n'));

const formatSkill = (skill: Skill, verbose: boolean): string => {
  let description = skill.description || 'no description';
  if (!verbose && description.length > SHORT_DESCRIPTION) {
    description = `${description.slice(0, SHORT_DESCRIPTION).trimEnd()}...`;
  }
  const lines = [`${skill.name} (${skill.scope})`, `  ${description}`];
  if (verbose) lines.push(`  path: ${skill.dir}`);
  lines.push(...skill.shadowed.map((dir) => `  hides: ${dir}`));
  return safe(lines.join('\n'));
};

const report = (error: unknown) => {
  console.error(
    '✖ Error:',
    safe(error instanceof Error ? error.message : String(error)),
  );
  process.exitCode = 1;
};

type SkillsOptions = SkillCliOptions & { dir: string; verbose: boolean };

export const registerSkillsCommand = (program: Command) => {
  const skills = addSkillOptions(
    program
      .command('skills')
      .description('List and read the skills available to the agent.')
      .option('-d, --dir <path>', 'Project directory', process.cwd())
      .option('--verbose', 'Show full descriptions and paths', false),
  );

  skills
    .command('list', { isDefault: true })
    .description('List the visible skills.')
    .action(async (_options: unknown, command: Command) => {
      try {
        const options = command.optsWithGlobals<SkillsOptions>();
        const found = await discoverSkills(options.dir, toSkillFilter(options));
        console.log(
          found.length === 0
            ? 'No skills found.'
            : found.map((s) => formatSkill(s, options.verbose)).join('\n\n'),
        );
      } catch (error) {
        report(error);
      }
    });

  skills
    .command('show')
    .description('Print the SKILL.md (or another file) of a skill.')
    .argument('<name>', 'Skill name')
    .argument('[file]', 'File inside the skill folder')
    .action(
      async (
        name: string,
        file: string | undefined,
        _options: unknown,
        command: Command,
      ) => {
        try {
          const options = command.optsWithGlobals<SkillsOptions>();
          const { content } = await readSkill(
            options.dir,
            name,
            file,
            toSkillFilter(options),
          );
          console.log(safe(content));
        } catch (error) {
          report(error);
        }
      },
    );
};
