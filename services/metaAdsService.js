'use strict';
// Llamadas a Meta Marketing API (Graph API)
const axios = require('axios');
const cfg   = require('../config');
const { prisma } = require('./db');

const BASE = `https://graph.facebook.com/${cfg.meta.apiVersion}`;

async function getToken(hotelId) {
  const token = await prisma.platformToken.findUnique({
    where: { hotelId_plataforma: { hotelId, plataforma: 'meta' } },
  });
  if (!token || !token.activo) throw new Error(`No hay token Meta activo para hotel ${hotelId}`);
  return token;
}

function api(path, method, params, token) {
  return axios({
    method: method || 'GET',
    url:    `${BASE}${path}`,
    params: method === 'GET' ? { ...params, access_token: token } : undefined,
    data:   method !== 'GET' ? { ...params, access_token: token } : undefined,
    timeout: 20000,
  }).then(r => r.data);
}

// Obtener campañas de la cuenta
async function listCampaigns(hotelId) {
  const t = await getToken(hotelId);
  return api(`/${t.accountId}/campaigns`, 'GET', {
    fields: 'id,name,status,objective,daily_budget,lifetime_budget,start_time,stop_time',
  }, t.accessToken);
}

// Obtener métricas de una campaña (últimos 7 días)
async function getCampaignInsights(hotelId, campaignId) {
  const t = await getToken(hotelId);
  return api(`/${campaignId}/insights`, 'GET', {
    fields: 'spend,impressions,clicks,actions,cost_per_action_type,purchase_roas',
    date_preset: 'last_7d',
  }, t.accessToken);
}

// Subir un creativo aprobado (Categoría 1)
// Devuelve el ad_id creado en Meta.
async function subirCreativo(hotelId, campaign, variant) {
  const t = await getToken(hotelId);
  const contenido = variant.contenido;

  // Crear el ad creative
  const creative = await api(`/${t.accountId}/adcreatives`, 'POST', {
    name:        `Qualia-${variant.id}`,
    object_story_spec: {
      page_id:    t.accountId,
      link_data: {
        message:    contenido.texto,
        name:       contenido.titulo,
        description: contenido.imagen_sugerida || '',
        link:       'https://book.directamente.com', // TODO: link de reserva directa del hotel
      },
    },
  }, t.accessToken);

  // Crear el ad vinculado al ad set (placeholder — en producción usa el adSetId del campaign)
  const ad = await api(`/${t.accountId}/ads`, 'POST', {
    name:          `Ad-${variant.id}`,
    adset_id:      campaign.plataformaCampaignId,
    creative:      { creative_id: creative.id },
    status:        'PAUSED',   // siempre empieza pausado hasta confirmación
  }, t.accessToken);

  return ad.id;
}

// Pausar/reanudar un anuncio (Categoría 1 para pausa automática)
async function setAdStatus(hotelId, adId, status) {
  const t = await getToken(hotelId);
  return api(`/${adId}`, 'POST', { status }, t.accessToken);
}

// Ajustar daily_budget de un ad set (Categoría 2 — dentro de límites del marco)
async function ajustarPresupuesto(hotelId, adSetId, nuevoBudget) {
  const t = await getToken(hotelId);
  return api(`/${adSetId}`, 'POST', { daily_budget: Math.round(nuevoBudget * 100) }, t.accessToken);
}

// OAuth: URL de autorización
function getOAuthUrl(state) {
  const params = new URLSearchParams({
    client_id:     cfg.meta.appId,
    redirect_uri:  cfg.meta.redirectUri,
    scope:         'ads_management,ads_read,business_management',
    response_type: 'code',
    state,
  });
  return `https://www.facebook.com/dialog/oauth?${params}`;
}

// OAuth: intercambiar code por access token de larga duración
async function exchangeCodeForToken(code) {
  const short = await axios.get(`${BASE}/oauth/access_token`, {
    params: {
      client_id:     cfg.meta.appId,
      client_secret: cfg.meta.appSecret,
      redirect_uri:  cfg.meta.redirectUri,
      code,
    },
  });
  // Extender a long-lived token (60 días)
  const long = await axios.get(`${BASE}/oauth/access_token`, {
    params: {
      grant_type:        'fb_exchange_token',
      client_id:         cfg.meta.appId,
      client_secret:     cfg.meta.appSecret,
      fb_exchange_token: short.data.access_token,
    },
  });
  return long.data;
}

module.exports = { listCampaigns, getCampaignInsights, subirCreativo, setAdStatus, ajustarPresupuesto, getOAuthUrl, exchangeCodeForToken };
