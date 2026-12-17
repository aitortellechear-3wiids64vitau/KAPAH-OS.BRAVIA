# KAPAH OS — Personal AI System Multiplataforma

Plataforma inteligente personal, centro de control doméstico y asistente multimodal diseñado para **Aitor** en **Web (AI Studio + navegador Sony Bravia)**, **Android TV nativo (Sony Bravia KD-32W800 + DIGI Android TV)**, **macOS Apple Silicon (MacBook Pro M1 Pro)** e **iOS (iPhone 16 Plus)**.

## Módulos y Aplicaciones en este Repositorio

| Plataforma / App | Directorio | Estado real | Entregable / Workflow CI |
| --- | --- | --- | --- |
| **Web + Backend Core (Node/Express/SQLite/React)** | `/src`, `/server`, `/server.ts` | Compilado y verificado localmente | `KAPAH-Web.zip` (`.github/workflows/build-web.yml`) |
| **KAPAH Principal — Sony Bravia KD-32W800** | `/tv-display/android-tv/` | Crash de inicio corregido (`Theme.AppCompat`); listo para Gradle CI | `KAPAH-TV.apk` (`.github/workflows/build-android-kapah-tv.yml`) |
| **KAPAH INFO CRT — Android TV DIGI** | `/kapah-info-crt/` | App independiente CRT offline SQLite + sync; lista para Gradle CI | `KAPAH-INFO-CRT.apk` (`.github/workflows/build-android-info-crt.yml`) |
| **KAPAH macOS ARM64 (Apple Silicon)** | `/macos-app/`, `/scripts/build-macos-app.sh` | Proyecto SwiftUI + script universal; compila en runner `macos-14` | `KAPAH-macOS-ARM64.app.zip` (`.github/workflows/build-macos.yml`) |
| **KAPAH iOS (iPhone 16 Plus)** | `/ios-app/` | Proyecto Xcode `com.kapah.ios`; `.ipa` requiere firma Apple Developer | `KAPAH-iOS.ipa` condicional (`.github/workflows/build-ios.yml`) |
| **Companion Python FastAPI + Stockfish** | `/python-backend/` | Sintaxis validada con `py_compile` | Ejecución local en macOS M1 Pro |

## Hallazgos de Auditoría y Seguridad
- Consulta [`PROJECT_AUDIT.md`](./PROJECT_AUDIT.md) para el análisis completo de las 5 causas que provocaban el cierre al abrir la APK anterior en Sony Bravia.
- Consulta [`docs/SHARED_ARCHITECTURE.md`](./docs/SHARED_ARCHITECTURE.md) y [`docs/TESTING_CHECKLIST.md`](./docs/TESTING_CHECKLIST.md).
- **Seguridad**: Ninguna clave API (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, EMT Madrid) se incluye en clientes móviles/TV/Web. Toda inferencia pasa por el servidor.

## Arranque Rápido en MacBook Pro M1 Pro
```bash
cp .env.example .env
npm install
npm run dev
```
Visita `http://localhost:3000` (escritorio/móvil) o `http://localhost:3000/?mode=tv` (modo televisión con cruceta D-Pad).
