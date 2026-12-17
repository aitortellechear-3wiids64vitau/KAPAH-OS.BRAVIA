# Sony Bravia KD-32W800 y Mando RMF-TX520E

## Especificaciones de pantalla y método elegido
- **Resolución nativa del panel**: **1366×768** (adaptación fluida 16:9 en `?mode=tv`).
- **Método principal**: Aplicación Android TV propia (`/tv-display/android-tv/`) compilable como APK e instalable por ADB, sin depender de Chromecast ni de iniciar una sesión manual desde el Mac en cada encendido.

## Arranque automático (`BootReceiver`)
- En Android TV, `android.intent.action.BOOT_COMPLETED` se emite tras un **arranque en frío** (desconexión eléctrica o reinicio completo).
- Al salir de **reposo profundo (standby)**, algunos televisores Sony reanudan la última app o estado de sistema sin disparar `BOOT_COMPLETED`.
- **Estado actual**: `PENDIENTE DE CONFIGURACIÓN` hasta probar el APK directamente sobre el KD-32W800 físico.

## Remapeo del mando RMF-TX520E (sin root)
El proyecto incluye `KeyMapperAccessibilityService` (`canRequestFilterKeyEvents="true"`), totalmente reversible, para comprobar cómo trata el firmware del KD-32W800 las teclas de acceso directo:
1. Instala y activa el servicio de accesibilidad en Android TV.
2. Ejecuta `adb logcat -s KAPAH_RMF` y pulsa **Prime Video**, **YouTube** o **Disney+**.
3. Si el evento llega al servicio, anota `keyCode` y `scanCode` para mapear el botón deseado a KAPAH TV Display.
4. Si el daemon de Sony intercepta la tecla de Prime Video a nivel de sistema antes de llegar al `AccessibilityService`, puede inhabilitarse de forma reversible con:
   ```bash
   adb shell pm disable-user --user 0 com.amazon.amazonvideo.livingroom
   ```
   (o asignar una tecla libre como `YouTube` / `TV` / número si se prefiere conservar Prime Video intacto).

## Limitación oficial de captura
La API REST IP de Sony Bravia (`SONY_BRAVIA_IP` + `SONY_BRAVIA_PSK`) permite encendido, apagado, volumen y entrada, pero **no expone el flujo de vídeo de pantalla** (`NO COMPATIBLE`). Para analizar imagen de Xbox o TDT/HDMI es necesaria una capturadora HDMI conectada al Mac.
