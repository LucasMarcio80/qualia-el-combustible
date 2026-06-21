'use strict';
// Módulo 5 — Optimizador Continuo (spec Sección 7)
// Evalúa reglas de performance y toma decisiones Cat.1/2/3 automáticamente.
const express  = require('express');
const { prisma }   = require('../services/db');
const { adminAuth } = require('../middleware/auth');
const { obtenerInsights, ajustarPresupuesto, cambiarEstadoAnuncio } = require('../services/platformTranslator');
const { ejecutarCat1, ejecutarCat2, crearPendienteCat3 } = require('../services/decisionEngine');

const router = express.Router();
router.use(adminAuth());

// Umbrales de acción automática (Cat.1)
const UMBRAL_ROAS_PAUSA   = 0.5;   // ROAS < 0.5 → pausar anuncio automáticamente
const UMBRAL_CTR_BAJO     = 0.005; // CTR < 0.5% → escalar a Cat.3 para revisión creativa
const MULT_ROAS_ALTO      = 3;     // ROAS > 3x objetivo → proponer aumento de presupuesto (Cat.2)

// ── Ejecutar ciclo de optimización para un hotel (lo llama el job periódico)
// También disponible como endpoint manual para pruebas.
router.post('/evaluar/:hotelId', async (req, res) => {
  const { hotelId } = req.params;
  const resultados = [];

  try {
    const campaigns = await prisma.campaign.findMany({
      where: { hotelId, estado: 'activa' },
      include: { framework: true },
    });

    for (const campaign of campaigns) {
      try {
        const insights = await obtenerInsights(hotelId, campaign);
        const fw = campaign.framework;
        const ctr = insights.clics / (insights.impresiones || 1);

        // Regla 1: ROAS muy bajo → pausa automática (Cat.1)
        if (insights.roas > 0 && insights.roas < UMBRAL_ROAS_PAUSA) {
          const variants = await prisma.adVariant.findMany({ where: { campaignId: campaign.id, estado: 'publicada' } });
          for (const v of variants) {
            if (v.externalId) {
              await cambiarEstadoAnuncio(hotelId, campaign, v.externalId, 'paused');
              await prisma.adVariant.update({ where: { id: v.id }, data: { estado: 'pausada' } });
            }
          }
          const dec = await ejecutarCat1({
            hotelId, frameworkId: fw.id, campaignId: campaign.id,
            accion: 'pausa_automatica_roas_bajo',
            descripcion: `ROAS ${insights.roas.toFixed(2)} < umbral ${UMBRAL_ROAS_PAUSA} — campaña pausada automáticamente`,
            datosMotivadores: { insights },
          });
          resultados.push({ campaignId: campaign.id, accion: 'pausa_automatica', decisionId: dec.id });
        }

        // Regla 2: ROAS alto → proponer aumento de presupuesto (Cat.2)
        else if (insights.roas > MULT_ROAS_ALTO && fw.presupuestoMaximoDiario) {
          const actual = campaign.presupuestoDiarioActual || fw.presupuestoMinimoDiario;
          const propuesto = Math.min(actual * 1.2, fw.presupuestoMaximoDiario);
          if (propuesto > actual) {
            await ajustarPresupuesto(hotelId, campaign, fw, propuesto);
            const dec = await ejecutarCat2({
              hotelId, frameworkId: fw.id, campaignId: campaign.id,
              accion: 'aumento_presupuesto_roas_alto',
              descripcion: `ROAS ${insights.roas.toFixed(2)} > ${MULT_ROAS_ALTO}x — presupuesto aumentado de $${actual} a $${propuesto.toFixed(0)}/día`,
              datosMotivadores: { insights, anteriorBudget: actual, nuevoBudget: propuesto },
              ventanaHoras: 4,
            });
            await prisma.campaign.update({ where: { id: campaign.id }, data: { presupuestoDiarioActual: propuesto } });
            resultados.push({ campaignId: campaign.id, accion: 'aumento_presupuesto', decisionId: dec.id });
          }
        }

        // Regla 3: CTR muy bajo → escalar a revisión creativa (Cat.3)
        if (insights.impresiones > 500 && ctr < UMBRAL_CTR_BAJO) {
          const dec = await crearPendienteCat3({
            hotelId, frameworkId: fw.id, campaignId: campaign.id,
            accion: 'revision_creativa_ctr_bajo',
            descripcion: `CTR ${(ctr * 100).toFixed(2)}% muy bajo (${insights.impresiones} impresiones) — se requiere revisión de creativos`,
            datosMotivadores: { insights, ctr },
          });
          resultados.push({ campaignId: campaign.id, accion: 'escalado_cat3_creativo', decisionId: dec.id });
        }

      } catch (e) {
        resultados.push({ campaignId: campaign.id, error: e.message });
      }
    }

    res.json({ hotelId, resultados, evaluadas: campaigns.length });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Listar decisiones de un hotel (audit log completo)
router.get('/decisiones/:hotelId', async (req, res) => {
  try {
    const decisions = await prisma.decision.findMany({
      where:   { hotelId: req.params.hotelId },
      orderBy: { creadaEn: 'desc' },
      take:    parseInt(req.query.limit) || 50,
    });
    res.json({ decisions });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Aprobar/rechazar una decisión Cat.3 pendiente
router.post('/decisiones/:id/aprobar', async (req, res) => {
  try {
    const { aprobarDecision } = require('../services/decisionEngine');
    const dec = await aprobarDecision(req.params.id, req.body.aprobadaPor || 'consultor');
    res.json({ decision: dec });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

router.post('/decisiones/:id/rechazar', async (req, res) => {
  try {
    const { rechazarDecision } = require('../services/decisionEngine');
    const dec = await rechazarDecision(req.params.id, req.body.rechazadaPor || 'consultor');
    res.json({ decision: dec });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

module.exports = router;
