# Publicación en GitHub — Repositorio Privado `KAPAH-OS`

Este directorio ya contiene el código fuente, los flujos de CI (`.github/workflows/ci.yml`), la documentación por módulo y un `.gitignore` configurado para excluir archivos `.env`, la base de datos SQLite local (`kapah.db*`), entornos virtuales de Python y artefactos de compilación Android.

> **Nota de transparencia**: El repositorio remoto en tu cuenta de GitHub **aún no se ha creado ni subido automáticamente** desde este entorno; sigue estos pasos en tu MacBook Pro M1 Pro para publicarlo de forma privada y segura.

## 1. Verifica que no haya archivos privados antes del primer commit
```bash
git status
# Asegúrate de que NO aparecen .env, kapah.db, kapah.db-wal ni python-backend/.venv
```

## 2. Crea el repositorio privado y súbelo (opción con GitHub CLI `gh`)
```bash
git init -b main
git add .
git commit -m "feat: initial KAPAH OS v1.1.0 (Voice First, Transit, TV Display, Alexa)"
gh repo create KAPAH-OS --private --source=. --remote=origin --push
```

## 3. Opción manual desde github.com
1. Entra en GitHub -> **New repository** -> Nombre: **`KAPAH-OS`** -> Visibilidad: **Private**.
2. En la carpeta raíz del proyecto ejecuta:
```bash
git init -b main
git add .
git commit -m "feat: initial KAPAH OS v1.1.0"
git remote add origin git@github.com:TU_USUARIO/KAPAH-OS.git
git push -u origin main
```

También puedes usar el botón **GitHub** de AI Studio para sincronizar este proyecto con tu cuenta.
