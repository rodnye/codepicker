# Formato Codepick

El **Formato Codepick** es una sintaxis estructurada de Markdown diseñada para incrustar contenido de archivos junto con sus rutas de destino.

Este formato es el núcleo de cómo Codepicker se comunica con los LLMs, garantizando que el contexto se preserve y se pueda aplicar de vuelta al sistema de archivos sin ambigüedades.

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
