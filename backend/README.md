# KAPAH Backend (`/backend/`)

Los servicios de backend se ejecutan desde `/server.ts` y `/server/` (Node 22 + Express + WebSockets + `node:sqlite`) y opcionalmente `/python-backend/` (FastAPI + Stockfish nativo en MacBook Pro M1 Pro).

## Endpoints principales
- `GET /api/snapshot` — Estado completo de objetivos, tareas, agenda, recordatorios, dispositivos, tránsito y banderas del sistema.
- `POST /api/brain/chat`, `POST /api/brain/tts`, `POST /api/brain/transcribe` — Asistente multimodal server-side con `@google/genai` (`ai.interactions.create`).
- `GET/PUT /api/transit/*` — Salidas EMT Madrid MobilityLabs v2 y horarios programados locales.
- `POST /api/integrations/alexa/skill` y `/api/integrations/alexa/webhook` — Skill oficial de Alexa para Echo Dot 4.
- `POST /api/shortcuts/focus` — Webhook para Modos de Concentración de iOS (Atajos).
