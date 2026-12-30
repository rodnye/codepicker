# Codepick Format

## What is it?

Codepick format is a structured Markdown syntax for embedding file contents with their paths. Each file is represented as a code block where:

1. **Opening tag**: 5 or more backticks (`) followed by an optional language extension
2. **First line inside**: `// file/path.ext` (the target filesystem path)
3. **Content**: The actual file contents (any text)
4. **Closing tag**: Same number of backticks as opening

## Example

`````ts
// src/index.ts
console.log('Hello');
`````

`````json
// config.json
{
  "name": "my-app"
}
`````

`````ruby
// app/controllers/devices/application_controller.rb
class ApplicationController < ActionController::Base
    allow_browser versions: :modern
end
`````

## Rules

- Paths must start with `// ` (space after slashes)
- The first line of the code block must contain **only and exclusively** the path (e.g., `// src/index.ts`), with no additional text, comments, or characters
- Code blocks with different backtick counts are supported
- Text between blocks is ignored (noise allowed)
- Empty lines inside blocks are preserved
- It is recommended to use 5 backticks (`) for wrap the code block fences to avoid conflicts with nested triple backticks inside file contents

## Edit blocks

To change only part of an existing file, use an edit block instead of rewriting the whole file. The opening tag is `@codepicker-edit` and the body is a single JSON object:

`````@codepicker-edit
{"file_path": "src/index.ts", "old_string": "console.log('Hello');", "new_string": "console.log('Hello, world');"}
`````

- `file_path`: the file to edit, written the same way as the paths you received
- `old_string`: the exact text to replace, copied character by character from the file (indentation and line breaks included, never line-number prefixes)
- `new_string`: the replacement text (must differ from `old_string`; empty to delete)
- `replace_all` (optional, default `false`): replace every occurrence of `old_string`
- `old_string` must appear exactly once in the file unless `replace_all` is `true`; include surrounding lines to make it unique
- One edit per block; use several blocks for several changes. Blocks are applied in order, so a later edit sees the result of earlier ones
- The body is JSON: escape newlines as `\n`, quotes as `\"` and backslashes as `\\`

### When to use each block

- Files up to ~300 lines: prefer a full codepick block
- Larger files, or small changes: use edit blocks
- New files: always a full codepick block

## Skill blocks

To read a skill (instructions stored in a `SKILL.md`), use a skill block. The opening tag is `@codepicker-skill` and the body is a single JSON object:

`````@codepicker-skill
{"name": "commit"}
`````

- `name`: the skill name, as listed in the agent harness
- `file` (optional): another file inside the skill folder, default `SKILL.md`
- The content comes back in the report: end your response and wait for it

## Shell blocks

To delete, move or rename files, create directories, or query the project, use a shell block instead of rewriting files. The opening tag is `@codepicker-shell` and the body is a single JSON object:

`````@codepicker-shell
{"command": "git mv src/old.ts src/new.ts", "description": "Rename old.ts to new.ts"}
`````

- `command`: the shell command to run (bash), from the project root. Use paths relative to the project root
- `description` (optional): a short explanation of what the command does, shown to the user
- `timeout` (optional): milliseconds, default `120000`, max `600000`
- One command per block (chain steps with `&&` if needed); use several blocks for several commands
- Never use shell blocks to write file contents: use full codepick blocks or edit blocks for that
- Commands must not be interactive (stdin is closed) and must not leave background processes running (they are killed when the command ends)

### How they run

- All blocks run in document order: files and edits written before a shell block are already on disk when it runs, and edits after it see its effects (e.g. move a file, then edit it at its new path)
- The user confirms every command before it runs. If the user rejects a command, or it fails (non-zero exit code or timeout), nothing after it is run
- A non-zero exit code stops everything: end queries that may find nothing with `|| true` (e.g. `grep -rn "foo" src || true`)
- If you need the output of a query to continue, end your response after the shell block and wait: the user will paste the output back to you
