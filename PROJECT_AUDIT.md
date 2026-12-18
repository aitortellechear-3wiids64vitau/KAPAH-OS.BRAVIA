# AUDITORÍA TÉCNICA DEL PROYECTO — `PROJECT_AUDIT.md`

Última actualización: 2026-12-18  
Alcance: Auditoría de independencia respecto al MacBook, fallos de cámara y micrófono en Android TV (Sony Bravia KD-32W800), transporte EMT Madrid (parada `5255`, línea `174`), temporizadores, recordatorios, planificador de estudio inteligente, automatización eléctrica L-V (`07:15` / `08:00`) y restricción de workflows GitHub Actions.

---

## 1. Diagnóstico de la arquitectura anterior

### A. Dependencia del MacBook (Resuelta)
- **Problema detectado**: `tv-display/android-tv/.../MainActivity.kt` y `KapahTvPrefs.kt` inicializaban `KEY_SERVER_URL` a `http://192.168.1.50:3000` (IP LAN del MacBook) o cadena vacía, obligando a tener el servidor encendido en el MacBook para usar IA, calendario, transporte y recordatorios en la TV.
- **Solución implementada**:
  - `KapahTvPrefs` pasa a usar por defecto la URL cloud de KAPAH (`https://ais-pre-5hhqyf2mic2kxphjgqf4zp-685024783788.europe-west1.run.app`), configurable desde Ajustes de la TV si el usuario aloja su propia instancia.
  - Todas las claves API (`GEMINI_API_KEY`, `GROQ_API_KEY`, `OPENROUTER_API_KEY`, `EMT_CLIENT_ID`, `EMT_PASS_KEY`, etc.) se mantienen **exclusivamente** en el servidor remoto.
  - Caché offline persistente en la TV (`SharedPreferences`) + temporizadores/recordatorios locales + acceso directo a Open-Meteo cuando no hay red hacia el backend.

### B. Cámara en Android TV (Por qué fallaba y cómo se corrige)
- **Fallos detectados en `MainActivity.kt`**:
  1. El botón `camTestBtn` ("Probar Cámara Real") no iniciaba ningún flujo de cámara ni refrescaba la disponibilidad: solo llamaba a `renderCurrentTab()`.
  2. `openFirstCameraOnSurface` abría `CameraDevice` y `createCaptureSession` con `handler = null` sobre el hilo principal, sin `HandlerThread` dedicado, sin ajustar la relación de aspecto del `SurfaceTexture` ni cerrar sesiones previas antes de reabrir.
  3. No existía `CameraManager.AvailabilityCallback` para detectar en caliente la conexión o desconexión de una webcam USB UVC estándar en la KD-32W800.
- **Solución implementada**: Nuevo módulo `CameraHardwareController.kt` con `HandlerThread`, `CameraManager.AvailabilityCallback`, cierre seguro de `CameraCaptureSession`/`CameraDevice`, ajuste de buffer del `TextureView` y mensaje honesto si la Sony Bravia KD-32W800 no tiene ninguna cámara física conectada (sin simular jamás vídeo falso).

### C. Micrófono y Voz Continua en Android TV (Por qué fallaba y cómo se corrige)
- **Fallos detectados en `MainActivity.kt`**:
  1. `KEY_MIC_ENABLED` estaba a `false` por defecto, bloqueando el micrófono hasta entrar manualmente en otra pestaña.
  2. Solo existía dictado puntual por botón (`startVoiceDictation`), sin bucle continuo con detección de palabra de activación `"KAPAH"` ni ventana de conversación seguida tras la respuesta TTS.
  3. Si la Sony Bravia devolvía error en `SpeechRecognizer` (p. ej. códigos 5, 7, 9 o ausencia de reconocimiento continuo en la ROM Android TV), no existía respaldo de captura real.
  4. No se verificaba con `AudioRecord` si entraba audio PCM real o si el micrófono físico estaba desconectado/silenciado.
- **Solución implementada**: Nuevo módulo `VoiceAssistantEngine.kt` con:
  - Solicitud clara de `RECORD_AUDIO` al abrir la app.
  - Monitorización real de amplitud PCM con `AudioRecord` (sin grabar en disco) para verificar señal real de entrada y alimentar la visualización animada del orbe HUD.
  - Bucle continuo en primer plano con `SpeechRecognizer` (`es-ES`) + detección de `"KAPAH"` + modo conversación continua de seguimiento tras responder por TTS.
  - Respaldo automático con captura temporal en memoria (`AudioRecord` WAV corto por detección de voz / pulsación) enviado a `/api/brain/transcribe` cuando `SpeechRecognizer` falla o no está disponible.
  - Parada automática en `onPause()` / `onStop()` (cero escucha en segundo plano) + botón visible de silencio/activación de micrófono.

### D. EMT Madrid Bus `174` en Parada `5255`
- **Problema detectado**: `server/db.ts` inicializaba `transit_config` con `stop_id = ''` y `favorite_lines = ''`.
- **Solución implementada**: Valor por defecto y migración automática de configuraciones vacías a `city = 'Madrid'`, `provider = 'emt_madrid'`, `stop_id = '5255'`, `stop_name = 'Parada 5255 · Línea 174'`, `favorite_lines = '174'`, manteniendo edición completa desde el Centro de Control Web. Nunca inventa tiempos si faltan `EMT_CLIENT_ID` / `EMT_PASS_KEY` o la API está caída.

### E. Temporizadores, Recordatorios con Fecha/Hora y Planificador de Estudio
- **Faltaban**: Persistencia real de temporizadores en TV y servidor, recordatorios con fecha/hora y notificaciones locales, y motor inteligente de planificación de estudio para exámenes.
- **Solución implementada**:
  - `server/study.ts` + tablas `study_exams`, `study_sessions`, `study_unavailable_days`, `timers` y `bravia_schedule`.
  - Motor de planificación que calcula carga recomendada según dificultad y temas, evita atracones el último día, reserva repaso final, explica el reparto y se reajusta al completar sesiones o marcar días no disponibles.
  - `TimerAndReminderManager.kt` en Android TV con cuenta atrás persistente en tiempo real, alerta sonora (`ToneGenerator`) + notificación al finalizar, y supervivencia ante cierres/reinicios de la app.

### F. Encendido y Apagado Programado Sony Bravia KD-32W800 (L-V `07:15` / `08:00`)
- **Realidad técnica documentada con transparencia**:
  - Una app Android TV normal sin privilegios de sistema ni fabricante NO puede encender un televisor que esté en *apagado eléctrico completo* (desenchufado o *deep standby* sin interfaz de red activa).
  - Para que funcione de lunes a viernes a las `07:15` (y se apague a las `08:00`, omitiendo sábados y domingos) mediante KAPAH:
    1. **Apagado (`08:00`)**: Posible por Control IP Bravia (`/sony/system` `setPowerStatus: false`) o mediante Home Assistant / HDMI-CEC.
    2. **Encendido (`07:15`)**: Requiere que la KD-32W800 tenga activado **Inicio remoto / Wake-on-LAN (WoL)** y red en reposo (lo que aumenta ligeramente el consumo en espera) usando paquete mágico WoL + `setPowerStatus: true`, o bien **Temporizador de encendido interno** del propio televisor Sony, o dispositivo externo conectado por **HDMI-CEC**, o **enchufe inteligente** en Home Assistant.
  - KAPAH implementa la programación L-V (`07:15` / `08:00`), envío de WoL (`dgram` UDP), Control IP Bravia y comprobación honesta de requisitos en el Centro de Control y la TV.

---

## 2. Regla de Workflows GitHub Actions
- Se conservan únicamente:
  - `.github/workflows/build-android-kapah-tv.yml` (KAPAH Bravia Principal)
  - `.github/workflows/build-android-info-crt.yml` (KAPAH INFO CRT — proyecto conservado intacto sin cambios)
- Se eliminaron `build-web.yml`, `build-macos.yml` y `build-ios.yml` para restringir GitHub Actions exclusivamente a KAPAH Bravia y KAPAH INFO CRT.
