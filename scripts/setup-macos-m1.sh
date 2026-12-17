#!/usr/bin/env bash
set -euo pipefail

echo "==> KAPAH OS — Preparación de entorno en MacBook Pro M1 Pro (macOS)"

if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew no encontrado. Instálalo primero desde https://brew.sh"
  exit 1
fi

echo "==> Instalando Node 22, Python 3.12 y Stockfish..."
brew install node@22 python@3.12 stockfish

if [ ! -f ".env" ]; then
  cp .env.example .env
  echo "==> Archivo .env creado desde .env.example. Completa tus claves antes de arrancar."
fi

echo "==> Instalando dependencias Node..."
npm install

echo "==> Preparando entorno virtual Python (python-backend/)..."
cd python-backend
python3 -m venv .venv
source .venv/bin/activate
pip install --upgrade pip
pip install -r requirements.txt
cd ..

echo "==> Instalación completada."
echo "    1) Arranca el núcleo KAPAH OS: npm run dev"
echo "    2) Opcional (Stockfish M1): cd python-backend && source .venv/bin/activate && uvicorn main:app --host 0.0.0.0 --port 8000"
