# Comando Apply

El comando `apply` toma un documento Markdown (o el contenido del portapapeles) y extrae los bloques de código para escribirlos o actualizarlos en tu sistema de archivos.

## Sintaxis Básica

```sh
codepicker apply [opciones] [archivo-dump]
```

## Opciones Disponibles

| Opción             | Descripción                                                                     |
| ------------------ | ------------------------------------------------------------------------------- |
| `[archivo-dump]`   | Archivo Markdown que contiene los bloques de código.                            |
| `-c, --clipboard`  | Lee los bloques de código desde el portapapeles en lugar de un archivo.         |
| `-d, --dir <path>` | Directorio base donde escribir los archivos (por defecto el directorio actual). |
| `--dry-run`        | Valida todos los bloques y previsualiza los cambios sin escribir en el disco.   |

## Ejemplos Prácticos

### Aplicar desde el Portapapeles

```sh
codep apply -c
```

### Aplicar desde un Archivo

Si guardaste la respuesta del LLM en un archivo:

```sh
codep apply response.md
```

### Previsualizar Cambios (Dry Run)

Antes de sobrescribir archivos, puedes ver qué archivos se crearán o actualizarán:

```sh
codep apply -c --dry-run
```

### Aplicar en un Directorio Específico

Útil si quieres aplicar los cambios en otra copia del proyecto o en un directorio de pruebas:

```sh
codep apply -c -d ./test-environment
```

## Manejo de Respuestas "Sucias"

Una de las grandes ventajas de `apply` es su **tolerancia al ruido**.

Si la respuesta del LLM incluye explicaciones, texto introductorio o comentarios fuera de los bloques de código, **Codepicker los ignorará de forma segura**. Solo se extraerá y escribirá el código válido que esté dentro de los bloques de código correctamente formateados.

## Bloques de Edición y Errores

Además de los bloques de archivo completo, `apply` entiende [bloques de edición](../concepts/codepick-format.md#bloques-de-edicion) (`@codepicker-edit`), que reemplazan un fragmento de un archivo existente.

Antes de escribir, `apply` valida todos los bloques en memoria. Si alguno falla, lista cada error con su número de bloque y **no modifica ningún archivo**:

```txt
Errors: 1
  #3 src/server.ts: old_string not found

No files were modified.
```

En ese caso el comando termina con código de salida `1`. Las rutas que intentan salir del directorio base también cuentan como error.

Si un archivo falla al escribirse en disco (permisos, disco lleno), el resto se escribe igualmente y el fallo se informa en `Failed to write`, también con código de salida `1`.
