<div align="center">
  <img src="img/musie_logo.png" alt="Logo de Musie" width="180" />
  <br />
  <br />

# 🎵 Musie

### Tu música local, bajo tu control

Reproductor de audio **local-first**, privado y ligero para recuperar,
organizar y disfrutar tu colección musical sin depender de la nube.

  <br />

[![Abrir demo](https://img.shields.io/badge/▶%20Abrir%20demo-live-8b5cf6?style=for-the-badge)](https://nicovel98.github.io/musie/)
[![Privacidad](https://img.shields.io/badge/privacidad-local--first-111827?style=for-the-badge)](#-por-qué-musie)

</div>

<br />

> **La música permanece en tu dispositivo.** Musie combina una interfaz moderna
> con controles de reproducción precisos, playlists persistentes y una
> experiencia pensada también para móvil.

## ✨ Descubre Musie

<div align="center">

**[▶ Explorar la demo web](https://nicovel98.github.io/musie/)**

Importa tus canciones, crea tu biblioteca y prueba el reproductor directamente
desde el navegador, sin crear una cuenta.

[![Vista previa de Musie](img/Musie_Mejorado.png)](https://nicovel98.github.io/musie/)

</div>

## 💜 Por qué Musie

| Privacidad                                                                                                | Control                                                              | Experiencia                                                      |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Los archivos importados se guardan localmente; algunas funciones opcionales consultan servicios externos. | Ecualizador paramétrico, visualizador y controles de audio precisos. | Interfaz clara, responsive y optimizada para escritorio y móvil. |

## 🎶 Playlists que se adaptan a ti

La **cola activa** y las playlists guardadas están separadas para que organizar
tu colección no interrumpa la canción actual.

- Crear, editar, duplicar, buscar y eliminar playlists.
- Reordenar canciones y usar **Reproducir después** o **Añadir a la cola**.
- Usar Shuffle sin repeticiones prematuras y Repeat por pista o playlist.
- Limpiar canciones próximas sin perder la pista actual.
- Restaurar canción, cola, contexto, modo Shuffle/Repeat y posición al volver a
  abrir la aplicación.
- Reintentar una pista cuando el navegador no puede cargar el audio.

En móvil, las acciones principales permanecen visibles y las acciones
secundarias se agrupan en menús contextuales para evitar desbordamientos.

## 🎨 Evolución visual

Musie evolucionó desde una primera idea hacia una experiencia más clara,
centrada en la reproducción y la biblioteca musical.

| Idea inicial                            | Musie mejorado                            |
| --------------------------------------- | ----------------------------------------- |
| ![Idea inicial de Musie](img/Musie.png) | ![Musie mejorado](img/Musie_Mejorado.png) |

El diseño utiliza una estética moderna inspirada en **Glassmorphism**, con
jerarquía visual, controles accesibles y una navegación más cómoda.

- **[Ver diseño en Figma](https://www.figma.com/file/C4ZuwHwHuSWdgDzrsM8DDT/Reproductor-de-m%C3%BAsica%3A-Musie?node-id=0%3A1&t=qdhn0wQ1TfIcGm7J-1)**

## 🧩 Funcionalidades principales

- Biblioteca de canciones, álbumes, favoritos y playlists.
- Reproducción con Howler.js y procesamiento mediante Web Audio API.
- Persistencia local con IndexedDB.
- Cola inteligente con Shuffle, Repeat y navegación estable.
- Recuperación de reproducción y posición exacta.
- Diseño responsive con controles optimizados para móvil.

## 🚀 Instalación local

### Requisitos

- Node.js 24 o superior.
- npm 11.12.0, definido en `frontend/package.json`.
- No se requieren variables de entorno ni credenciales para ejecutar la aplicación.

La versión de Node.js del repositorio está indicada en `.nvmrc`. Si tienes
`nvm`, selecciónala desde la raíz del proyecto:

```bash
nvm use
cd frontend
npm ci
npm run dev
```

Sin `nvm`, instala Node.js 24 o superior y npm 11.12.0; después ejecuta los
comandos desde `frontend/`. Vite inicia el servidor local en
[http://localhost:5173](http://localhost:5173).

### Scripts disponibles

Ejecuta estos comandos desde `frontend/`:

| Comando                          | Descripción                                                                 |
| -------------------------------- | --------------------------------------------------------------------------- |
| `npm run dev`                    | Inicia el servidor de desarrollo de Vite.                                   |
| `npm run build`                  | Comprueba TypeScript y genera la aplicación de producción en `dist/`.       |
| `npm run preview`                | Sirve localmente el build de producción.                                    |
| `npm run lint`                   | Ejecuta ESLint.                                                             |
| `npm run format`                 | Formatea los archivos con Prettier.                                         |
| `npm run format:check`           | Comprueba el formato sin modificar archivos.                                |
| `npm run audit:dependencies`     | Audita dependencias de producción con `npm audit`.                          |
| `npm test`                       | Ejecuta la suite de pruebas unitarias con Vitest.                           |
| `npm run test:coverage`          | Genera cobertura para los módulos seleccionados del proyecto.               |
| `npm run test:smoke`             | Comprueba rutas y recursos principales del build de producción.             |
| `npm run test:a11y`              | Ejecuta comprobaciones automatizadas de accesibilidad con axe y Playwright. |
| `npm run test:responsive`        | Comprueba la interfaz en cuatro tamaños de viewport.                        |
| `node ./tools/bundle-budget.mjs` | Informa el tamaño de los chunks y verifica el presupuesto del entrypoint.   |

Los scripts `test:smoke`, `test:a11y` y `test:responsive`, además del presupuesto
del bundle, requieren primero `npm run build`. Las pruebas extendidas de
reproducción están descritas en [docs/PLAYBACK_TESTS.md](docs/PLAYBACK_TESTS.md).

## 🏗️ Arquitectura y datos locales

Musie es una aplicación frontend; no requiere una cuenta ni un servidor propio.
La interfaz está en `frontend/src/components/`, el estado y la lógica del
reproductor en `frontend/src/store/`, y las utilidades y servicios compartidos
en `frontend/src/utils/` y `frontend/src/services/`.

- Zustand coordina la biblioteca, la cola, la reproducción y las preferencias.
- IndexedDB conserva el estado local y los datos de audio importados. El esquema
  persistido está versionado y se migra al rehidratar la aplicación.
- El catálogo completo se consulta y pagina desde IndexedDB; Zustand conserva
  los IDs de la biblioteca y una caché de hasta 100 pistas. Los respaldos
  recorren el catálogo completo solo cuando se solicitan.
- El navegador puede limitar o eliminar almacenamiento local. Exporta un
  respaldo periódicamente si necesitas conservar playlists y preferencias.
- En **Ajustes → Almacenamiento del navegador** puedes consultar la estimación
  de espacio y, si el navegador lo permite, solicitar almacenamiento persistente.
  La solicitud requiere una acción explícita y puede ser denegada; no garantiza
  que el navegador conserve los datos indefinidamente.
- **Ajustes → Descargar respaldo** genera un JSON con metadatos de canciones,
  playlists, álbumes, favoritos y preferencias del reproductor.
- El respaldo JSON no contiene los archivos de audio ni las portadas guardadas
  como datos incrustados. Conserva los archivos originales por separado; al
  restaurar, las canciones locales deben seguir disponibles en el almacenamiento
  del navegador o volver a importarse.

## 🔐 Privacidad y servicios externos

Los archivos de audio importados se procesan y almacenan en el navegador; Musie
no los sube a un servidor propio. Algunas funciones sí requieren Internet y
envían metadatos de la canción a servicios de terceros:

- La búsqueda de letras consulta **LRCLIB** con el título y el artista; también
  puede incluir el álbum y la duración.
- La búsqueda automática de portadas consulta **iTunes** y, si hace falta,
  **Deezer**, usando el título y el artista; la imagen elegida se descarga desde
  su proveedor.
- Si reproduces audio desde una URL externa, el navegador solicita el recurso
  al servidor indicado por esa URL.

Estas consultas están sujetas a la disponibilidad y a las políticas de los
respectivos proveedores. Musie no integra telemetría remota: los errores
técnicos se registran en la consola del navegador usando campos limitados
(categoría, contexto, fecha y tipo general de error), sin enviar el mensaje o
el stack del error a un servicio de analítica.

## 📲 PWA y publicación

Musie puede instalarse como aplicación web progresiva (PWA). El service worker
precarga los recursos de la aplicación incluidos en el build; esto no garantiza
que las búsquedas de letras, portadas ni las URLs de audio externas funcionen
sin conexión.

La demo se publica en [GitHub Pages](https://nicovel98.github.io/musie/). Un
push a `main` o una ejecución manual del workflow de GitHub Actions instala
dependencias y ejecuta la auditoría de dependencias, lint, pruebas unitarias,
build, presupuesto del bundle, accesibilidad, pruebas responsive y smoke test
antes de desplegar. La ruta base de producción es `/musie/`.

## 🛠️ Stack tecnológico

- React + Vite + TypeScript + Tailwind CSS
- Web Audio API para ecualizador y visualizador
- Howler.js para gestionar la reproducción
- IndexedDB para persistencia local
- Lucide React para iconos
- Framer Motion para animaciones

## 📚 Documentación

- **[Wireframe del reproductor](docs/WIREFRAME_REPRODUCTOR.md)**
- **[Pruebas de reproducción](docs/PLAYBACK_TESTS.md)**
