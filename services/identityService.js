'use strict';
// Paso 2 del spec: servicio de identidad.
// Lee el Cuaderno de Identidad compartido (misma fuente que El Hilo y La Voz Viva)
// y lo persiste/actualiza en la tabla IdentityProfile.
const axios = require('axios');
const cfg   = require('../config');
const { prisma } = require('./db');

// Carga el perfil de identidad de un hotel desde GAS y lo sincroniza en DB.
// Si ya existe y es reciente (< 24h), devuelve el cached.
async function getOrSyncIdentity(hotelId) {
  const existing = await prisma.identityProfile.findUnique({ where: { hotelId } });
  const stale = !existing || (Date.now() - existing.ultimaSync?.getTime() > 24 * 60 * 60 * 1000);

  if (!stale) return existing;

  const raw = await fetchFromGAS(hotelId);
  if (!raw) {
    if (existing) return existing;
    throw new Error(`No se encontró perfil de identidad para hotel ${hotelId}`);
  }

  const data = {
    hotelId,
    hotelName:          raw.hotel_nombre || hotelId,
    nucleo:             raw.doc_historia  || raw.nucleo              || '',
    diferencialReal:    raw.diferencial_real                         || '',
    promesaMarca:       raw.promesa_marca                            || '',
    huespedIdeal:       raw.doc_huesped   || raw.huesped_ideal       || '',
    hechosVerificados:  parseList(raw.hechos_verificados),
    palabrasProhibidas: parseList(raw.palabras_prohibidas),
    palabrasQueUsa:     parseList(raw.palabras_que_si),
    fuenteGasHotelCode: hotelId,
    ultimaSync:         new Date(),
  };

  return prisma.identityProfile.upsert({
    where:  { hotelId },
    update: data,
    create: data,
  });
}

async function fetchFromGAS(hotelId) {
  if (!cfg.sheets.gasUrl) return null;
  try {
    const res = await axios.get(cfg.sheets.gasUrl, {
      params: { action: 'list_alma', hotelCode: hotelId },
      timeout: 15000,
    });
    return res.data;
  } catch (e) {
    console.warn('[identityService] Error leyendo GAS:', e.message);
    return null;
  }
}

function parseList(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val.filter(Boolean);
  return String(val).split(/[\n,;]/).map(s => s.trim()).filter(Boolean);
}

module.exports = { getOrSyncIdentity };
