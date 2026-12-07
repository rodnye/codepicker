# Flujo de Trabajo con LLMs

Cómo usar Codepicker con un chat de LLM (ChatGPT, Claude, Gemini…) de principio a fin.

## El Problema del Contexto

Los LLMs tienen ventanas de contexto limitadas y a menudo "olvidan" o alucinan rutas de archivos cuando se les pide que modifiquen código.
Además, copiar y pegar manualmente decenas de archivos es propenso a errores.

## Paso a paso

### Paso 1: Extraer Contexto

Selecciona los archivos relevantes para tu tarea y cópialos al portapapeles:

```sh
codep -cD "src/services/**/*.ts" "src/views/**/*.tsx"
```

:::info El flag `-D`
El flag `-D` (o `--include-docs`) añade al final del prompt las reglas del formato Codepick, para que el LLM responda en el formato que `codep apply` sabe procesar. Úsalo sobre todo cuando el LLM no conozca el formato.
:::

### Paso 2: Interactuar con el LLM

Pega el contenido en tu LLM y dale instrucciones:

```text
Aquí está el contexto de mi proyecto.
Por favor, modifica la vista para añadir un botón con un mono en calzones bailando.
IMPORTANTE: Devuelve los archivos modificados usando estrictamente el formato Codepick.
```

### Paso 3: Aplicar los Cambios

Una vez que el LLM te devuelva la respuesta, cópiala y ejecuta:

```sh
codep apply -c
```

¡Listo! Tus archivos se actualizarán automáticamente en tu sistema de archivos.

## Consejos para Mejores Resultados

1. **Sé específico con los patrones**: No extraigas todo el proyecto si solo necesitas modificar un módulo específico. Esto ahorra tokens y reduce la confusión del LLM.
2. **Usa `--dry-run`**: Si no estás seguro de los cambios que el LLM propone, usa `codep apply -c --dry-run` para ver qué archivos se verían afectados antes de aplicarlos.
3. **No desactives los filtros sin motivo**: Por defecto, Codepicker respeta `.gitignore` y excluye `node_modules`, `.git`, etc. Evita `--no-gitignore` y `--no-default-patterns` salvo que lo necesites, para no saturar el contexto del LLM con archivos irrelevantes.
