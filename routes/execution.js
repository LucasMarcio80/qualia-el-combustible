'use strict';
// Módulo 4 — Motor de Ejecución (spec Sección 6)
// Cat.1 automático, Cat.2 semi-automático con ventana de reversión, Cat.3 requiere aprobación humana
const express  = require('express');
const { prisma }  = require('../services/db');
const { adminAuth, requireActiveFramework } = require('../middleware/auth');
const { publicarCreativo, cambiarEstadoAnuncio, ajustarPresupuesto, obtenerInsights } = require('../services/platformTranslator');
const { ejecutarCat1, ejecutarCat2, crearPendienteCat3, revertirDecision } = require('../services/decisionEngine');

const router = express.Router();
router.use(adminAuth());

// ── Publicar un creativo aprobado en la plataforma (Cat.1 automático)
// POST /combustible/ejecucion/:variantId/publicar
router.post('/:variantId/publicar', requireActiveFramework, async (req, res) => {
  try {
    const variant = await prisma.adVariant.findUnique({
      where:   { id: req.params.variantId },
      include: { campaign: { include: { framework: true } } },
    });
    if (!variant) return res.status(404).json({ error: 'Variante no encontrada' });
    if (variant.estado !== 'aprobada') return res.status(400).json({ error: 'La variante debe estar aprobada antes de publicar' });

    const externalId = await publicarCreativo(variant.hotelId, variant.campaign, variant);

    await prisma.adVariant.update({
      where: { id: variant.id },
      data:  { estado: 'publicada', externalId, publicadaEn: new Date() },
    });

    await ejecutarCat1({
      hotelId:          variant.hotelId,
      frameworkId:      variant.campaign.frameworkId,
      campaignId:       variant.campaignId,
      accion:           'publicar_creativo',
      descripcion:      `Creativo ${variant.id} publicado en ${variant.plataforma} (ID externo: ${externalId})`,
      datosMotivadores: { variantId: variant.id, externalId },
    });

    res.json({ mensaje: 'Creativo publicado', externalId });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Ajustar presupuesto de una campaña (Cat.2 — con ventana de reversión)
router.post('/:campaignId/presupuesto', requireActiveFramework, async (req, res) => {
  try {
    const { nuevoBudget, motivacion, ventanaHoras } = req.body;
    if (!nuevoBudget) return res.status(400).json({ error: 'nuevoBudget requerido' });

    const campaign = await prisma.campaign.findUnique({
      where:   { id: req.params.campaignId },
      include: { framework: true },
    });
    if (!campaign) return res.status(404).json({ error: 'Campaña no encontrada' });

    await ajustarPresupuesto(campaign.hotelId, campaign, campaign.framework, nuevoBudget);

    const decision = await ejecutarCat2({
      hotelId:          campaign.hotelId,
      frameworkId:      campaign.frameworkId,
      campaignId:       campaign.id,
      accion:           'ajuste_presupuesto',
      descripcion:      `Presupuesto ajustado a $${nuevoBudget}/día en ${campaign.plataforma}`,
      datosMotivadores: { anteriorBudget: campaign.presupuestoDiarioActual, nuevoBudget, motivacion },
      ventanaHoras:     ventanaHoras || 4,
    });

    await prisma.campaign.update({
      where: { id: campaign.id },
      data:  { presupuestoDiarioActual: nuevoBudget },
    });

    res.json({ mensaje: `Presupuesto ajustado. Podés revertir por ${ventanaHoras || 4}h.`, decisionId: decision.id });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Pausar/reanudar un anuncio (Cat.1 para acciones automáticas, Cat.3 para pausas manuales Cat.3)
router.post('/:variantId/estado', async (req, res) => {
  try {
    const { estado, categoria, motivacion } = req.body;
    if (!['active', 'paused'].includes(estado)) return res.status(400).json({ error: 'estado debe ser active o paused' });

    const variant = await prisma.adVariant.findUnique({
      where:   { id: req.params.variantId },
      include: { campaign: { include: { framework: true } } },
    });
    if (!variant || !variant.externalId) return res.status(404).json({ error: 'Variante no encontrada o no publicada' });

    if (categoria === 'cat3') {
      const decision = await crearPendienteCat3({
        hotelId:         variant.hotelId,
        frameworkId:     variant.campaign.frameworkId,
        campaignId:      variant.campaignId,
        accion:          `cambio_estado_${estado}`,
        descripcion:     `Solicitud de ${estado === 'paused' ? 'pausa' : 'reactivación'} de anuncio ${variant.id}: ${motivacion}`,
        datosMotivadores: { variantId: variant.id, estadoSolicitado: estado, motivacion },
      });
      return res.json({ mensaje: 'Solicitud Cat.3 creada — esperando aprobación humana', decisionId: decision.id });
    }

    await cambiarEstadoAnuncio(variant.hotelId, variant.campaign, variant.externalId, estado);
    await prisma.adVariant.update({ where: { id: variant.id }, data: { estado: estado === 'paused' ? 'pausada' : 'publicada' } });

    await ejecutarCat1({
      hotelId:          variant.hotelId,
      frameworkId:      variant.campaign.frameworkId,
      campaignId:       variant.campaignId,
      accion:           `cambio_estado_${estado}`,
      descripcion:      `Anuncio ${variant.id} ${estado === 'paused' ? 'pausado' : 'reactivado'}: ${motivacion}`,
      datosMotivadores: { variantId: variant.id, motivacion },
    });

    res.json({ mensaje: `Anuncio ${estado === 'paused' ? 'pausado' : 'reactivado'}` });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Revertir una decisión Cat.2 dentro de la ventana
router.post('/decisiones/:decisionId/revertir', async (req, res) => {
  try {
    const decision = await revertirDecision(req.params.decisionId, req.body.revertidaPor || 'consultor');
    res.json({ mensaje: 'Decisión revertida con éxito', decision });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// ── Obtener insights de una campaña
router.get('/:campaignId/insights', async (req, res) => {
  try {
    const campaign = await prisma.campaign.findUnique({ where: { id: req.params.campaignId } });
    if (!campaign) return res.status(404).json({ error: 'Campaña no encontrada' });
    const insights = await obtenerInsights(campaign.hotelId, campaign);
    res.json({ insights });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
