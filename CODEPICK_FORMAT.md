# Codepick Format

## What is it?

Codepick format is a structured Markdown syntax for embedding file contents with their paths. Each file is represented as a code block where:

1. **Opening tag**: 5+ backticks (`) followed by an optional language extension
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
- Files you received truncated (`// ... (N more lines truncated)`): use only edit blocks, never a full block
- New files: always a full codepick block
