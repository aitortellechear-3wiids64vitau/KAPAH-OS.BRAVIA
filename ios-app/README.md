# KAPAH OS para iOS (iPhone 16 Plus)

Proyecto SwiftUI completo y nativo para **iOS 17.0+** (`com.kapah.ios`).

## Estructura del proyecto
- `KAPAH-iOS.xcodeproj`: Proyecto Xcode listo para abrir, compilar en simulador o exportar `.ipa` en macOS.
- `Sources/KapahIOSApp.swift`: Interfaz SwiftUI con 4 pestañas (`Hoy`, `KAPAH Brain`, `Hardware`, `Ajustes`).
- `Sources/IOSBackendClient.swift`: Cliente HTTP tipado hacia el servidor KAPAH Core (`macbook-pro.local:3000` o IP local). Sin claves API en el binario.
- `Sources/IOSMediaManager.swift`: Permisos explícitos de cámara, micrófono y reconocimiento de voz en español (`AVFoundation` + `Speech`).
- `Sources/Info.plist`: Textos de privacidad en español y soporte de red local (`NSAllowsLocalNetworking`).

## Sobre la generación de `.ipa` firmada
Apple **no permite** generar ni instalar un archivo `.ipa` válido en un iPhone físico sin firma criptográfica de Apple (`Apple Development` o `iOS Distribution` + `Provisioning Profile` asociado al Bundle ID `com.kapah.ios`).

- **Sin certificados en CI**: El workflow `build-ios.yml` compila y valida el proyecto en simulador iOS (`generic/platform=iOS Simulator`), pero **no genera ni sube un `.ipa` falso sin firmar**.
- **Para generar `KAPAH-iOS.ipa` firmada automáticamente en GitHub Actions**, añade estos 4 secretos en *Settings → Secrets and variables → Actions*:
  1. `IOS_CERTIFICATE_BASE64`: Certificado `.p12` de Apple Developer codificado en base64.
  2. `IOS_CERTIFICATE_PASSWORD`: Contraseña del `.p12`.
  3. `IOS_PROVISION_PROFILE_BASE64`: Perfil `.mobileprovision` para `com.kapah.ios` en base64.
  4. `APPLE_TEAM_ID`: Tu Team ID de 10 caracteres.
- **Alternativa local directa en tu MacBook Pro M1 Pro**: Abre `ios-app/KAPAH-iOS.xcodeproj` en Xcode, selecciona tu cuenta Apple gratuita o de desarrollador en *Signing & Capabilities*, conecta tu iPhone 16 Plus por USB-C y pulsa **Run** (`⌘R`).
