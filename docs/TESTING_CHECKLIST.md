# Checklist de Pruebas y Verificación — KAPAH OS

## 1. Pruebas Automatizadas (CI + Local)
- [x] `npm run lint` — TypeScript estricto sin errores (`tsc --noEmit`).
- [x] `npm run build` — Compilación Vite de producción sin errores en `dist/`.
- [x] `python3 -m py_compile python-backend/main.py` — Sintaxis FastAPI + Stockfish válida.
- [x] `node tests/verify-kapah.mjs` — Suite HTTP sobre `/api/snapshot`, `/api/ai/status` (comprobando ausencia de claves), `/api/weather`, `/api/crt/sync`, `/api/system/flags`, validación HTTP 400/500 en `/api/brain/chat`.
- [x] Verificación Playwright headless en navegador Chromium sobre `?mode=tv` y navegación con flechas del teclado (D-Pad).
- [x] Generación y verificación `unzip -t KAPAH-Web.zip`.
- [ ] En GitHub Actions (`ubuntu-latest`): `gradle -p tv-display/android-tv testDebugUnitTest lintDebug assembleDebug` -> `KAPAH-TV.apk`.
- [ ] En GitHub Actions (`ubuntu-latest`): `gradle -p kapah-info-crt testDebugUnitTest lintDebug assembleDebug` -> `KAPAH-INFO-CRT.apk`.
- [ ] En GitHub Actions (`macos-14`): `swift test --package-path macos-app` + `./scripts/build-macos-app.sh` -> `KAPAH-macOS-ARM64.app.zip`.
- [ ] En GitHub Actions (`macos-14`): `xcodebuild -project ios-app/KAPAH-iOS.xcodeproj -scheme KAPAH-iOS -destination 'generic/platform=iOS Simulator' build` (y exportación `.ipa` cuando existan certificados Apple).

## 2. Pruebas Manuales en Hardware Real
### Sony Bravia KD-32W800 (`KAPAH-TV.apk`)
1. Instalar con `adb install -r KAPAH-TV.apk` y verificar que arranca sin cerrarse (`adb logcat -s AndroidRuntime KAPAH_TV KAPAH_RMF`).
2. Comprobar legibilidad de reloj, clima, agenda y chat desde 2-3 metros en modo 720p (`1366×768`).
3. Probar navegación completa usando solo flechas, `OK` y `Atrás` del mando **RMF-TX520E**.
4. Pulsar pestaña **Hardware**: comprobar que detecta correctamente `0` cámaras si no hay webcam USB conectada y solicita permisos reales al activar prueba.
5. Abrir pestaña **Ajustes → Diagnóstico RMF-TX520E** y pulsar botón **Prime Video** para confirmar lectura de `keyCode` (`KEYCODE_MEDIA_*` o `Vendor`) si el sistema permite AccessibilityService.
6. Reiniciar la TV y confirmar que `BootReceiver` no genera excepciones en segundo plano.

### Android TV DIGI (`KAPAH-INFO-CRT.apk`)
1. Instalar `adb install -r KAPAH-INFO-CRT.apk`.
2. Desconectar Wi-Fi/red: comprobar que los 10 bloques CRT arrancan y muestran tareas, objetivos, eventos y recordatorios almacenados localmente en SQLite sin requerir cuenta.
3. Editar una tarea y alternar **Verde Fósforo / Ámbar CRT** y **Reducir efectos visuales** con la cruceta del mando.
4. Reconectar a la LAN del MacBook y pulsar **Sincronizar KAPAH** para validar carga de clima Open-Meteo y tareas del servidor.

### MacBook Pro M1 Pro (`KAPAH-macOS-ARM64.app.zip`) y iPhone 16 Plus (`ios-app/`)
1. Abrir `KAPAH.app` en Apple Silicon, verificar concesión de permisos de micrófono y cámara de macOS, probar dictado en español y respuesta TTS.
2. En `ios-app/KAPAH-iOS.xcodeproj`, compilar con tu cuenta Apple en Xcode sobre iPhone 16 Plus físico (o configurar los 4 secretos Apple en GitHub Actions para exportar `KAPAH-iOS.ipa`).
