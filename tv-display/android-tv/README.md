# Compilación e Instalación en Sony Bravia KD-32W800 (APK Nativa)

Este proyecto genera una aplicación Android TV (`com.kapah.tv`) específica para la **Sony Bravia KD-32W800** y el mando **RMF-TX520E**, sin root y sin modificar firmware.

## 1. Compilar el APK en tu MacBook Pro M1 Pro
1. Abre `/tv-display/android-tv` en **Android Studio** (o usa Gradle CLI si tienes Android SDK instalado).
2. Genera el APK:
   ```bash
   ./gradlew assembleDebug
   ```
   El APK quedará en `app/build/outputs/apk/debug/app-debug.apk`.

## 2. Instalar en la Sony Bravia KD-32W800 por ADB (Wi-Fi)
1. En la Sony Bravia: **Ajustes > Preferencias del dispositivo > Información > Compilación** (pulsa 7 veces para activar Opciones de desarrollador).
2. Activa **Depuración por ADB** y anota la IP de la TV.
3. Desde el MacBook Pro M1 Pro:
   ```bash
   adb connect <IP_SONY_BRAVIA>:5555
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   ```

## 3. Verificar botón Prime Video del mando RMF-TX520E (Sin root y reversible)
1. En la TV: **Ajustes > Preferencias del dispositivo > Accesibilidad > KAPAH Remap RMF-TX520E** -> Activar.
2. Ejecuta en el Mac:
   ```bash
   adb logcat -s KAPAH_RMF
   ```
3. Pulsa **Prime Video**, **YouTube** y **Disney+** una vez cada uno para comprobar si el firmware del KD-32W800 entrega `keyCode`/`scanCode` distintos al `AccessibilityService`.
   - Si aparecen `scanCode` diferentes en Logcat, el servicio puede distinguir `Prime Video` sin afectar a `YouTube` ni `Disney+`.
   - Si no aparece log porque Sony intercepta la tecla antes de Accesibilidad, la alternativa reversible sin root es:
     - Deshabilitar Prime Video (`adb shell pm disable-user --user 0 com.amazon.amazonvideo.livingroom`, reversible con `pm enable`), o
     - Mapear un botón libre del mando RMF-TX520E (ej. botón rojo/azul/TV).
