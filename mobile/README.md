# KAPAH Mobile — iPhone 16 Plus (`/mobile/`)

La versión móvil funciona como **PWA instalable en iOS Safari** sin requerir compilación nativa Xcode:

1. Abre la URL de KAPAH OS en **Safari** desde tu iPhone 16 Plus.
2. Pulsa **Compartir** -> **Añadir a pantalla de inicio** (`apple-touch-icon.png` y `manifest.webmanifest` ya configurados).
3. Configura en la app **Atajos (Shortcuts)** de iOS una automatización al activar *Trabajo*, *Estudio* o *Descanso* que envíe un `POST` a `/api/shortcuts/focus` con cabecera `x-kapah-shortcut-secret` y JSON `{"focusMode": "Estudio", "isActive": true}`.
