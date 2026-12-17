# KAPAH TV Display — Sony Bravia KD-32W800 (Android TV)

Esta carpeta contiene la arquitectura completa de visualización en televisor para **Sony Bravia KD-32W800** (resolución nativa del panel **1366×768**, relación **16:9**) y el mando **Sony RMF-TX520E**.

## Métodos de instalación en Sony Bravia KD-32W800

### Método 1 (Principal y recomendado): Aplicación Android TV nativa (`APK`)
Ubicada en `/tv-display/android-tv/`.
- Se instala como APK nativa con launcher Android TV (`LEANBACK_LAUNCHER`) sin depender de abrir navegador ni transmitir desde el Mac cada vez que enciendes la tele.
- Se conecta directamente al servidor KAPAH OS en tu MacBook Pro M1 Pro (`http://<IP_MAC>:3000/?mode=tv`) mediante WebView acelerada por hardware y WebSockets.
- Incluye `BootReceiver.kt` y `KeyMapperAccessibilityService.kt` para investigar y probar en el televisor real:
  1. Arranque automático al encender / reiniciar.
  2. Reasignación sin root y 100% reversible del botón **Prime Video** del mando **RMF-TX520E**.

> **Estado actual:** `PENDIENTE DE CONFIGURACIÓN / PENDIENTE DE PRUEBA EN TV REAL`. Ninguna función de arranque en reposo o remapeo de hardware del RMF-TX520E debe declararse operativa hasta verificarla físicamente en el KD-32W800.

### Método 2 (Alternativo): Navegador Android TV a pantalla completa
1. Instala **TV Bro** o **Browser** desde Google Play en tu Sony Bravia.
2. Abre `http://<IP_LOCAL_MAC>:3000/?mode=tv` y fija el modo `1366×768 Bravia`.

### Método 3 (Alternativo): Chromecast integrado
Desde Google Chrome en tu MacBook Pro M1 Pro (`Enviar > Transmitir pestaña`) hacia la Sony Bravia KD-32W800 cuando desees mostrar el panel puntualmente.
