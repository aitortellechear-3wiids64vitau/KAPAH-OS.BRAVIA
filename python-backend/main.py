import json
import os
import shutil
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Header, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

load_dotenv()

DB_PATH = Path(__file__).parent / "kapah_local.db"
app = FastAPI(title="KAPAH OS Local Python Backend", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS goals (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                category TEXT NOT NULL DEFAULT 'Personal',
                progress INTEGER NOT NULL DEFAULT 0,
                target_date TEXT,
                status TEXT NOT NULL DEFAULT 'active',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                priority TEXT NOT NULL DEFAULT 'medium',
                status TEXT NOT NULL DEFAULT 'pending',
                due_date TEXT,
                external_id TEXT UNIQUE,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS calendar_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                start_time TEXT NOT NULL,
                end_time TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'manual',
                external_id TEXT UNIQUE,
                is_demo INTEGER NOT NULL DEFAULT 0
            );
            """
        )


init_db()


class ConnectionManager:
    def __init__(self) -> None:
        self.active_connections: list[WebSocket] = []

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, event_type: str, payload: Any) -> None:
        msg = json.dumps({"type": event_type, "payload": payload, "ts": datetime.utcnow().isoformat()})
        for conn in list(self.active_connections):
            try:
                await conn.send_text(msg)
            except Exception:
                self.disconnect(conn)


ws_manager = ConnectionManager()


class TaskCreate(BaseModel):
    title: str
    priority: str = "medium"
    due_date: Optional[str] = None


class BraviaCommand(BaseModel):
    action: str
    volume: Optional[int] = None
    input_uri: Optional[str] = None


class ChessEvalRequest(BaseModel):
    fen: str
    depth: int = 14


@app.get("/api/health")
def health() -> dict[str, Any]:
    stockfish_bin = shutil.which("stockfish") or (
        "/opt/homebrew/bin/stockfish" if Path("/opt/homebrew/bin/stockfish").exists() else None
    )
    return {
        "core": "FUNCIONANDO",
        "sqlite": "FUNCIONANDO",
        "stockfish": "FUNCIONANDO" if stockfish_bin else "PENDIENTE DE CONFIGURACIÓN",
        "stockfish_path": stockfish_bin,
        "home_assistant": (
            "FUNCIONANDO"
            if os.getenv("HOME_ASSISTANT_URL") and os.getenv("HOME_ASSISTANT_TOKEN")
            else "PENDIENTE DE CONFIGURACIÓN"
        ),
        "sony_bravia": (
            "FUNCIONANDO"
            if os.getenv("SONY_BRAVIA_IP") and os.getenv("SONY_BRAVIA_PSK")
            else "PENDIENTE DE CONFIGURACIÓN"
        ),
    }


@app.get("/api/tasks")
def list_tasks() -> list[dict[str, Any]]:
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM tasks ORDER BY id DESC").fetchall()
        return [dict(r) for r in rows]


@app.post("/api/tasks")
async def create_task(body: TaskCreate) -> dict[str, Any]:
    with get_conn() as conn:
        cur = conn.execute(
            "INSERT INTO tasks (title, priority, due_date) VALUES (?, ?, ?)",
            (body.title.strip(), body.priority, body.due_date),
        )
        conn.commit()
        task_id = cur.lastrowid
    await ws_manager.broadcast("state:changed", {"entity": "tasks"})
    return {"id": task_id}


@app.post("/api/devices/bravia/command")
async def bravia_command(body: BraviaCommand) -> dict[str, Any]:
    ip = os.getenv("SONY_BRAVIA_IP", "").strip()
    psk = os.getenv("SONY_BRAVIA_PSK", "").strip()
    if not ip or not psk:
        raise HTTPException(
            status_code=400,
            detail="Sony Bravia KD-32W800 pendiente de configuración (SONY_BRAVIA_IP / SONY_BRAVIA_PSK).",
        )

    endpoint = "/sony/system"
    payload: dict[str, Any] = {}
    if body.action in ("power_on", "power_off"):
        payload = {
            "method": "setPowerStatus",
            "id": 55,
            "params": [{"status": body.action == "power_on"}],
            "version": "1.0",
        }
    elif body.action == "set_volume" and body.volume is not None:
        endpoint = "/sony/audio"
        payload = {
            "method": "setAudioVolume",
            "id": 601,
            "params": [{"volume": str(max(0, min(100, body.volume))), "target": "speaker"}],
            "version": "1.0",
        }
    else:
        raise HTTPException(status_code=400, detail="Acción no soportada.")

    async with httpx.AsyncClient(timeout=4.5) as client:
        resp = await client.post(
            f"http://{ip}{endpoint}",
            headers={"Content-Type": "application/json", "X-Auth-PSK": psk},
            json=payload,
        )
        return {"ok": resp.is_success, "status_code": resp.status_code}


@app.get("/api/integrations/home-assistant/states")
async def ha_states() -> dict[str, Any]:
    url = os.getenv("HOME_ASSISTANT_URL", "").strip()
    token = os.getenv("HOME_ASSISTANT_TOKEN", "").strip()
    if not url or not token:
        return {"configured": False, "entities": []}
    async with httpx.AsyncClient(timeout=5.0) as client:
        resp = await client.get(
            f"{url.rstrip('/')}/api/states",
            headers={"Authorization": f"Bearer {token}"},
        )
        resp.raise_for_status()
        return {"configured": True, "entities": resp.json()[:30]}


@app.post("/api/chess/evaluate")
def evaluate_chess(body: ChessEvalRequest) -> dict[str, Any]:
    stockfish_bin = shutil.which("stockfish") or (
        "/opt/homebrew/bin/stockfish" if Path("/opt/homebrew/bin/stockfish").exists() else None
    )
    if not stockfish_bin:
        return {
            "status": "PENDIENTE DE CONFIGURACIÓN",
            "detail": "Instala Stockfish en tu MacBook Pro M1 Pro con: brew install stockfish",
        }
    try:
        from stockfish import Stockfish  # type: ignore

        engine = Stockfish(path=stockfish_bin, depth=max(6, min(20, body.depth)))
        if not engine.is_fen_valid(body.fen):
            raise HTTPException(status_code=400, detail="Posición FEN inválida.")
        engine.set_fen_position(body.fen)
        return {
            "status": "FUNCIONANDO",
            "best_move": engine.get_best_move(),
            "evaluation": engine.get_evaluation(),
            "top_moves": engine.get_top_moves(3),
        }
    except ImportError:
        return {
            "status": "PENDIENTE DE CONFIGURACIÓN",
            "detail": "Instala el paquete Python: pip install stockfish",
        }


@app.post("/api/webhooks/apple-shortcut")
async def apple_shortcut_webhook(
    payload: dict[str, Any],
    x_kapah_secret: Optional[str] = Header(default=None),
) -> dict[str, Any]:
    secret = os.getenv("APPLE_SHORTCUT_SECRET", "").strip()
    if secret and x_kapah_secret != secret:
        raise HTTPException(status_code=401, detail="Secreto inválido.")
    await ws_manager.broadcast("apple:shortcut", payload)
    return {"ok": True, "received": payload}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    await ws_manager.connect(websocket)
    try:
        while True:
            _ = await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
