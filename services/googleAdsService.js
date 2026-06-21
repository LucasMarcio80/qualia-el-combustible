'use strict';
// Llamadas a Google Ads API (REST v18)
const axios = require('axios');
const cfg   = require('../config');
const { prisma } = require('./db');

const ADS_VERSION = 'v18';
const BASE = `https://googleads.googleapis.com/${ADS_VERSION}`;

async function getToken(hotelId) {
  const token = await prisma.platformToken.findUnique({
    where: { hotelId_plataforma: { hotelId, plataforma: 'google' } },
  });
  if (!token || !token.activo) throw new Error(`No hay token Google activo para hotel ${hotelId}`);
  return token;
}

function headers(token) {
  return {
    'Authorization':       `Bearer ${token.accessToken}`,
    'developer-token':     cfg.google.developerToken,
    'login-customer-id':   cfg.google.managerAccountId || undefined,
    'Content-Type':        'application/json',
  };
}

// Obtener campañas de la cuenta
async function listCampaigns(hotelId) {
  const t = await getToken(hotelId);
  const query = `SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type,
    campaign_budget.amount_micros
    FROM campaign WHERE campaign.status != 'REMOVED' LIMIT 50`;
  const res = await axios.post(
    `${BASE}/customers/${t.accountId}/googleAds:search`,
    { query },
    { headers: headers(t), timeout: 20000 }
  );
  return res.data.results || [];
}

// Obtener métricas de rendimiento (últimos 7 días)
async function getCampaignInsights(hotelId, campaignId) {
  const t = await getToken(hotelId);
  const query = `SELECT campaign.id, metrics.cost_micros, metrics.clicks, metrics.impressions,
    metrics.conversions, metrics.conversion_value
    FROM campaign
    WHERE campaign.id = ${campaignId}
    AND segments.date DURING LAST_7_DAYS`;
  const res = await axios.post(
    `${BASE}/customers/${t.accountId}/googleAds:search`,
    { query },
    { headers: headers(t), timeout: 20000 }
  );
  return (res.data.results || [])[0] || {};
}

// Crear un ad group ad (anuncio de texto expandido)
// variant.contenido debe incluir titulos[] y descripciones[]
async function subirCreativo(hotelId, campaign, variant) {
  const t = await getToken(hotelId);
  const c = variant.contenido;
  const [t1, t2, t3] = c.titulos || [];
  const [d1, d2]     = c.descripciones || [];

  const mutation = {
    operations: [{
      create: {
        adGroup: `customers/${t.accountId}/adGroups/${campaign.plataformaCampaignId}`,
        status: 'PAUSED',
        ad: {
          responsiveSearchAd: {
            headlines: [t1, t2, t3].filter(Boolean).map(text => ({ text })),
            descriptions: [d1, d2].filter(Boolean).map(text => ({ text })),
          },
        },
      },
    }],
  };

  const res = await axios.post(
    `${BASE}/customers/${t.accountId}/adGroupAds:mutate`,
    mutation,
    { headers: headers(t), timeout: 20000 }
  );
  return res.data.results?.[0]?.resourceName;
}

// Cambiar estado de un anuncio (ENABLED / PAUSED)
async function setAdStatus(hotelId, adResourceName, status) {
  const t = await getToken(hotelId);
  const mutation = {
    operations: [{
      update:     { resourceName: adResourceName, status },
      updateMask: 'status',
    }],
  };
  return axios.post(
    `${BASE}/customers/${t.accountId}/adGroupAds:mutate`,
    mutation,
    { headers: headers(t), timeout: 20000 }
  );
}

// Ajustar presupuesto diario de una campaña
async function ajustarPresupuesto(hotelId, budgetResourceName, nuevoMontoARS) {
  const t = await getToken(hotelId);
  const micros = Math.round(nuevoMontoARS * 1_000_000);
  const mutation = {
    operations: [{
      update:     { resourceName: budgetResourceName, amountMicros: micros },
      updateMask: 'amount_micros',
    }],
  };
  return axios.post(
    `${BASE}/customers/${t.accountId}/campaignBudgets:mutate`,
    mutation,
    { headers: headers(t), timeout: 20000 }
  );
}

// OAuth: URL de autorización
function getOAuthUrl(state) {
  const params = new URLSearchParams({
    client_id:     cfg.google.clientId,
    redirect_uri:  cfg.google.redirectUri,
    scope:         'https://www.googleapis.com/auth/adwords https://www.googleapis.com/auth/spreadsheets',
    response_type: 'code',
    access_type:   'offline',
    prompt:        'consent',
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
}

// OAuth: intercambiar code por access + refresh token
async function exchangeCodeForToken(code) {
  const res = await axios.post('https://oauth2.googleapis.com/token', {
    client_id:     cfg.google.clientId,
    client_secret: cfg.google.clientSecret,
    redirect_uri:  cfg.google.redirectUri,
    grant_type:    'authorization_code',
    code,
  });
  return res.data; // { access_token, refresh_token, expires_in, scope }
}

// Refrescar access token usando el refresh token almacenado
async function refreshToken(hotelId) {
  const t = await getToken(hotelId);
  if (!t.refreshToken) throw new Error('No hay refresh token guardado para Google');
  const res = await axios.post('https://oauth2.googleapis.com/token', {
    client_id:     cfg.google.clientId,
    client_secret: cfg.google.clientSecret,
    grant_type:    'refresh_token',
    refresh_token: t.refreshToken,
  });
  await prisma.platformToken.update({
    where: { hotelId_plataforma: { hotelId, plataforma: 'google' } },
    data: {
      accessToken: res.data.access_token,
      expiresAt:   new Date(Date.now() + res.data.expires_in * 1000),
    },
  });
  return res.data.access_token;
}

module.exports = { listCampaigns, getCampaignInsights, subirCreativo, setAdStatus, ajustarPresupuesto, getOAuthUrl, exchangeCodeForToken, refreshToken };
