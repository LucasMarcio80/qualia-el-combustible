'use strict';
// Job periódico: sincroniza métricas de rendimiento con Google Sheets (spec Sección 8)
const cron   = require('node-cron');
const axios  = require('axios');
const { prisma } = require('../services/db');
const { obtenerInsights } = require('../services/platformTranslator');
const notifier            = require('../services/notifier');
const cfg                 = require('../config');

// Escribe una fila de datos en Google Sheets via GAS
async function appendToSheet(sheetName, row) {
  if (!cfg.sheets.gasUrl) return;
  await axios.post(cfg.sheets.gasUrl, {
    action: 'append_combustible',
    sheet:  sheetName,
    row,
  }, { timeout: 15000 });
}

// Corre cada hora (en el minuto 30 para no solaparse con ruleEvaluator)
function startReportSync() {
  cron.schedule('30 * * * *', async () => {
    console.log('[reportSync] Sincronizando métricas con Sheets');
    try {
      const campaigns = await prisma.campaign.findMany({
        where: { estado: 'activa' },
        select: { id: true, hotelId: true, nombre: true, plataforma: true, presupuestoDiarioActual: true },
      });

      const ahora = new Date().toISOString();

      for (const campaign of campaigns) {
        try {
          const insights = await obtenerInsights(campaign.hotelId, campaign);

          // Hoja: Rendimiento_Consolidado (una fila por ciclo por campaña)
          await appendToSheet('Rendimiento_Consolidado', [
            ahora,
            campaign.hotelId,
            campaign.id,
            campaign.nombre,
            campaign.plataforma,
            insights.gasto,
            insights.impresiones,
            insights.clics,
            (insights.clics / (insights.impresiones || 1) * 100).toFixed(2),
            insights.conversiones,
            insights.roas?.toFixed(2) || '0',
            campaign.presupuestoDiarioActual || '',
          ]);

          // Hoja: Rendimiento_Por_Plataforma (separado por plataforma)
          await appendToSheet('Rendimiento_Por_Plataforma', [
            ahora,
            campaign.plataforma,
            campaign.hotelId,
            campaign.id,
            insights.gasto,
            insights.roas?.toFixed(2) || '0',
          ]);

        } catch (e) {
          console.warn(`[reportSync] Error en campaña ${campaign.id}:`, e.message);
        }
      }

      // Sincronizar decisiones pendientes Cat.3
      const pendientes = await prisma.decision.findMany({
        where: { estado: 'pendiente_aprobacion' },
        orderBy: { pendienteDesde: 'asc' },
        take: 100,
      });

      if (pendientes.length > 0) {
        for (const d of pendientes) {
          await appendToSheet('Pendientes_de_Aprobacion', [
            d.creadaEn.toISOString(),
            d.hotelId,
            d.id,
            d.categoria,
            d.accion,
            d.descripcion,
            `${cfg.publicUrl}/combustible/optimizador/decisiones/${d.id}/aprobar`,
          ]);
        }
      }

    } catch (e) {
      console.error('[reportSync] Error crítico:', e.message);
      await notifier.notifyError('reportSync:global', e.message);
    }
  });
  console.log('[reportSync] Job programado (cada hora, minuto 30)');
}

module.exports = { startReportSync };
