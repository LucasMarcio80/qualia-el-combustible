'use strict';
const axios = require('axios');
const cfg   = require('../config');

async function sendTelegram(text) {
  if (!cfg.telegram.botToken || !cfg.telegram.chatId) return;
  try {
    await axios.post(
      `https://api.telegram.org/bot${cfg.telegram.botToken}/sendMessage`,
      { chat_id: cfg.telegram.chatId, text, parse_mode: 'HTML' },
      { timeout: 8000 }
    );
  } catch (e) {
    console.warn('[notifier] Telegram error:', e.message);
  }
}

// Notificación de decisión Categoría 2 con link de reversión
function notifyCategoria2(decision, revertUrl) {
  const linea = `🔄 <b>El Combustible — Optimización automática</b>
Hotel: ${decision.hotelId}
Acción: ${decision.accion}
${decision.descripcion}
Ventana de reversión: <a href="${revertUrl}">Revertir</a> (válida ${decision.ventanaReversionHoras}h)`;
  return sendTelegram(linea);
}

// Notificación de decisión Categoría 3 esperando aprobación humana
function notifyCategoria3Pendiente(decision, approveUrl) {
  const linea = `⚠️ <b>El Combustible — Aprobación requerida</b>
Hotel: ${decision.hotelId}
Decisión: ${decision.accion}
${decision.descripcion}
→ <a href="${approveUrl}">Aprobar o rechazar</a>`;
  return sendTelegram(linea);
}

// Notificación de pausa automática (Categoría 1 con alerta)
function notifyPausaAutomatica(campaignId, hotelId, motivo) {
  const linea = `⏸️ <b>El Combustible — Pausa automática</b>
Hotel: ${hotelId}
Campaña: ${campaignId}
Motivo: ${motivo}`;
  return sendTelegram(linea);
}

// Error crítico del sistema
function notifyError(contexto, error) {
  const linea = `🚨 <b>El Combustible — Error</b>
Contexto: ${contexto}
Error: ${error}`;
  return sendTelegram(linea);
}

module.exports = { sendTelegram, notifyCategoria2, notifyCategoria3Pendiente, notifyPausaAutomatica, notifyError };
