import express, { type NextFunction, type Request, type Response } from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeDatabase, db, initDatabase } from './db.js';
import { requireAuth } from './auth.js';
import { closeAllSseClients, registerSseClient, sseBroadcastMiddleware } from './events.js';
import { startEmailScheduler } from './scheduler.js';
import authRoutes from './routes/auth.js';
import roomsRoutes from './routes/rooms.js';
import tasksRoutes from './routes/tasks.js';
import shoppingRoutes from './routes/shopping.js';
import stocksRoutes from './routes/stocks.js';
import settingsRoutes from './routes/settings.js';
import recipesRoutes, { renderPublicRecipePage } from './routes/recipes.js';
import cookidooRoutes from './routes/cookidoo.js';
import homebookRoutes from './routes/homebook.js';
import furnishingRoutes from './routes/furnishing.js';
import energyRoutes from './routes/energy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initDatabase();

const app = express();
app.set('trust proxy', 1);

const isHttps =
  process.env.COOKIE_SECURE === 'true' || (process.env.APP_URL?.startsWith('https://') ?? false);

app.use(
  helmet({
    hsts: isHttps,
    crossOriginOpenerPolicy: isHttps ? { policy: 'same-origin' } : false,
    originAgentCluster: isHttps,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        scriptSrc: ["'self'", "'unsafe-inline'"],
        connectSrc: ["'self'"],
        upgradeInsecureRequests: isHttps ? [] : null,
      },
    },
  })
);
app.use('/api/energy/import', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(sseBroadcastMiddleware);

// Health endpoint for Docker / reverse proxy checks (verifies SQLite readability)
app.get('/api/health', (_req, res) => {
  try {
    db.prepare('SELECT 1').get();
    res.json({ ok: true, service: 'benmenage', timestamp: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({
      ok: false,
      service: 'benmenage',
      error: err instanceof Error ? err.message : 'DB unavailable',
    });
  }
});

// Real-time Server-Sent Events stream for instant couple sync
app.get('/api/events', requireAuth, registerSseClient);

app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomsRoutes);
app.use('/api/tasks', tasksRoutes);
app.use('/api/shopping', shoppingRoutes);
app.use('/api/stocks', stocksRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/recipes', recipesRoutes);
app.use('/api/cookidoo', cookidooRoutes);
app.use('/api/homebook', homebookRoutes);
app.use('/api/furnishing', furnishingRoutes);
app.use('/api/energy', energyRoutes);

// Public Schema.org JSON-LD recipe page for Cookidoo "Mes créations -> Importer une recette"
app.get('/r/:token', renderPublicRecipePage);

// Serve built frontend in production (or when client/dist exists)
const clientDistCandidates = [
  path.resolve(__dirname, '../../client/dist'),
  path.resolve(process.cwd(), 'client/dist'),
  path.resolve(process.cwd(), '../client/dist'),
];
const clientDist = clientDistCandidates.find((p) => fs.existsSync(path.join(p, 'index.html')));

if (clientDist) {
  // Long-term immutable cache for Vite hashed assets, no-cache for index.html & sw.js
  app.use(
    '/assets',
    express.static(path.join(clientDist, 'assets'), {
      maxAge: '1y',
      immutable: true,
    })
  );
  app.use(
    express.static(clientDist, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((_req, res) => {
  res.status(404).json({ error: 'Ressource introuvable' });
});

// Global JSON error handler (catches malformed JSON, oversized payloads, SQLite errors, etc.)
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const errObj = err && typeof err === 'object' ? (err as { type?: string; status?: number }) : null;
  if (errObj?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Corps JSON invalide.' });
    return;
  }
  if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
    res.status(413).json({ error: 'Fichier ou requête trop volumineuse.' });
    return;
  }
  console.error('[Server Error]', err);
  const message =
    process.env.NODE_ENV === 'production'
      ? 'Erreur interne du serveur'
      : err instanceof Error
        ? err.message
        : 'Erreur interne du serveur';
  res.status(500).json({ error: message });
});

const PORT = parseInt(process.env.PORT || '3000', 10);
const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`Ben'Ménage serveur prêt sur http://0.0.0.0:${PORT}`);
});
const schedulerTask = startEmailScheduler();

function gracefulShutdown(signal: string): void {
  console.log(`[Server] Signal ${signal} reçu, arrêt propre…`);
  schedulerTask.stop();
  closeAllSseClients();
  server.close(() => {
    closeDatabase();
    process.exit(0);
  });
  setTimeout(() => {
    closeDatabase();
    process.exit(0);
  }, 5000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
