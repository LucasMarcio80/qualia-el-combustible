'use strict';
// Módulo 3 — Generación y aprobación de creativos
const express  = require('express');
const { v4: uuid } = require('uuid');
const { prisma }   = require('../services/db');
const { adminAuth, requireActiveFramework } = require('../middleware/auth');
const { getOrSyncIdentity }   = require('../services/identityService');
const { generarVariantes }    = require('../services/creativeGenerator');
const { crearPendienteCat3, aprobarDecision, rechazarDecision } = require('../services/decisionEngine');

const router = express.Router();
router.use(adminAuth());

// ── Generar variantes de creativos para una campaña
// POST /combustible/creativos/:campaignId/generar
router.post('/:campaignId/generar', requireActiveFramework, async (req, res) => {
  const { campaignId } = req.params;
  try {
    const campaign = await prisma.campaign.findUnique({
      where:   { id: campaignId },
      include: { framework: true },
    });
    if (!campaign) return res.status(404).json({ error: 'Campaña no encontrada' });

    const identity = await getOrSyncIdentity(campaign.hotelId);
    const { tipoAudiencia, keywordObjetivo } = req.body;

    const variantes = await generarVariantes({
      plataforma:     campaign.plataforma,
      identity,
      framework:      campaign.framework,
      tipoAudiencia:  tipoAudiencia || 'remarketing',
      keywordObjetivo,
    });

    // Persistir las variantes generadas (en estado 'pendiente_aprobacion')
    const saved = await Promise.all(variantes.map(v =>
      prisma.adVariant.create({
        data: {
          id:         uuid(),
          campaignId,
          hotelId:    campaign.hotelId,
          plataforma: campaign.plataforma,
          contenido:  v.contenido,
          veracidad:  v.veracidad,
          estado:     v.veracidad.aptoParaRevision ? 'pendiente_aprobacion' : 'escalado_humano',
        },
      })
    ));

    // Para variantes escaladas a humano, crear pendiente Cat.3
    for (const variant of saved) {
      if (variant.estado === 'escalado_humano') {
        await crearPendienteCat3({
          hotelId:         campaign.hotelId,
          frameworkId:     campaign.frameworkId,
          campaignId,
          accion:          'revision_creativo_veracidad',
          descripcion:     `Creativo ${variant.id} escalado: no pasó el filtro de veracidad tras 3 intentos`,
          datosMotivadores: variant.veracidad,
        });
      }
    }

    res.json({
      variantes: saved,
      resumen: {
        total:            saved.length,
        aptos:            saved.filter(v => v.estado === 'pendiente_aprobacion').length,
        escalados_humano: saved.filter(v => v.estado === 'escalado_humano').length,
      },
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Listar variantes de una campaña
router.get('/:campaignId', async (req, res) => {
  try {
    const variants = await prisma.adVariant.findMany({
      where:   { campaignId: req.params.campaignId },
      orderBy: { creadoEn: 'desc' },
    });
    res.json({ variantes: variants });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Aprobar una variante (Cat.3 manual — el consultor la aprueba para ejecutar)
router.post('/:variantId/aprobar', async (req, res) => {
  try {
    const variant = await prisma.adVariant.findUnique({ where: { id: req.params.variantId } });
    if (!variant) return res.status(404).json({ error: 'Variante no encontrada' });

    await prisma.adVariant.update({
      where: { id: req.params.variantId },
      data:  { estado: 'aprobada', aprobadaPor: req.body.aprobadaPor || 'consultor', aprobadaEn: new Date() },
    });

    // Si había una decisión Cat.3 pendiente, marcarla aprobada
    if (req.body.decisionId) {
      await aprobarDecision(req.body.decisionId, req.body.aprobadaPor || 'consultor');
    }

    res.json({ mensaje: 'Variante aprobada — lista para ejecutar' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Rechazar una variante
router.post('/:variantId/rechazar', async (req, res) => {
  try {
    await prisma.adVariant.update({
      where: { id: req.params.variantId },
      data:  { estado: 'rechazada' },
    });
    if (req.body.decisionId) {
      await rechazarDecision(req.body.decisionId, req.body.rechazadaPor || 'consultor');
    }
    res.json({ mensaje: 'Variante rechazada' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
