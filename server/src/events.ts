import type { Request, Response, NextFunction } from 'express';

export type SyncTopic =
  | 'tasks'
  | 'shopping'
  | 'stocks'
  | 'recipes'
  | 'homebook'
  | 'furnishing'
  | 'energy'
  | 'settings'
  | 'all';

interface SseClient {
  id: number;
  userId: number;
  res: Response;
}

const clients = new Map<number, SseClient>();
let nextClientId = 1;

export function registerSseClient(req: Request, res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const id = nextClientId++;
  const userId = req.user?.id ?? 0;
  clients.set(id, { id, userId, res });

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, ts: Date.now() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(`: ping ${Date.now()}\n\n`);
    } catch {
      clearInterval(heartbeat);
      clients.delete(id);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(id);
  });
}

export function broadcastChange(topic: SyncTopic, actorId?: number): void {
  if (clients.size === 0) return;
  const payload = `event: change\ndata: ${JSON.stringify({
    topic,
    actorId: actorId ?? null,
    ts: Date.now(),
  })}\n\n`;
  for (const [id, client] of clients) {
    try {
      client.res.write(payload);
    } catch {
      clients.delete(id);
    }
  }
}

export function closeAllSseClients(): void {
  for (const [, client] of clients) {
    try {
      client.res.end();
    } catch {
      // ignore
    }
  }
  clients.clear();
}

/**
 * Express middleware that automatically broadcasts SSE invalidation events
 * after successful mutating API calls.
 */
export function sseBroadcastMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    next();
    return;
  }
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    const p = req.path;
    let topic: SyncTopic | null = null;
    if (p.startsWith('/api/tasks')) topic = 'tasks';
    else if (p.startsWith('/api/shopping')) topic = 'shopping';
    else if (p.startsWith('/api/stocks')) topic = 'stocks';
    else if (p.startsWith('/api/recipes') || p.startsWith('/api/cookidoo')) topic = 'recipes';
    else if (p.startsWith('/api/homebook')) topic = 'homebook';
    else if (p.startsWith('/api/furnishing')) topic = 'furnishing';
    else if (p.startsWith('/api/energy')) topic = 'energy';
    else if (p.startsWith('/api/settings') || p.startsWith('/api/auth/users')) topic = 'settings';
    if (topic) {
      broadcastChange(topic, req.user?.id);
    }
  });
  next();
}
