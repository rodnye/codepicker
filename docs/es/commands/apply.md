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
| `-y, --yes`        | Ejecuta los bloques de consola sin pedir confirmación.                          |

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

## Bloques de Consola

`apply` también ejecuta [bloques de consola](../concepts/codepick-format.md#bloques-de-consola) (`@codepicker-shell`), para borrar, mover o consultar sin reescribir archivos.

### Confirmación

Antes de cada comando, `apply` muestra la descripción y el comando exacto, y espera tu respuesta:

```txt
Shell command detected (#3):
  Remove unused legacy module
  $ rm -r src/legacy
Run it? [y]es / [n]o / [a]ll:
```

- `y` ejecuta este comando.
- `a` ejecuta este y todos los siguientes sin volver a preguntar.
- `n` (o Enter) lo rechaza y **detiene todo**: no se ejecuta ni se escribe nada de lo que viene después.
- `Ctrl+C`, en la pregunta o mientras corre un comando, también detiene todo (y mata el comando).

Con `-y` no se pregunta nada. Sin `-y`, si la entrada no es una terminal (por ejemplo en CI), `apply` termina con error antes de hacer nada.

### Orden de ejecución

Los bloques se procesan en el orden del documento. Los bloques de archivo y edición seguidos se aplican juntos, todo o nada, y los comandos se ejecutan entre ellos. La salida de cada comando se ve en vivo.

`apply` se detiene en el primer paso que falla (un tramo con errores, un comando con código de salida distinto de `0` o que agota su tiempo), en un rechazo o en un `Ctrl+C`, y termina con código de salida `1`. Los pasos anteriores quedan aplicados.

Con `--dry-run` no se ejecuta ningún comando ni se pregunta nada: se listan los comandos y se validan solo los bloques anteriores al primer comando, porque los siguientes dependen de lo que haga ese comando.

### Devolver la salida al LLM

Si usas `-c` y se ejecutó al menos un comando, al terminar `apply` reemplaza el portapapeles con un informe para pegárselo al LLM: cada comando con su código de salida y su salida, los archivos escritos, los errores y los pasos que no se ejecutaron.

```sh
codep apply -c
# ...el LLM pidió un grep; pega el informe en el chat
```

Si no se ejecutó ningún comando (no había bloques de consola, `--dry-run`, un error antes de empezar o rechazaste el primero), el portapapeles no se toca: sigue teniendo la respuesta del LLM, para que puedas corregir y volver a aplicarla.
