# Arquitectura Compartida Multiplataforma — KAPAH OS

Todos los clientes (**Web + Sony Bravia Browser**, **KAPAH Principal Android TV**, **KAPAH INFO CRT**, **macOS App**, **iOS App**) comparten contratos REST/WebSocket unificados contra el núcleo **KAPAH Core (`server.ts` + SQLite `kapah.db`)**.

## 1. Principio de Seguridad y Cero Claves en Cliente
- Las claves de IA (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`) y transporte (`EMT_CLIENT_ID`, `EMT_PASSKEY`) viven **exclusivamente** en `.env` / secretos del servidor.
- Ningún APK, `.app`, `.ipa` ni el bundle frontend JavaScript almacena ni solicita claves API en formularios de usuario.
- El endpoint `GET /api/ai/status` solo expone booleanos `configured: true | false`, la lista de modelos gratuitos disponibles y las preferencias activas (`aiProvider`, `aiModel`, `briefTvReplies`, `rememberPreferences`).

## 2. Contratos API Compartidos

| Endpoint | Método | Consumidores | Función |
| --- | --- | --- | --- |
| `/api/snapshot` | `GET` | Web HUD, Bravia Web | Estado completo de objetivos, tareas, agenda, dispositivos, memorias y flags |
| `/api/crt/sync` | `GET` | KAPAH TV APK, KAPAH INFO CRT APK, macOS, iOS | Payload compacto sincronizado (hora servidor, clima, tareas, objetivos, agenda, recordatorios, actividad, tránsito) |
| `/api/weather` | `GET` | Todos | Clima real mediante Open-Meteo (caché 10 min; si no hay red devuelve `online: false` sin datos falsos) |
| `/api/ai/status` | `GET` | Web, macOS, iOS | Estado real de proveedores IA configurados y opciones disponibles |
| `/api/brain/chat` | `POST` | Todos | Chat multimodal con memoria de sesión, historial (últimos 8 turnos), `briefMode` para TV y proveedor configurable (`gemini`, `groq`, `openrouter`). Devuelve HTTP 500 explícito si falla o falta clave |
| `/api/system/flags` | `POST` | Web, macOS, iOS | Persiste `aiProvider`, `aiModel`, `briefTvReplies`, `rememberPreferences`, `weatherCity`, `wakeWord`, `focusMode`, `notificationsMuted` |
| `/api/transit/status` | `GET` | Web, TV, CRT | Salidas EMT Madrid o horarios programados locales |
| `/ws` | `WS` | Web | Sincronización en tiempo real (`state:changed`, `routine:executed`) |

## 3. Modelos de IA Gratuitos Soportados en Servidor
1. **Google Gemini (`gemini`)**: Nivel gratuito en Google AI Studio (`gemini-4-hydrogen`, `gemini-3.5-flash-lite`) mediante `@google/genai` `ai.interactions.create`.
2. **Groq (`groq`)**: Nivel gratuito de alta velocidad (`llama-3.3-70b-versatile`, `llama-3.1-8b-instant`) mediante API OpenAI-compatible en `api.groq.com`.
3. **OpenRouter (`openrouter`)**: Modelos gratuitos (`meta-llama/llama-3.3-70b-instruct:free`, `google/gemma-3-27b-it:free`) en `openrouter.ai`.

## 4. Funcionamiento Offline Independiente
- **KAPAH INFO CRT (`com.kapah.infocrt`)**: Opera 100 % sin cuenta ni red usando SQLite local (`CrtLocalDb`) con editor D-pad nativo en Android TV y sincronización opcional con `GET /api/crt/sync`.
- **KAPAH Principal TV (`com.kapah.tv`)**: Persiste preferencias, proveedor URL y permisos en `SharedPreferences` (`KapahTvPrefs`) y abre pantalla nativa sin depender de que el servidor esté encendido.
