# AUDITORÍA TÉCNICA DEL PROYECTO — `PROJECT_AUDIT.md`

Fecha de auditoría: 2026-12-17  
Alcance: Revisión integral del código fuente, dependencias, compilación, seguridad, arquitectura y diagnóstico del cierre inesperado de la aplicación Android TV en **Sony Bravia KD-32W800**.

---

## 1. Inventario del proyecto existente

| Capa | Ubicación | Stack real encontrado | Estado verificado antes de la reconstrucción |
| :--- | :--- | :--- | :--- |
| **Web + PWA** | `/src/`, `/public/`, `vite.config.ts`, `index.html` | React 19, TypeScript 7, Tailwind CSS v4, `vite-plugin-pwa`, Lucide Icons | Compila (`tsc --noEmit` y `vite build` pasan). Modo TV web (`?mode=tv`) existente, pero sin gestión completa de foco D-Pad ni configuración multi-proveedor de IA ni clima real. |
| **Backend Principal** | `/server.ts`, `/server/` | Node 22 (`node:sqlite`), Express 4, WebSockets (`ws`), `@google/genai` | Operativo en puerto `3000`. Usa `ai.interactions.create` con `gemini-4-hydrogen`, `gemini-3.8-flash-lite-tts` y `gemini-3.5-transcribe`. Falta endpoint meteorológico gratuito real (Open-Meteo), soporte de modo conciso para TV (`briefTvReplies`), configuración dinámica de modelo/proveedor y endpoints de sincronización específicos para `KAPAH INFO CRT`. |
| **Companion macOS Python** | `/python-backend/` | FastAPI, Uvicorn, `httpx`, Stockfish CLI | Sintaxis válida (`py_compile`), pensado para Stockfish en Apple Silicon; NO genera una aplicación `.app` nativa macOS. |
| **Android TV (`KAPAH TV`)** | `/tv-display/android-tv/` | Kotlin + Gradle 8.7.2 + AndroidX AppCompat/Leanback + `WebView` | **FALLA CRÍTICA AL ABRIR EL APK** (ver sección 2). Carece de Gradle Wrapper (`gradlew`), iconos/banners Leanback, interfaz nativa sin depender de WebView, comprobación real de cámara/micrófono y recuperación offline. |
| **macOS `.app`** | *(No existía)* | — | Solo existía backend Python CLI; no existía proyecto SwiftUI/AppKit ni paquete `.app`. |
| **iOS `.ipa` / Xcode** | `/mobile/` | Solo documentación PWA Safari | No existía proyecto nativo Xcode / SwiftUI. |
| **DIGI Android TV (`KAPAH INFO CRT`)** | *(No existía)* | — | No existía ninguna aplicación independiente con estética CRT ni persistencia local. |
| **CI/CD GitHub Actions** | `/.github/workflows/ci.yml` | Solo job Node + Python syntax | No compilaba APKs Android TV, ni macOS `.app.zip`, ni validaba iOS Xcode, ni empaquetaba `KAPAH-Web.zip`. |

---

## 2. Diagnóstico exacto del cierre inesperado (Crash) en Android TV (`tv-display/android-tv/`)

Tras auditar `AndroidManifest.xml`, `MainActivity.kt`, `BootReceiver.kt`, `KeyMapperAccessibilityService.kt` y `app/build.gradle.kts`, se identificaron **5 fallos críticos y estructurales** que provocan el cierre al abrir el APK o lo hacen inestable en Sony Bravia KD-32W800:

### Causa raíz 1 — Incompatibilidad fatal entre `AppCompatActivity` y el tema del Manifest (CRASH INMEDIATO EN `onCreate`)
- En `AndroidManifest.xml` línea 21:
  ```xml
  android:theme="@android:style/Theme.DeviceDefault.NoActionBar.Fullscreen"
  ```
- En `MainActivity.kt` línea 17:
  ```kotlin
  class MainActivity : AppCompatActivity()
  ```
- **Por qué explota:** `AppCompatActivity` exige obligatoriamente en tiempo de ejecución un tema descendiente de `Theme.AppCompat`. Durante `super.onCreate()` / `setContentView()`, `AppCompatDelegateImpl.createSubDecor()` comprueba el atributo `windowActionBar` y lanza inmediatamente:
  ```text
  java.lang.IllegalStateException: You need to use a Theme.AppCompat theme (or descendant) with this activity.
  ```
  Esto provoca un cierre instantáneo (`FATAL EXCEPTION: main`) nada más pulsar el icono de la app tras instalar el APK.

### Causa raíz 2 — Ausencia de manejo de excepciones y fallback ante fallo/actualización de `WebView`
- `MainActivity.kt` instancia `WebView(this)` sin bloque `try/catch` (`MissingWebViewPackageException` o fallo de inicialización durante actualización de Android System WebView en TV).
- Además, `onPermissionRequest` llamaba a `request.grant(...)` sin garantizar ejecución en el hilo principal (`runOnUiThread`) ni comprobar previamente los permisos Android en tiempo de ejecución (`RECORD_AUDIO` / `CAMERA`), provocando `SecurityException` o bloqueo en determinados WebViews de Android TV.
- Si el servidor del Mac no respondía en red local, la app dependía al 100 % de `WebView`, sin pantalla nativa de recuperación ni uso autónomo.

### Causa raíz 3 — Falta de recursos obligatorios de Android TV Launcher (`banner` / `icon`) y `AlertDialog` frágil al arrancar
- `AndroidManifest.xml` no definía `android:icon` ni `android:banner` para `LEANBACK_LAUNCHER`.
- En el primer arranque sin `server_url`, lanzaba un `AlertDialog` nativo de framework (`android.app.AlertDialog`) sobre una actividad AppCompat sin tema AppCompat, con `setCancelable(false)` y sin navegación por botones grandes adaptada al mando RMF-TX520E.

### Causa raíz 4 — `BootReceiver` en Android 9/10+ y restricciones de arranque en segundo plano
- En `BootReceiver.kt`, `context.startActivity(launchIntent)` se ejecutaba sin protección `try/catch` y sin verificar restricciones de Android 10+ para iniciar actividades desde segundo plano. Aunque en Android TV muchas Sony Bravia permiten `BOOT_COMPLETED`, en versiones recientes o tras salidas de *Standby/Eco* (`SCREEN_ON`) puede bloquearse o no emitirse `BOOT_COMPLETED`.

### Causa raíz 5 — Ausencia de Gradle Wrapper (`gradlew`) para compilación reproducible
- La carpeta `/tv-display/android-tv/` contenía `build.gradle.kts` pero no incluía `gradle/wrapper/gradle-wrapper.properties` ni script `gradlew`, impidiendo compilar en máquinas limpias o en GitHub Actions sin preinstalación manual.

---

## 3. Auditoría de hardware, permisos, IA y seguridad

1. **Claves y secretos**:
   - Actualmente `GEMINI_API_KEY`, `EMT_CLIENT_ID`, `EMT_PASS_KEY`, `SONY_BRAVIA_IP/PSK`, `HOME_ASSISTANT_TOKEN`, `APPLE_SHORTCUT_SECRET` y `ALEXA_WEBHOOK_SECRET` se gestionan únicamente en el servidor (`process.env`). Se mantendrá estrictamente esta regla: **ninguna clave secreta dentro de APK, IPA, `.app` ni bundle frontend**.
2. **IA Conversacional y nivel gratuito**:
   - El backend usa actualmente `@google/genai` con `gemini-4-hydrogen` (que soporta capa gratuita en Google AI Studio con límites de cuota).
   - Se ampliará el backend para soportar selección configurable de proveedor/modelo (Gemini nivel gratuito por defecto `gemini-4-hydrogen` / `gemini-3.5-flash-lite`, más compatibilidad opcional server-side con Groq Free Tier y OpenRouter Free Tier), modo de respuestas breves para TV y manejo explícito de errores sin inventar respuestas.
3. **Botón Prime Video del mando Sony RMF-TX520E**:
   - En Sony Bravia Android TV, los botones de streaming dedicados pueden ser interceptados por el servicio propietario del fabricante antes de llegar a aplicaciones de terceros o a `AccessibilityService`. Se implementará detección real diagnóstica + opciones legales/seguras si el firmware lo bloquea (accesos directos, botón TV/color, o desactivación reversible por ADB si el usuario decide no usar Prime Video).
4. **Capacidades reales del entorno actual de ejecución**:
   - Este entorno de desarrollo corre sobre **Debian Linux x86_64** con Node 22 y Python 3. No dispone localmente de Android SDK/JDK, ni de macOS/Xcode (`swiftc` Darwin / `codesign` / `xcodebuild`).
   - Por tanto:
     - **Web + Backend Node.js**: se compilarán, probarán y empaquetarán directamente en este entorno (`KAPAH-Web.zip` verificable).
     - **Android TV (`KAPAH-TV.apk` y `KAPAH-INFO-CRT.apk`)**, **macOS (`KAPAH-macOS-ARM64.app.zip`)** e **iOS (Xcode / `.ipa` condicional)**: se crearán los proyectos completos y se configurarán workflows independientes de GitHub Actions (`ubuntu-latest` con Android SDK y `macos-14` Apple Silicon con Xcode) con verificación estricta de artefactos no vacíos.
