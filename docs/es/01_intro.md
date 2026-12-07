# Introducción a Codepicker

**Codepicker** es una CLI que convierte archivos de tu proyecto en Markdown y vuelve a escribir en disco el Markdown que te devuelve un LLM.

> Puedes echar un vistazo a este [Ejemplo rápido](./usage-example)

## Características

- **Bidireccional**: `pick` empaqueta archivos en Markdown y `apply` escribe de vuelta los archivos de una respuesta.
- **Portapapeles**: `-c` copia la salida (o lee la respuesta) sin pasar por archivos.
- **Tolerante al ruido**: `apply` ignora el texto que el LLM escriba fuera de los bloques de código.
- **Bloques que no se rompen**: el número de comillas invertidas se ajusta si el archivo ya contiene bloques de código.
- **Control de la salida**: limita líneas (`-l`), añade números de línea o usa rutas absolutas.
- **Documentación del formato (`-D`)**: añade las reglas del formato Codepick para que el LLM responda en él.
- **Binarios**: se reemplazan por un marcador con su tamaño en lugar de volcar bytes ilegibles.
- **Respeta `.gitignore`** (y `.codeignore`, `.ignore`) por defecto.

## ¿Por qué usar Codepicker?

Trabajar con chats de LLMs en bases de código existentes suele ser un proceso tedioso:

1. Abrir archivos manualmente.
2. Copiar rutas y contenido.
3. Pegar en el chat.
4. Repetir el proceso.
5. Reconstruir los cambios manualmente.

Incluso con agentes de IDE, a menudo estás limitado a su flujo de trabajo específico. **Codepicker** elimina esta fricción, permitiéndote mover el contexto dentro y fuera de tu proyecto con un par de comandos.

## ¿Por qué dices "Bidireccional"?

Esta no es la primera herramienta que permite recolectar contexto para la IA. Un ejemplo popular es [Repomix](https://repomix.com) que hace algo similar,
exporta todo tu proyecto a un archivo `repomix-output.xml` y luego... ya?

Ese archivo puedes subirlo a ChatGPT y pedirle "Revisa qué problemas puede tener mi código". Pero imagina que ChatGPT te sugiera algunos cambios,
tendrías que aplicarlos manualmente.

Esto no ocurre con CODEPICKER, cuando la IA te dice el contenido a cambiar de un archivo, puedes insertarlo automáticamente con un solo comando.

## ¿Cómo funciona?

Codepicker utiliza un formato estructurado llamado [**Codepick Format**](./concepts/codepick-format). Cada archivo se representa como un bloque de código donde la primera línea indica la ruta del sistema de archivos destino.

````markdown
```ts
// src/index.ts
console.log('Hola Mundo');
```
````

A diferencia de un diff, cada bloque contiene el archivo completo, así que aplicarlo es simplemente escribirlo en su ruta.

¿Todo en orden? Dirígete a la sección de [Primeros Pasos](./02_getting-started).
