'use strict';
// Módulo 1 — Filtro de Veracidad de Identidad (spec Sección 3)
// Todo copy publicitario pasa por aquí ANTES de llegar a aprobación humana.
const axios = require('axios');
const cfg   = require('../config');

const MAX_INTENTOS = 3;

const SYSTEM_PROMPT = `Sos un verificador de veracidad publicitaria. Tu único trabajo es detectar si un texto de anuncio promete algo que no está respaldado por los hechos verificados del hotel.
No generás contenido nuevo. No sugerís mejoras de estilo. Solo marcás riesgos de veracidad.
Respondé ÚNICAMENTE con JSON válido, sin texto antes ni después.`;

function buildVerifyPrompt(copy, identity) {
  return `CONTEXTO:
- Hechos verificados: ${identity.hechosVerificados.join(' | ')}
- Promesa de marca: ${identity.promesaMarca}
- Palabras prohibidas: ${identity.palabrasProhibidas.join(', ')}

TEXTO A VERIFICAR:
${copy}

RESPONDÉ EN JSON:
{
  "riesgos": [
    {
      "frase": "...",
      "tipo": "no_verificado | palabra_prohibida | promesa_inconsistente",
      "explicacion": "...",
      "sugerencia_reemplazo": "..."
    }
  ],
  "apto_para_revision_humana": true
}`;
}

async function callClaude(system, user) {
  const res = await axios.post(
    'https://api.anthropic.com/v1/messages',
    {
      model:      cfg.ai.model,
      max_tokens: 1024,
      system,
      messages:   [{ role: 'user', content: user }],
    },
    {
      headers: {
        'x-api-key':         cfg.ai.anthropicKey,
        'anthropic-version': '2023-06-01',
        'Content-Type':      'application/json',
      },
      timeout: 30000,
    }
  );
  const text = res.data.content[0].text.trim()
    .replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  return JSON.parse(text);
}

// Verifica un copy. Si no pasa, intenta regenerar usando un callback.
// regenerateFn(riesgos) debe devolver el nuevo texto del copy.
// Devuelve { copy, riesgos, intentos, aptoParaRevision }
async function verificarCopy(copyInicial, identity, regenerateFn = null) {
  let copy    = copyInicial;
  let intentos = 0;

  while (intentos < MAX_INTENTOS) {
    intentos++;
    let resultado;
    try {
      resultado = await callClaude(SYSTEM_PROMPT, buildVerifyPrompt(copy, identity));
    } catch (e) {
      console.warn('[veracityFilter] Error en llamada IA:', e.message);
      // Si falla la IA, dejamos pasar con riesgos vacíos para no bloquear
      return { copy, riesgos: [], intentos, aptoParaRevision: true, errorIA: true };
    }

    if (resultado.apto_para_revision_humana) {
      return { copy, riesgos: resultado.riesgos || [], intentos, aptoParaRevision: true };
    }

    // No apto — intentar regenerar si hay callback disponible
    if (!regenerateFn || intentos >= MAX_INTENTOS) {
      // Escalar al consultor con los riesgos visibles (nunca esconder el problema)
      return {
        copy,
        riesgos:          resultado.riesgos || [],
        intentos,
        aptoParaRevision: false,
        escaladoAHumano:  true,
      };
    }

    try {
      copy = await regenerateFn(resultado.riesgos, copy, intentos);
    } catch (e) {
      console.warn('[veracityFilter] Error en regeneración:', e.message);
      return { copy, riesgos: resultado.riesgos || [], intentos, aptoParaRevision: false, escaladoAHumano: true };
    }
  }
}

module.exports = { verificarCopy };
