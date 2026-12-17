# KAPAH OS — Guía de Instalación Local en MacBook Pro M1 Pro

Esta guía permite ejecutar KAPAH OS en tu MacBook Pro M1 Pro (Apple Silicon), conectar tu iPhone 16 Plus como PWA, vincular la Sony Bravia KD-32W800, Home Assistant y habilitar Stockfish para análisis de ajedrez.

---

## 1. Requisitos previos en macOS (Apple Silicon)

Abre **Terminal** e instala Homebrew si no lo tienes, seguido de Node.js, Python y Stockfish:

```bash
brew install node python@3.12 stockfish
```

Verifica que Stockfish está instalado en `/opt/homebrew/bin/stockfish`:

```bash
which stockfish
```

---

## 2. Ejecutar KAPAH OS Full-Stack (Web + SQLite + WebSockets + Gemini + PWA)

En la carpeta raíz del proyecto:

```bash
cp .env.example .env
# Edita .env y añade tu GEMINI_API_KEY y credenciales opcionales (Bravia / Home Assistant)
npm install
npm run dev
```

La interfaz quedará accesible en:
- **MacBook Pro**: `http://localhost:3000`
- **Sony Bravia (navegador) / iPhone 16 Plus (misma red Wi-Fi)**: `http://<IP_LOCAL_DE_TU_MAC>:3000`

*(Para saber la IP local de tu Mac: `ipconfig getifaddr en0`)*

---

## 3. Ejecutar el Backend Python FastAPI (Companion Local + Stockfish)

En otra pestaña de Terminal, dentro de `python-backend/`:

```bash
cd python-backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn main:app --host 0.0.0.0 --port 8000 --reload
```

Endpoints locales de FastAPI:
- Documentación interactiva: `http://localhost:8000/docs`
- Estado de módulos y Stockfish: `http://localhost:8000/api/health`
- Evaluación de ajedrez: `POST http://localhost:8000/api/chess/evaluate`

---

## 4. Configurar Sony Bravia KD-32W800

1. En tu televisor Sony Bravia, ve a **Ajustes > Red > Configuración de red doméstica > Control IP**.
2. Activa **Autenticación: Clave precompartida normal (PSK)**.
3. Define una clave (por ejemplo `kapah1234`) y anota la IP fija del televisor en tu router.
4. Añade `SONY_BRAVIA_IP` y `SONY_BRAVIA_PSK` en `.env`.

> Nota: La API de Sony Bravia no envía imágenes de la pantalla del televisor. Para analizar contenido HDMI (Xbox Series S o TV), conecta una capturadora HDMI USB al MacBook Pro y selecciónala en **KAPAH Screen**.

---

## 5. Instalar KAPAH Mobile (PWA) en iPhone 16 Plus

1. En Safari del iPhone 16 Plus abre la URL de KAPAH OS (para PWA y permisos de cámara/micro en red local usa HTTPS con Caddy/mkcert o tu URL publicada).
2. Pulsa el botón **Compartir** (cuadrado con flecha hacia arriba).
3. Selecciona **Añadir a pantalla de inicio**.
4. Configura un Atajo de iOS que haga una petición `POST` a `/api/webhooks/apple-shortcut` con cabecera `x-kapah-secret` cuando se active el Modo de Concentración **Descanso**.
