# Uso básico

Codepicker tiene dos comandos:

- [`pick`](./commands/pick) (por defecto): extrae archivos a Markdown en formato Codepick.
- [`apply`](./commands/apply): escribe en disco los archivos de un Markdown en formato Codepick.

> Puedes revisar este [Ejemplo práctico](./usage-example)

## Extraer contexto

```sh
codep "src/**/*.ts" "!src/**/*.test.ts" -c
```

Busca los archivos que coinciden con los patrones glob y copia el resultado al portapapeles (`-c`). Sin `-c`, lo imprime en la consola. `pick` es el comando por defecto, así que `codep pick …` y `codep …` son equivalentes.

Todas las opciones: [Comando Pick](./commands/pick).

## Aplicar cambios

```sh
codep apply -c
```

Lee el Markdown del portapapeles (`-c`) o de un archivo (`codep apply respuesta.md`) y crea o sobrescribe los archivos que contiene. Añade `--dry-run` para ver qué cambiaría sin escribir nada.

Todas las opciones: [Comando Apply](./commands/apply).

## Flujo de trabajo típico

1. Extrae el contexto con `codep "src/**/*.ts" -cD`.
2. Pégalo en el chat del LLM y pide los cambios.
3. Copia la respuesta completa y ejecuta `codep apply -c`.

Más detalles y consejos en [Flujo de trabajo con LLMs](./guides/llm-workflow).
