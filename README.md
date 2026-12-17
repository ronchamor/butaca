# 🍿 Butaca

Tu propia plataforma tipo Infuse para ver las series y películas que tenés en **Google Drive**, sin descargarlas ni moverlas.

## Qué hace

| Función | |
|---|---|
| Ver videos directo desde Drive (con adelantar y retroceder) | ✅ |
| Reconoce series, temporadas y episodios por nombre de archivo o carpeta | ✅ |
| Portadas, fondos, descripciones y nombres de episodios (TMDB) | ✅ con clave gratis |
| "Continuar viendo" y "Siguientes episodios" | ✅ |
| Recuerda el minuto exacto de cada episodio | ✅ |
| Paso automático al siguiente episodio con cuenta regresiva | ✅ |
| Botón "Saltar intro" (marcás la intro una vez y sirve para toda la serie) | ✅ |
| Marcar episodios o temporadas como vistos | ✅ |
| Subtítulos .srt/.vtt desde Drive o desde tu Mac, con tamaño y desfase ajustables | ✅ |
| Velocidad de reproducción, imagen en imagen, pantalla completa | ✅ |
| Atajos de teclado y teclas multimedia del Mac | ✅ |
| Sincronización del progreso entre dispositivos (en una carpeta oculta de tu Drive) | ✅ |
| Búsqueda | ✅ |
| Cambiar pista de audio | ✅ en MKV (en MP4, solo en Safari) |
| MKV con HEVC (como los de The Boondocks) | ✅ con el lector propio |
| Subtítulos integrados en el MKV | ✅ |
| Audio AC3/DTS | ⚠️ Depende del navegador (ver abajo) |

---

## Instalación (unos 15 minutos, una sola vez)

### Paso 1 — Copiá la carpeta
Descomprimí `Butaca.zip` donde quieras, por ejemplo en `Documentos/Butaca`.

### Paso 2 — Creá tu acceso a Google Drive (gratis)

1. Entrá a **https://console.cloud.google.com** con tu cuenta de Google.
2. Arriba, en el selector de proyectos, elegí **Proyecto nuevo** y ponele de nombre `Butaca`.
3. En el buscador de arriba escribí **Google Drive API**, entrá y apretá **Habilitar**.
4. Andá a **Google Auth Platform** (en algunas cuentas sale como "Pantalla de consentimiento de OAuth"):
   - **Branding / Información de la app:** nombre `Butaca` y tu correo.
   - **Público:** elegí **Externo** y, en **Usuarios de prueba**, agregá tu propio correo de Gmail (y el de quien quieras que la use).
   - **Acceso a datos:** agregá estos dos permisos:
     - `.../auth/drive.readonly`
     - `.../auth/drive.appdata`
5. Andá a **Clientes** (o "Credenciales" → **Crear credenciales** → **ID de cliente de OAuth**):
   - Tipo de aplicación: **Aplicación web**
   - **Orígenes autorizados de JavaScript:** `http://localhost:8080`
   - Guardá y copiá el **ID de cliente** (termina en `.apps.googleusercontent.com`).
6. Abrí `config.js` con cualquier editor de texto y pegalo en `GOOGLE_CLIENT_ID`.

> Como la app está "en prueba", Google te va a mostrar un aviso de **"Google no verificó esta app"** al iniciar sesión. Es normal porque la app es tuya: tocá **Continuar**.

### Paso 3 — Portadas y descripciones (opcional, muy recomendado)

1. Creá una cuenta gratis en **https://www.themoviedb.org**.
2. Andá a **Configuración → API** y pedí una clave (uso personal).
3. Copiá el **"Token de acceso de lectura a la API"** (el largo) o la **"Clave de la API"** (la corta).
4. Pegala en `config.js`, en `TMDB_API_KEY`.

### Paso 4 — Abrir Butaca
Hacé doble clic en **`Abrir Butaca.command`**.

- La primera vez, macOS puede decir que no se puede abrir. En ese caso, hacé **clic derecho → Abrir → Abrir**.
- Si dice que no tiene permiso, abrí la Terminal en la carpeta y ejecutá: `chmod +x "Abrir Butaca.command"`.
- Si te pide instalar las herramientas de desarrollador (para `python3`), aceptá.

Se abre Chrome en `http://localhost:8080`. Iniciá sesión, tocá **Agregar carpeta de Drive** y elegí la carpeta de *The Boondocks* (o una carpeta con todas tus series).

---

## Cómo nombrar los archivos para que los reconozca

Cualquiera de estas formas funciona:

```
The Boondocks/
  Temporada 1/
    The.Boondocks.S01E01.The.Garden.Party.mkv
    The Boondocks 1x02 The Trial of R Kelly.mp4
  Season 2/
    01 - Thank You for Not Snitching.mp4
Películas/
  Shrek (2001).mp4
  Coco (2017)/pelicula.mp4
```

- Las temporadas se detectan por `S01E02`, `1x02` o por la carpeta (`Temporada 1`, `Season 1`, `S1`, `Especiales`).
- Si un episodio sale mal, revisá el nombre del archivo.
- Si la portada de una serie es la equivocada, entrá a la serie y tocá **Corregir datos**.
- Los subtítulos se encuentran solos si están en la misma carpeta y se llaman igual que el video (`episodio.es.srt`) o tienen el mismo código `S01E02`.

## Marcar la intro y los créditos

Mientras ves un episodio, tocá el ícono de la **bandera** (🚩):
1. Pausá cuando empieza la intro → **La intro empieza aquí**.
2. Pausá cuando termina → **La intro termina aquí**.
3. Opcional: cuando empiezan los créditos → **Los créditos empiezan aquí** (ahí aparece "Siguiente episodio").

Se guarda para toda la serie y se sincroniza con tus otros dispositivos.

## Atajos de teclado

| Tecla | Acción |
|---|---|
| Espacio / K | Pausa |
| ← / → | Retroceder / adelantar 10 s |
| ↑ / ↓ | Volumen |
| F | Pantalla completa |
| M | Silencio |
| C | Subtítulos |
| S | Saltar intro |
| N | Siguiente episodio |
| < / > | Velocidad |
| Esc | Volver |

---

## Limitaciones (cosas del navegador, no de Drive)

- **Formatos:** Chrome reproduce directo los **MP4 con H.264 + AAC**. Los **MKV** los abre el lector propio de Butaca (`mkv.js`), que los reempaqueta a MP4 mientras reproduce, sin volver a codificarlos. Funciona con video **HEVC/H.265, H.264 o AV1** y audio **AAC, Opus, FLAC o MP3**, y lee los subtítulos de texto que vienen dentro del MKV. El HEVC necesita un Mac que lo decodifique por hardware (cualquier Mac con chip M, o Intel de 2017 en adelante) y Chrome actualizado.
- **Audio AC3/E-AC3 o DTS:** Chrome no los reproduce. Si el MKV trae otra pista compatible, Butaca la elige sola. Si no, el video se ve sin sonido. Safari sí reproduce AC3/E-AC3. La alternativa definitiva es convertir el audio con HandBrake.
- **Sesión:** Google da permisos por 1 hora. Butaca los renueva solo cuando hacés clic en algo. Si estás viendo varios episodios seguidos sin tocar nada, puede aparecer un aviso de **Renovar sesión**: un clic y sigue.
- **iPhone:** funciona desde Safari una vez publicada en GitHub Pages (ver abajo). En el iPhone no hay botón de pantalla completa: girá el teléfono y los controles se ocultan solos.

---

## Publicar en GitHub Pages (para usarla en el iPhone)

1. Creá una cuenta en **https://github.com** y un repositorio **público** llamado `butaca`.
2. En el repositorio: **Add file → Upload files**, arrastrá todos los archivos de la carpeta (incluido tu `config.js`) y tocá **Commit changes**.
3. **Settings → Pages → Branch: main → / (root) → Save**. En un par de minutos queda en `https://TU-USUARIO.github.io/butaca/`.
4. En Google Cloud → **Clientes → Butaca**, agregá:
   - en **Orígenes autorizados de JavaScript**: `https://TU-USUARIO.github.io`
   - en **URI de redireccionamiento autorizados**: `https://TU-USUARIO.github.io/butaca/`
5. En el iPhone, abrí esa dirección en **Safari**, iniciá sesión y tocá **Compartir → Agregar a pantalla de inicio**.

Para actualizar Butaca más adelante, volvé a subir los archivos que cambiaron con **Upload files**.

## Cómo funciona por dentro (para aprender)

- `index.html` — la estructura de la página.
- `styles.css` — todo el diseño.
- `app.js` — la app: inicio de sesión con Google, lectura de carpetas con la API de Drive, reconocimiento de episodios, TMDB, progreso, sincronización y el reproductor.
- `mkv.js` — el lector de MKV: lee el archivo por pedazos, entiende el formato Matroska y arma un MP4 fragmentado al vuelo para el `<video>` (con Media Source Extensions).
- `sw.js` — un **Service Worker**: intercepta las peticiones del `<video>` a `/stream/ID` y las convierte en peticiones autenticadas a Drive, pidiendo solo los pedazos (rangos de bytes) que hacen falta. Así se puede adelantar sin descargar todo.
- `config.js` — tus claves.
- `manifest.json` e `icon-*.png` — nombre e ícono para cuando la agregás a la pantalla de inicio del iPhone.

El progreso se guarda en el navegador (`localStorage`) y también en `butaca-sync.json`, dentro de la carpeta oculta de la app en tu Drive (no aparece entre tus archivos normales).

## Ideas para la próxima versión
- Publicarla en GitHub Pages para usarla en iPhone, iPad y Apple TV (por AirPlay desde Safari).
- Perfiles (por ejemplo, uno para cada persona de la casa).
- Integración con Trakt.
- Conectarla con tu extensión de watch party para ver con amigos.
