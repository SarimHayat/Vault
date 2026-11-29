# ReelVault — Local Social Reel Downloader & Media Studio

ReelVault is a full-stack React + Express application that inspects and batch-downloads public social media reels (Instagram Reels, TikTok, YouTube Shorts, and X) into your browser's IndexedDB local gallery with custom folders, per-clip quality and format selection, disk folder export, and an auto-updating `yt-dlp` download engine.

## Prerequisites

Make sure the following are installed on your machine and available in your `PATH`:

- **Node.js** `v22.18+` (recommended `v22+`) and `npm`
- **Python 3** (`python3` on macOS/Linux, or `python` on Windows)
- **FFmpeg** (`ffmpeg` on macOS/Linux/Windows for merging video/audio streams and converting formats)

> Note: You do **not** need to install `yt-dlp` manually — ReelVault automatically downloads and verifies the standalone `yt-dlp` binary into `.engine/yt-dlp` on first launch and updates it on click.

## Running Locally

**Windows:** just double-click `start-reelvault.bat`. It checks for Node/Python/FFmpeg, installs dependencies on first run, starts the server and opens the browser.

Manual way:

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Start the development server** (runs Express API + Vite dev server together on port `3000`):
   ```bash
   npm run dev
   ```

3. **Open in your browser**:
   Visit [http://localhost:3000](http://localhost:3000)

## Production Build

```bash
npm run build
NODE_ENV=production npm start
```

(On Windows PowerShell: `$env:NODE_ENV="production"; npm start`)

## Project Structure

- `server.ts` — Express server entry point + API endpoints (`/api/inspect`, `/api/download`, `/api/thumbnail`, `/api/engine/*`)
- `server/engine.ts` — `yt-dlp` & `ffmpeg` media extraction, SSE progress streaming, and GitHub release auto-updater
- `server/safeFetch.ts` — SSRF-safe image fetcher for the thumbnail proxy (DNS pinned at connect time, streaming size cap)
- `server/security.ts` — SSRF URL/DNS validation, filename sanitization, and path confinement
- `src/App.tsx` — Main studio workspace shell & batch queue orchestrator
- `src/components/` — TopBar, WorkspaceSidebar, CaptureWorkspace, GalleryWorkspace, FoldersWorkspace, EngineWorkspace, EngineUpdateBanner, ReelPlayerModal
- `src/lib/` — IndexedDB vault (`db.ts`), File System Access API disk export (`diskExport.ts`), API client (`api.ts`), formatters

## Configuration (environment variables)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `HOST` | `127.0.0.1` | Bind address. Localhost-only by default; set `0.0.0.0` to expose (the Docker image does). When bound to localhost, API requests with a non-local Host/Origin are rejected. |
| `MAX_CONCURRENT_JOBS` | `3` | Max simultaneous downloads (extra requests get HTTP 429) |
| `PYTHON_BIN` | `python3` / `python` | Python executable used to run yt-dlp |

## Android app (APK)

The app can run fully on an Android phone: the Python engine (yt-dlp on Python 3.13) and FFmpeg are bundled inside the APK, so no server is needed.
The APK is built by GitHub Actions (`.github/workflows/build-apk.yml`): the workflow generates the Android project with Capacitor, applies `android-overlay/`, and runs Gradle.

- `android-overlay/python/ytbridge.py` — the on-device download engine
- `android-overlay/java/` — the Capacitor plugin that bridges the UI to Python
- `android-overlay/patch-android.mjs` — Gradle/Chaquopy configuration applied to the generated project
- Limits: 64-bit ARM phones only; YouTube may fail because yt-dlp needs a JavaScript runtime there that Android doesn't provide.
