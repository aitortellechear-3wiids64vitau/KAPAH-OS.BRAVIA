# Arquitectura de KAPAH OS

## Visión general
KAPAH OS funciona como un nodo central en red local (habitualmente el **MacBook Pro M1 Pro**) con almacenamiento SQLite (`kapah.db`), API REST en Express, sincronización en tiempo real mediante WebSockets (`/ws`) e interfaces adaptadas para cada dispositivo:

1. **MacBook Pro M1 Pro (Control completo + Companion Python/Stockfish)**: ejecuta el servidor principal en el puerto `3000` y el backend companion opcional en el puerto `8000`.
2. **Sony Bravia KD-32W800 (TV Display 1366×768)**: APK Android TV nativo en `/tv-display/android-tv/` que carga el modo `?mode=tv` y responde al mando **RMF-TX520E** sin depender de abrir manualmente el Mac.
3. **iPhone 16 Plus (Móvil PWA + Atajos iOS)**: app web progresiva instalada desde Safari y sincronización de Modos de Concentración mediante webhook.
4. **Amazon Echo Dot 4 (Alexa Skill oficial)**: interacción por voz mediante intents de Alexa hacia `/api/integrations/alexa/skill`, manteniendo intacto el firmware de Amazon.
5. **Xbox Series S**: análisis táctico de juegos/ajedrez cuando recibe vídeo mediante capturadora HDMI conectada al Mac.
