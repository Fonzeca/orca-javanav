# Orca JavaNav

Navegación de código Java dentro del editor y de los visores de diff de [Orca](https://github.com/stablyai/orca).

No es un plugin: la API de plugins de Orca (revisada en v1.4.312) no da acceso al editor Monaco ni a los
diffs. Es un parche al código fuente de Orca, más scripts para armar una copia parcheada de la app.

## Qué agrega

| Acción | Atajo (Windows / Linux) |
| --- | --- |
| Ir a la definición (clase, método, campo, variable local, parámetro) | `Ctrl+Click` o `F12` |
| Ver la definición sin salir (peek) | `Alt+F12` |
| Buscar referencias (por nombre, palabra completa) | `Shift+F12` |
| Outline del archivo | `Ctrl+Shift+O` |
| Volver al punto de origen | `Alt+Left` (`Ctrl+-` en macOS) |

Funciona en el editor de archivos y en ambos lados de los diffs (visor individual y combinado). Cuando hay
varios candidatos, Monaco los muestra en un peek. Sobre una interfaz o un método abstracto, la definición
lleva a las implementaciones.

No usa LSP ni JVM: un parser propio indexa los `.java` del workspace (unos 125 archivos en ~40 ms) y resuelve
por imports, paquete, herencia y tipo declarado del receptor.

### Frente a la navegación nativa de Orca

Desde la 1.4.3xx Orca trae navegación de código propia (tree-sitter + búsqueda por nombre), Java incluido. No
sigue tipos: en `pedido.getTotal()` salta a cualquier `getTotal` (a menudo uno del archivo actual), en
`log.setFecha(...)` puede saltar a un `log` de otro archivo en vez de la variable local, y no encuentra
variables locales. Para clases las dos andan parecido.

El parche desactiva la definición, las referencias y el outline nativos solo para Java (si no, Monaco mezcla
las dos listas) y deja el hover y el resaltado nativos.

## Contenido

| Qué | Ruta |
| --- | --- |
| Parche contra Orca v1.4.312 | `patches/java-nav-v1.4.312.patch` |
| Inserta un build de JS en la app oficial (Windows) | `scripts/build-patched-app.mjs` |
| Lanza la app aislada del perfil real, para probar | `scripts/launch-isolated.mjs` (+ `qa-home-shim.cjs`) |

## Armarlo

### 1. Código fuente con el parche

```bash
git clone --depth 1 --branch v1.4.312 https://github.com/stablyai/orca.git
cd orca
git apply --3way ../orca-javanav/patches/java-nav-v1.4.312.patch
npx pnpm@<versión de "packageManager" en package.json> install --frozen-lockfile
```

Para otra versión de Orca, usar ese tag; `--3way` deja los conflictos marcados si Orca cambió cerca de los
puntos de enganche (el parche toca unos 11 archivos existentes con pocas líneas; el resto son archivos nuevos).

### 2a. macOS / Linux (sin probar)

Con las herramientas de compilación instaladas (en macOS, Xcode Command Line Tools), el `install` debería
completar y se puede generar la app completa con los scripts de empaquetado de Orca (`package.json`). Es la
opción recomendada: no toca la app oficial.

Insertar el JS en la app oficial, como en Windows, es más delicado en macOS: Orca deja activa la verificación
de integridad del `app.asar` (`ElectronAsarIntegrity` en `Info.plist`) y la app está firmada, así que habría
que actualizar ese hash y volver a firmar (`codesign --force --deep --sign - Orca.app`).

### 2b. Windows, sin Visual Studio Build Tools

Sin Build Tools, `install` termina con error al compilar `node-pty`: es esperado, el JS se compila igual. Se
compila solo el JavaScript y se inserta en la app oficial, que trae los binarios nativos (en Windows Orca
publica sin verificación de integridad del asar; el propio Orca indica que es temporal).

```bash
# Compilar el JS (con node: `pnpm run` dispara un reinstall que vuelve a fallar en node-pty)
node config/scripts/desktop-build/execution/run-electron-vite-build.mjs

# App oficial del mismo tag, extraída sin instalar
gh release download v1.4.312 --repo stablyai/orca --pattern orca-windows-setup.exe
7z e orca-windows-setup.exe '$PLUGINSDIR/app-64.7z' && 7z x app-64.7z -oOrca-JavaNav

# Insertar el build (guarda el app.asar oficial como app.asar.official)
node scripts/build-patched-app.mjs --repo <carpeta de orca> --app Orca-JavaNav
```

## Usarlo

La copia parcheada usa el mismo perfil que el Orca instalado, así que solo una de las dos puede estar abierta a
la vez: cerrar el Orca oficial y abrir la copia.

- Si la copia es más nueva que el Orca instalado, al abrirla el perfil se migra a su versión, igual que en una
  actualización normal.
- Si Orca ofrece actualizarse y se acepta, se actualiza la instalación oficial, no la copia.
- Mientras la copia está abierta, el protocolo `orca://` apunta a ella; vuelve al oficial al reabrirlo.

## Límites conocidos

- Solo workspaces locales. En SSH, WSL remoto o runtimes remotos no hace nada.
- Sin inferencia de genéricos ni de lambdas: `lista.get(0).foo()` o `x -> x.foo()` devuelven todos los
  métodos `foo` del proyecto como candidatos.
- Sobrecargas ordenadas por cantidad de argumentos, no por tipos.
- JDK y librerías (Spring, Lombok, etc.) no se indexan: no hay adónde saltar. `getX()` de Lombok lleva al
  campo `x`.
- Las referencias son por nombre, no semánticas: `Shift+F12` sobre `getId` lista todos los `getId`.
- Si el archivo destino está abierto con cambios sin guardar, el salto usa la línea del archivo en disco.
- Clases locales y anónimas no se indexan. Repos con más de 30.000 `.java` quedan truncados.
- Volver: en 1.4.312 Orca tiene su propio historial con los mismos atajos y toma la tecla antes; falta
  confirmar que registra los saltos del parche.

## Estado

- 34 tests del parser y del resolvedor; typecheck del repo de Orca limpio.
- Probado en Windows sobre la app real, en una instancia aislada, con un proyecto Spring de ~125 archivos.
- No probado en macOS ni Linux.

## Licencia

MIT, igual que Orca. Ver [LICENSE](LICENSE).
