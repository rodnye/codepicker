# Opciones Avanzadas

Codepicker ofrece una variedad de opciones avanzadas para adaptar su comportamiento a las necesidades específicas de tu proyecto y tu flujo de trabajo.

## Patrones Glob

Codepicker utiliza [fast-glob](https://github.com/mrmlnc/fast-glob) para la búsqueda de archivos. Puedes usar patrones avanzados:

```bash
# Múltiples extensiones
codep "src/**/*.{ts,tsx,astro}"

# Excluir directorios
codep "src/**/*.ts" "!src/**/*.test.ts"

# Archivos en la raíz
codep "package.json" "tsconfig.json"
```

:::warning `**` debe ir solo en su segmento
`src/**.ts` equivale a `src/*.ts` y no entra en subcarpetas. Para buscar de forma recursiva usa `src/**/*.ts`.
:::

## Ignorar Archivos

Por defecto, Codepicker respeta:

- `.gitignore`
- `.codeignore` (archivo específico de Codepicker)
- `.ignore`
- Patrones internos (node_modules, .git, etc.)

Puedes desactivar cada uno con `--no-gitignore`, `--no-codeignore`, `--no-dot-ignore` y `--no-default-patterns`:

```sh
# Ignorar .gitignore (útil para extraer archivos de build)
$ codep "dist/**/*.js" --no-gitignore
```

## Repositorios Remotos

No necesitas clonar un repositorio tú mismo para extraer su código. Con `--remote`, Codepicker lo clona en un directorio temporal (GitHub, GitLab o cualquier URL que acepte `git clone`) y opera sobre él:

```sh
codep "src/**/*.ts" --remote https://github.com/rodnye/wa-catalog --remote-branch main
```

Esto es extremadamente útil para:

- Analizar proyectos de código abierto.
- Dar contexto a un LLM sobre una librería externa.
- Comparar código entre diferentes ramas o repositorios.

## Backups Instantáneos

Puedes usar Codepicker como una herramienta de backup rápida para tu código actual:

```sh
# Guardar estado actual
codep "src/**" > backup.md

# Restaurar en cualquier momento
codep apply backup.md
```

:::warning Limitaciones

- `apply` crea y sobrescribe archivos, pero **no borra** los que hayas creado después del backup.
- Los archivos binarios no se guardan: en el backup solo queda un marcador y `apply` los omite.
- No uses `-l` ni `--include-line-numbers` al hacer el backup: el contenido guardado ya no sería el original.

:::

## Integración con Editores

Aunque Codepicker es una CLI, puedes integrarlo en tu editor favorito mediante atajos de teclado o tareas personalizadas.

### VS Code (tasks.json)

Puedes configurar tareas en `.vscode/tasks.json` para ejecutar Codepicker rápidamente:

```json
{
  "version": "2.0.0",
  "tasks": [
    {
      "label": "Codepicker: Copy Context",
      "type": "shell",
      "command": "codep -cD \"src/**/*.ts\"",
      "group": "none",
      "presentation": {
        "reveal": "silent"
      }
    }
  ]
}
```
