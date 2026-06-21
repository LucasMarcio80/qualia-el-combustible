'use strict';
// Flujo OAuth2 para Meta y Google
const express  = require('express');
const crypto   = require('crypto');
const { prisma }   = require('../services/db');
const { adminAuth } = require('../middleware/auth');
const meta   = require('../services/metaAdsService');
const google = require('../services/googleAdsService');

const router = express.Router();

// Mapa en memoria para verificar state (stateless multi-instance: usar Redis en producción)
const pendingStates = new Map();

// ── Iniciar OAuth Meta
router.get('/meta/start', adminAuth(), (req, res) => {
  const { hotelId } = req.query;
  if (!hotelId) return res.status(400).send('hotelId requerido');
  const state = `${hotelId}:${crypto.randomBytes(16).toString('hex')}`;
  pendingStates.set(state, { hotelId, plataforma: 'meta', ts: Date.now() });
  res.redirect(meta.getOAuthUrl(state));
});

// ── Callback OAuth Meta
router.get('/meta/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.status(400).send(`Error Meta OAuth: ${error}`);
  const pending = pendingStates.get(state);
  if (!pending) return res.status(400).send('State inválido o expirado');
  pendingStates.delete(state);

  try {
    const tokens = await meta.exchangeCodeForToken(code);
    await prisma.platformToken.upsert({
      where:  { hotelId_plataforma: { hotelId: pending.hotelId, plataforma: 'meta' } },
      update: { accessToken: tokens.access_token, expiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null, activo: true },
      create: {
        hotelId:     pending.hotelId,
        plataforma:  'meta',
        accessToken: tokens.access_token,
        expiresAt:   tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
        activo:      true,
        accountId:   req.query.account_id || '',
      },
    });
    res.send('<h2>✓ Meta Ads conectado. Podés cerrar esta ventana.</h2>');
  } catch (e) {
    res.status(500).send(`Error guardando token: ${e.message}`);
  }
});

// ── Iniciar OAuth Google
router.get('/google/start', adminAuth(), (req, res) => {
  const { hotelId } = req.query;
  if (!hotelId) return res.status(400).send('hotelId requerido');
  const state = `${hotelId}:${crypto.randomBytes(16).toString('hex')}`;
  pendingStates.set(state, { hotelId, plataforma: 'google', ts: Date.now() });
  res.redirect(google.getOAuthUrl(state));
});

// ── Callback OAuth Google
router.get('/google/callback', async (req, res) => {
  const { code, state, error } = req.query;
  if (error) return res.status(400).send(`Error Google OAuth: ${error}`);
  const pending = pendingStates.get(state);
  if (!pending) return res.status(400).send('State inválido o expirado');
  pendingStates.delete(state);

  try {
    const tokens = await google.exchangeCodeForToken(code);
    await prisma.platformToken.upsert({
      where:  { hotelId_plataforma: { hotelId: pending.hotelId, plataforma: 'google' } },
      update: {
        accessToken:  tokens.access_token,
        refreshToken: tokens.refresh_token || undefined,
        expiresAt:    tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
        activo:       true,
      },
      create: {
        hotelId:      pending.hotelId,
        plataforma:   'google',
        accessToken:  tokens.access_token,
        refreshToken: tokens.refresh_token || null,
        expiresAt:    tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
        activo:       true,
        accountId:    req.query.customer_id || '',
      },
    });
    res.send('<h2>✓ Google Ads conectado. Podés cerrar esta ventana.</h2>');
  } catch (e) {
    res.status(500).send(`Error guardando token: ${e.message}`);
  }
});

// ── Estado de conexión de plataformas para un hotel
router.get('/estado/:hotelId', adminAuth(), async (req, res) => {
  try {
    const tokens = await prisma.platformToken.findMany({
      where:  { hotelId: req.params.hotelId },
      select: { plataforma: true, activo: true, expiresAt: true, accountId: true, actualizadoEn: true },
    });
    res.json({ tokens });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
