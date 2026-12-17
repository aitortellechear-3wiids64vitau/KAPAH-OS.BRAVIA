# KAPAH OS — Personal AI System

Plataforma inteligente personal, centro de control doméstico y sistema de organización multimodal diseñado para **Aitor** con soporte real para **MacBook Pro M1 Pro**, **Sony Bravia KD-32W800 (Android TV)** con mando **RMF-TX520E**, **iPhone 16 Plus (PWA + Atajos)**, **Xbox Series S** y **Amazon Echo Dot 4 (Alexa Skill oficial)**.

## Módulos principales
- **Voice First**: Palabra de activación configurable (`"Kapah"`), escucha continua en el navegador con interruptor de privacidad, ejecución de órdenes sobre objetivos, agenda, TV y autobús, y respuesta hablada en español.
- **KAPAH Brain**: Asistente conversacional multimodal con Gemini (`@google/genai` server-side) y *function calling* directo sobre SQLite y transporte.
- **KAPAH Transit**: Consultor matinal de autobuses conectado a **EMT Madrid MobilityLabs v2** y horarios programados locales como respaldo explícito (sin tiempos inventados).
- **KAPAH TV Display**: Interfaz `1366×768` y `16:9` en `?mode=tv` + proyecto nativo **Android TV APK (Kotlin)** en `/tv-display/android-tv/` con `BootReceiver` y `KeyMapperAccessibilityService` para probar el mapeo del mando **RMF-TX520E**.
- **KAPAH Life**: Objetivos, tareas, calendario con importación `.ics` y deduplicación por `external_id`, recordatorios y webhook de Modos de Concentración de iOS.
- **KAPAH Vision & Screen**: Cámara USB 100 % local sin retención de vídeo ni envío externo; análisis de pantalla macOS autorizada y tableros HDMI Xbox con Stockfish.
- **KAPAH Home & Alexa**: Bridge IP para Sony Bravia, bridge Home Assistant y Skill oficial de Alexa para Echo Dot 4 (`/integrations/alexa/`).

## Estructura del repositorio
```text
/
├── src/                  # Aplicación React + Vite + Tailwind (runtime principal)
├── server/               # API Express, SQLite (node:sqlite), WebSockets, Gemini, Transit
├── server.ts             # Punto de entrada full-stack (puerto 3000)
├── python-backend/       # Companion FastAPI + Stockfish nativo Apple Silicon (M1 Pro)
├── tv-display/           # Modo TV 1366x768 + APK Android TV Kotlin (/android-tv/)
├── frontend/             # Documentación de arquitectura de interfaz y diseño HUD
├── backend/              # Documentación de API REST, WebSockets y variables de entorno
├── mobile/               # Guía PWA para iPhone 16 Plus e iOS Focus Shortcuts
├── voice/                # Configuración de palabra de activación y flujo Voice First
├── vision/               # Política de privacidad local y cero retención de cámara
├── integrations/         # Alexa Interaction Model y configuración Home Assistant
├── database/             # Esquema SQLite canónico (schema.sql)
├── docs/                 # Arquitectura, Sony Bravia KD-32W800, Alexa y guía GitHub
└── scripts/              # Automatización de instalación en macOS M1 Pro
```

## Arranque rápido en MacBook Pro M1 Pro
```bash
cp .env.example .env
npm install
npm run dev
```
Consulta [`docs/GITHUB_SETUP.md`](./docs/GITHUB_SETUP.md) para crear y subir tu repositorio privado **`KAPAH-OS`** sin incluir claves ni la base de datos local `kapah.db`.
