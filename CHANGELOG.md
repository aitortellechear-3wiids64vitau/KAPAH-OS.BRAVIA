# Changelog — KAPAH OS

## [1.1.0] — Voice First, KAPAH Transit, TV Display & GitHub Layout
- **Voice First**: Wake word configurable (`"Kapah"` por defecto), escucha continua local en `es-ES`, pausa rápida de privacidad, lectura natural por voz y ejecución de órdenes en lenguaje natural.
- **KAPAH Transit**: Integración oficial con **EMT Madrid MobilityLabs v2** (`EMT_CLIENT_ID`, `EMT_PASS_KEY`), soporte de horarios programados locales y etiqueta explícita cuando no hay datos en tiempo real. Nueva herramienta `get_next_bus` en KAPAH Brain.
- **KAPAH TV Display & Sony Bravia KD-32W800**: Modo `/tv-display/` (`?mode=tv`) optimizado para **1366×768** y **16:9** con pantalla de descanso y navegación por cruceta (D-pad). Proyecto **Android TV APK (Kotlin)** en `/tv-display/android-tv/` con `BootReceiver` y `KeyMapperAccessibilityService` para probar los códigos del mando **RMF-TX520E**.
- **Alexa Oficial (Echo Dot 4)**: Endpoints `POST /api/integrations/alexa/skill` y `POST /api/integrations/alexa/webhook` con modelo en español (`/integrations/alexa/skill-model.json`) manteniendo intacto el firmware oficial de Amazon.
- **Estructura KAPAH-OS**: Documentación, esquemas, scripts macOS M1, configuración Home Assistant, GitHub Actions CI y reglas estrictas de `.gitignore`.

## [1.0.0] — Núcleo KAPAH OS
- Interfaz HUD futurista adaptable a TV, Mac y móvil PWA.
- **KAPAH Brain** multimodal server-side (`@google/genai`), **KAPAH Life** (objetivos, tareas, calendario `.ics`, recordatorios, Atajos iOS), **KAPAH Vision** (cámara USB local con interruptor físico/visual y cero retención), **KAPAH Screen** (Mac `getDisplayMedia`, Xbox HDMI/Stockfish FEN) y **KAPAH Home** (Home Assistant, Sony Bravia IP REST y rutinas).
- Backend companion FastAPI + Stockfish para MacBook Pro M1 Pro en `/python-backend/`.
