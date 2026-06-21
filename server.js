'use strict';
const express     = require('express');
const cors        = require('cors');
const rateLimit   = require('express-rate-limit');
const { connect, disconnect } = require('./services/db');
const cfg         = require('./config');

// Rutas
const frameworkRouter  = require('./routes/framework');
const creativesRouter  = require('./routes/creatives');
const executionRouter  = require('./routes/execution');
const optimizerRouter  = require('./routes/optimizer');
const oauthRouter      = require('./routes/oauth');

// Jobs periódicos
const { startRuleEvaluator } = require('./jobs/ruleEvaluator');
const { startReportSync }    = require('./jobs/reportSync');

const app = express();

// ─── Middleware global ──────────────────────────────────────────────────────
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 300, standardHeaders: true, legacyHeaders: false }));

// Health check
app.get('/combustible/health', (req, res) => res.json({ status: 'ok', ts: new Date().toISOString() }));

// ─── Rutas ─────────────────────────────────────────────────────────────────
app.use('/combustible/marcos',       frameworkRouter);
app.use('/combustible/creativos',    creativesRouter);
app.use('/combustible/ejecucion',    executionRouter);
app.use('/combustible/optimizador',  optimizerRouter);
app.use('/combustible/oauth',        oauthRouter);

// ─── Error handler ─────────────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('[combustible] Error no manejado:', err.message);
  res.status(500).json({ error: 'Error interno del servidor' });
});

// ─── Arranque ──────────────────────────────────────────────────────────────
async function start() {
  await connect();
  const port = cfg.port;
  app.listen(port, () => {
    console.log(`[combustible] Servidor escuchando en puerto ${port}`);
  });

  startRuleEvaluator();
  startReportSync();
}

start().catch(e => {
  console.error('[combustible] Error fatal al arrancar:', e.message);
  process.exit(1);
});

process.on('SIGTERM', async () => {
  console.log('[combustible] Apagando...');
  await disconnect();
  process.exit(0);
});
