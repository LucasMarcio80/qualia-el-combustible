'use strict';
const crypto = require('crypto');
const cfg    = require('../config');

// Devuelve middleware de autenticación por Bearer token
function adminAuth() {
  return function (req, res, next) {
    if (!cfg.adminSecret) return next();
    const auth     = req.headers.authorization || '';
    const expected = `Bearer ${cfg.adminSecret}`;
    if (auth.length !== expected.length) return res.status(401).json({ error: 'No autorizado' });
    const valid = crypto.timingSafeEqual(Buffer.from(auth), Buffer.from(expected));
    if (!valid) return res.status(401).json({ error: 'No autorizado' });
    next();
  };
}

// Verifica que haya un CampaignFramework activo y aprobado.
// Busca frameworkId en: req.params → req.body → la campaña/variante referenciada.
async function requireActiveFramework(req, res, next) {
  const { prisma } = require('../services/db');

  let frameworkId = req.params.frameworkId || req.body.frameworkId;

  // Si no viene directo, buscarlo a través de la campaña o variante
  if (!frameworkId) {
    const campaignId = req.params.campaignId;
    const variantId  = req.params.variantId;

    if (variantId) {
      const variant = await prisma.adVariant.findUnique({ where: { id: variantId }, select: { campaign: { select: { frameworkId: true } } } });
      frameworkId = variant?.campaign?.frameworkId;
    } else if (campaignId) {
      const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { frameworkId: true } });
      frameworkId = campaign?.frameworkId;
    }
  }

  if (!frameworkId) return res.status(400).json({ error: 'No se pudo determinar el marco de campaña' });

  const fw = await prisma.campaignFramework.findUnique({ where: { id: frameworkId } });
  if (!fw) return res.status(404).json({ error: 'Marco no encontrado' });
  if (fw.estado !== 'activo') return res.status(409).json({ error: `El marco no está activo (estado: ${fw.estado})` });
  if (!fw.aprobadoPor) return res.status(403).json({ error: 'El marco no tiene aprobación humana registrada' });

  req.framework = fw;
  next();
}

module.exports = { adminAuth, requireActiveFramework };
