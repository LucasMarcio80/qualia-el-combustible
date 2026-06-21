'use strict';
// Módulo 3 — Generador de Creativos (spec Sección 5)
// Dos lógicas de prompt separadas: Meta y Google.
const axios          = require('axios');
const cfg            = require('../config');
const { verificarCopy } = require('./veracityFilter');

async function callClaude(system, user, maxTokens = 2000) {
  const res = await axios.post(
    'https://api.anthropic.com/v1/messages',
    {
      model:      cfg.ai.model,
      max_tokens: maxTokens,
      system,
      messages:   [{ role: 'user', content: user }],
    },
    {
      headers: {
        'x-api-key':              cfg.ai.anthropicKey,
        'anthropic-version':      '2023-06-01',
        'anthropic-beta':         'output-128k-2025-02-19',
        'Content-Type':           'application/json',
      },
      timeout: 60000,
    }
  );
  const text = res.data.content[0].text.trim()
    .replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  return JSON.parse(text);
}

// ─── Prompt Meta (spec Sección 5.3)
const SYSTEM_META = `Sos un copywriter publicitario especializado en hotelería independiente. Trabajás exclusivamente con la identidad ya construida del hotel — nunca genéricas.
El objetivo en Meta es evocar antes de vender. Construís promesa emocional coherente con quién es este hotel específico.
PROHIBIDO usar superlativos vacíos o promesas no verificadas.
Respondé ÚNICAMENTE con JSON válido, sin texto antes ni después.`;

function buildUserMeta(identity, tipoAudiencia, objetivo, framework) {
  return `CONTEXTO:
- Núcleo: ${identity.nucleo}
- Diferencial real: ${identity.diferencialReal}
- Huésped ideal: ${identity.huespedIdeal}
- Etapa de audiencia: ${tipoAudiencia}
- Hechos verificados: ${identity.hechosVerificados.join(' | ')}
- Objetivo de campaña: ${objetivo}
${framework.beneficioReservaDirecta ? `- Beneficio por reserva directa: ${framework.beneficioReservaDirecta}` : ''}

TAREA: Generá 3 variantes de copy para Meta Ads (Feed/Stories), adaptadas a la etapa ${tipoAudiencia}.
Cada variante con título (40 caracteres máx), texto principal (125 caracteres recomendado) y descripción de imagen/video sugerido.

FORMATO JSON:
{
  "variantes": [
    {
      "titulo": "",
      "texto": "",
      "imagen_sugerida": "",
      "angulo": ""
    }
  ]
}`;
}

// ─── Prompt Google (spec Sección 5.4)
const SYSTEM_GOOGLE = `Sos un especialista en Google Ads para hotelería independiente. A diferencia de Meta, acá la persona ya está buscando activamente.
El copy no evoca — responde la intención de búsqueda con claridad y diferenciación real frente a OTAs.
Cada palabra cuenta porque el espacio es limitado y la competencia directa es Booking y Expedia.
Respondé ÚNICAMENTE con JSON válido, sin texto antes ni después.`;

function buildUserGoogle(identity, objetivo, framework, keywordObjetivo) {
  return `CONTEXTO:
- Diferencial real: ${identity.diferencialReal}
- Objetivo: ${objetivo}
${framework.beneficioReservaDirecta ? `- Beneficio de reserva directa: ${framework.beneficioReservaDirecta}` : ''}
- Hechos verificados: ${identity.hechosVerificados.join(' | ')}
- Palabra clave objetivo: ${keywordObjetivo || 'hotel ' + identity.hotelName}

TAREA: Generá 3 variantes de anuncio de texto para Google Search (títulos de 30 caracteres x3, descripciones de 90 caracteres x2).
${objetivo === 'reduccion_ota' ? 'Incluí también una variante de feed para Google Hotel Ads con el beneficio de reserva directa explícito.' : ''}

FORMATO JSON:
{
  "variantes": [
    {
      "titulos": ["", "", ""],
      "descripciones": ["", ""],
      "angulo": ""
    }
  ]${objetivo === 'reduccion_ota' ? `,
  "hotel_ads": {
    "titulo": "",
    "descripcion": "",
    "beneficio_destacado": ""
  }` : ''}
}`;
}

// Genera variantes para una plataforma y las pasa por el filtro de veracidad.
// Devuelve array de objetos con el contenido y su resultado de veracidad.
async function generarVariantes({ plataforma, identity, framework, tipoAudiencia, keywordObjetivo }) {
  const objetivo = framework.objetivo;

  let rawResult;
  if (plataforma === 'meta') {
    rawResult = await callClaude(SYSTEM_META, buildUserMeta(identity, tipoAudiencia, objetivo, framework));
  } else {
    rawResult = await callClaude(SYSTEM_GOOGLE, buildUserGoogle(identity, objetivo, framework, keywordObjetivo));
  }

  const variantes = rawResult.variantes || [];

  // Cada variante pasa por el filtro de veracidad
  const resultados = await Promise.all(variantes.map(async (variante) => {
    const copyTexto = plataforma === 'meta'
      ? `${variante.titulo}\n${variante.texto}`
      : `${variante.titulos?.join(' | ')}\n${variante.descripciones?.join(' ')}`;

    const regenerateFn = async (riesgos, copyAnterior, intento) => {
      const restricciones = riesgos.map(r => `- "${r.frase}": ${r.explicacion}. Reemplazar con: ${r.sugerencia_reemplazo}`).join('\n');
      const system = plataforma === 'meta' ? SYSTEM_META : SYSTEM_GOOGLE;
      const userBase = plataforma === 'meta'
        ? buildUserMeta(identity, tipoAudiencia, objetivo, framework)
        : buildUserGoogle(identity, objetivo, framework, keywordObjetivo);
      const userConRestricciones = `${userBase}\n\nRESTRICCIONES DE VERACIDAD (intento ${intento}):\n${restricciones}\n\nGenerá UNA SOLA variante corregida.`;
      const res = await callClaude(system, userConRestricciones);
      const v = (res.variantes || [res])[0];
      return plataforma === 'meta'
        ? `${v.titulo}\n${v.texto}`
        : `${v.titulos?.join(' | ')}\n${v.descripciones?.join(' ')}`;
    };

    const veracidad = await verificarCopy(copyTexto, identity, regenerateFn);
    return { contenido: variante, veracidad };
  }));

  // Si hay hotel_ads (reduccion_ota en Google), agregarlo
  if (rawResult.hotel_ads) {
    const vaHotelAds = rawResult.hotel_ads;
    const copyHA = `${vaHotelAds.titulo}\n${vaHotelAds.descripcion}`;
    const veracidad = await verificarCopy(copyHA, identity);
    resultados.push({ contenido: { ...vaHotelAds, tipo: 'hotel_ads' }, veracidad });
  }

  return resultados;
}

module.exports = { generarVariantes };
