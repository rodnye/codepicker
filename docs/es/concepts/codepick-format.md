# Formato Codepick

El **Formato Codepick** es una sintaxis estructurada de Markdown diseñada para incrustar contenido de archivos junto con sus rutas de destino.

Es lo que genera `pick` y lo que lee `apply`, así que es también el formato en el que debe responder el LLM.

## Estructura

````markdown
```ts
// src/index.ts
console.log('Hola');
```

```json
// config.json
{
  "name": "mi-app"
}
```
````

Cada archivo es un bloque de código con:

1. **Apertura**: 3 o más comillas invertidas, seguidas de una extensión de lenguaje opcional (por ejemplo ` ```ts `).
2. **Ruta**: la primera línea interna, `// ruta/del/archivo.ext`, es la ruta del archivo destino.
3. **Contenido**: el contenido completo del archivo.
4. **Cierre**: el mismo número de comillas invertidas que la apertura.

## Reglas del Formato

- Las rutas deben comenzar con `// ` (con un espacio después de las barras).
- La primera línea del bloque de código debe contener **exclusivamente** la ruta (ej. `// src/index.ts`), sin texto adicional, comentarios o caracteres extra.
- Se soportan bloques de código con diferentes cantidades de comillas invertidas.
- El texto entre bloques (explicaciones, ruido) es ignorado por el parser.
- Las líneas vacías dentro de los bloques se preservan.

:::tip Recomendación
Se recomienda usar **5 o más comillas invertidas** (` ````` `) para envolver los bloques de código y evitar conflictos con bloques de triple comilla anidados dentro del contenido del archivo.
:::

## Archivos Binarios

Los archivos binarios no se vuelcan como bytes crudos. En su lugar, se reemplazan con metadatos:

````markdown
```png
// assets/logo.png
// [BINARY FILE] - Size: 0.024 MB
```
````

Esto evita corromper la salida de Markdown y mantiene el tamaño del contexto bajo control.

## Bloques de Edición

Para cambiar solo una parte de un archivo existente, el LLM puede usar un bloque de edición en lugar de reescribir el archivo completo. La apertura es `@codepicker-edit` y el cuerpo es un objeto JSON con los mismos campos que la herramienta Edit de Claude Code:

````markdown
```@codepicker-edit
{
  "file_path": "src/index.ts",
  "old_string": "console.log('Hola');",
  "new_string": "console.log('Hola, mundo');"
}
```
````

| Campo         | Descripción                                                                           |
| ------------- | ------------------------------------------------------------------------------------- |
| `file_path`   | Archivo a editar (relativo o absoluto, debe quedar dentro del directorio de `apply`). |
| `old_string`  | Texto exacto a reemplazar. Debe aparecer una sola vez, salvo con `replace_all`.       |
| `new_string`  | Texto nuevo. Debe ser distinto de `old_string`; vacío para borrar.                    |
| `replace_all` | Opcional (por defecto `false`). Reemplaza todas las apariciones de `old_string`.      |

- Una edición por bloque; varios cambios son varios bloques, aplicados en orden.
- La coincidencia es exacta. En archivos con saltos de línea CRLF, una edición escrita con `\n` también coincide.
- El archivo debe existir: para crear archivos se usa el bloque completo.
- **Todo o nada**: si cualquier bloque falla (JSON inválido, `old_string` no encontrado o repetido, archivo inexistente), `apply` no modifica ningún archivo.

:::tip ¿Cuándo usar cada bloque?
La documentación incluida con `-D` le indica al LLM que prefiera el bloque completo en archivos de hasta ~300 líneas, y bloques de edición en archivos más grandes, en cambios pequeños o en archivos que recibió truncados.
:::
