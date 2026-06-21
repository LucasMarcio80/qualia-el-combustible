'use strict';
// Job periódico: evalúa reglas de optimización en todas las campañas activas
const cron   = require('node-cron');
const { prisma } = require('../services/db');
const notifier   = require('../services/notifier');

// Corre cada hora
function startRuleEvaluator() {
  cron.schedule('0 * * * *', async () => {
    console.log('[ruleEvaluator] Iniciando ciclo de optimización');
    try {
      // Obtener hoteles con campañas activas y tokens válidos
      const hoteles = await prisma.platformToken.findMany({
        where:  { activo: true },
        select: { hotelId: true },
        distinct: ['hotelId'],
      });

      for (const { hotelId } of hoteles) {
        try {
          // Delegar al endpoint del optimizador (reutiliza la lógica ya probada)
          const axios = require('axios');
          const cfg   = require('../config');
          await axios.post(
            `${cfg.publicUrl}/combustible/optimizador/evaluar/${hotelId}`,
            {},
            { headers: { Authorization: `Bearer ${cfg.adminSecret}` }, timeout: 120000 }
          );
        } catch (e) {
          await notifier.notifyError(`ruleEvaluator:${hotelId}`, e.message);
        }
      }
    } catch (e) {
      console.error('[ruleEvaluator] Error crítico:', e.message);
      await notifier.notifyError('ruleEvaluator:global', e.message);
    }
  });
  console.log('[ruleEvaluator] Job programado (cada hora)');
}

module.exports = { startRuleEvaluator };
