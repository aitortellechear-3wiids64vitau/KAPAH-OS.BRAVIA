import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';

let wss: WebSocketServer | null = null;

export function initWebSocketServer(server: HttpServer): WebSocketServer {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (socket) => {
    broadcastEvent('clients:count', { connectedClients: getConnectedClientCount() });

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { type?: string };
        if (msg.type === 'ping') {
          socket.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
        }
      } catch {
        // Ignore malformed non-JSON messages
      }
    });

    socket.on('close', () => {
      broadcastEvent('clients:count', { connectedClients: getConnectedClientCount() });
    });
  });

  return wss;
}

export function getConnectedClientCount(): number {
  if (!wss) return 0;
  let count = 0;
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      count += 1;
    }
  }
  return count;
}

export function broadcastEvent(type: string, payload: unknown): void {
  if (!wss) return;
  const serialized = JSON.stringify({ type, payload, ts: Date.now() });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(serialized);
    }
  }
}
