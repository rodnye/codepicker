# Preguntas frecuentes

## ¿Qué es el formato Codepick?

Un bloque de código Markdown por archivo, con la ruta en la primera línea. Ver [Formato Codepick](./concepts/codepick-format).

## ¿Puedo usar Codepicker con cualquier LLM?

Sí, cualquier modelo que pueda generar texto en Markdown puede producir salida en formato Codepick. Solo debes indicarle que use ese formato.

## ¿Cómo evito que se incluyan archivos grandes?

Usa la opción `-l, --lines` para limitar el número de líneas por archivo. También puedes excluir archivos con patrones glob negativos, por ejemplo:

```bash
codepicker "src/**/*.ts" "!src/**/*.test.ts"
```

## ¿Codepicker respeta .gitignore?

Sí, por defecto respeta las reglas de `.gitignore`. Puedes desactivar este comportamiento con `--no-gitignore`.

## ¿Puedo usarlo en repositorios remotos sin clonarlos manualmente?

Sí, usando la opción `--remote <url>`. Codepicker clona el repositorio en un directorio temporal y opera sobre él.

## ¿Qué pasa si el LLM devuelve archivos que ya existen?

Codepicker sobrescribirá los archivos existentes. Para ver antes qué archivos se crearían, actualizarían u omitirían, usa `codepicker apply -c --dry-run`.

## ¿Codepicker funciona en Windows?

Está pensado para funcionar en Windows, macOS y Linux, aunque las pruebas automáticas solo se ejecutan en Linux.

## ¿Dónde puedo obtener ayuda adicional?

Puedes abrir un issue en [GitHub](https://github.com/rodnye/codepicker/issues).
