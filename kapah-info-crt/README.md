# KAPAH INFO CRT — DIGI Android TV (`com.kapah.infocrt`)

Aplicación Android TV **totalmente independiente** con estética CRT monoespaciada (fósforo verde o ámbar, líneas de barrido discretas, grano tenue y parpadeo opcional con modo *Reducir efectos visuales*).

## Características
- Muestra los 10 bloques solicitados: hora actual, fecha/día, meteorología (Open-Meteo), tareas pendientes, objetivos del día, próximos eventos, recordatorios, estado de conexión, mensajes informativos y próximas actividades.
- Funciona **sin cuenta** y **100 % sin conexión** mediante base de datos SQLite local (`CrtLocalDb`), con editor D-pad para tareas, objetivos y mensajes.
- Sincronización opcional con el servidor KAPAH principal (`/api/crt/sync`).
- Compilación automática en GitHub Actions como `KAPAH-INFO-CRT.apk`.
