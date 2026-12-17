# KAPAH Frontend (`/frontend/`)

El código fuente compilable del frontend reside en `/src/` para mantener compatibilidad directa con Vite (`vite.config.ts` y `index.html` en raíz).

- **Framework**: React 19 + TypeScript + Tailwind CSS v4 (`@tailwindcss/vite`).
- **Estética HUD**: Negro azulado (`#050912`), azul eléctrico (`#2563EB`), cian luminoso (`#22D3EE`), blanco frío (`#F1F5F9`) y tipografías `Outfit`, `DM Sans` y `JetBrains Mono` con `tabular-nums`.
- **Vistas clave** (`src/components/`): `DashboardView`, `BrainView`, `TransitView`, `LifeView`, `VisionScreenView`, `HomeRoutinesView`, `TvDisplayView`, `SystemStatusView` y `VoiceFirstBar`.
- **Estado en tiempo real**: `useKapahStore.ts` conectado por WebSocket (`/ws`) con reconexión automática.
