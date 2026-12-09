import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db.js';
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
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

// Health endpoint for Docker / reverse proxy checks
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'benmenage', timestamp: new Date().toISOString() });
});

app.use('/api/auth', authRoutes);
app.use('/api/rooms', roomsRoutes);
app.use('/api/tasks', tasksRoutes);
app.use('/api/shopping', shoppingRoutes);
app.use('/api/stocks', stocksRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/recipes', recipesRoutes);
app.use('/api/cookidoo', cookidooRoutes);
app.use('/api/homebook', homebookRoutes);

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
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

app.use((_req, res) => {
  res.status(404).json({ error: 'Ressource introuvable' });
});

const PORT = parseInt(process.env.PORT || '3000', 10);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Ben'Ménage serveur prêt sur http://0.0.0.0:${PORT}`);
  startEmailScheduler();
});
