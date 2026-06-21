'use strict';
// Motor de decisiones — registra TODA acción del sistema (spec Sección 6.3)
const { prisma }   = require('./db');
const notifier     = require('./notifier');
const cfg          = require('../config');

// Registra y ejecuta una decisión de Categoría 1 (automática, sin aprobación)
async function ejecutarCat1({ hotelId, frameworkId, campaignId, accion, descripcion, datosMotivadores, ejecutadaPor = 'sistema' }) {
  return prisma.decision.create({
    data: {
      hotelId,
      frameworkId,
      campaignId,
      categoria:       'cat1',
      accion,
      descripcion,
      datosMotivadores,
      ejecutadaPor,
      estado:          'ejecutada',
    },
  });
}

// Registra una decisión de Categoría 2 (semi-automática), calcula ventana de reversión
// y notifica por Telegram con link de reversión.
async function ejecutarCat2({ hotelId, frameworkId, campaignId, accion, descripcion, datosMotivadores, ejecutadaPor = 'sistema', ventanaHoras }) {
  const ventana = ventanaHoras ?? 4;
  const ventanaReversionHasta = new Date(Date.now() + ventana * 60 * 60 * 1000);

  const decision = await prisma.decision.create({
    data: {
      hotelId,
      frameworkId,
      campaignId,
      categoria:            'cat2',
      accion,
      descripcion,
      datosMotivadores,
      ejecutadaPor,
      estado:               'ejecutada',
      ventanaReversionHasta,
    },
  });

  const revertUrl = `${cfg.publicUrl}/combustible/decisiones/${decision.id}/revertir`;
  await notifier.notifyCategoria2({ ...decision, ventanaReversionHoras: ventana }, revertUrl);

  return decision;
}

// Registra una decisión de Categoría 3 pendiente de aprobación humana.
// Nada se ejecuta hasta que una persona apruebe.
async function crearPendienteCat3({ hotelId, frameworkId, campaignId, accion, descripcion, datosMotivadores }) {
  const decision = await prisma.decision.create({
    data: {
      hotelId,
      frameworkId,
      campaignId,
      categoria:      'cat3',
      accion,
      descripcion,
      datosMotivadores,
      ejecutadaPor:   'pendiente',
      estado:         'pendiente_aprobacion',
      pendienteDesde: new Date(),
    },
  });

  const approveUrl = `${cfg.publicUrl}/combustible/decisiones/${decision.id}/aprobar`;
  await notifier.notifyCategoria3Pendiente(decision, approveUrl);

  return decision;
}

// Revertir una decisión de Categoría 2 dentro de la ventana
async function revertirDecision(decisionId, revertidaPor) {
  const decision = await prisma.decision.findUnique({ where: { id: decisionId } });
  if (!decision) throw new Error('Decisión no encontrada');
  if (decision.categoria !== 'cat2') throw new Error('Solo se pueden revertir decisiones de Categoría 2');
  if (decision.estado === 'revertida') throw new Error('La decisión ya fue revertida');
  if (decision.ventanaReversionHasta && new Date() > decision.ventanaReversionHasta) {
    throw new Error('La ventana de reversión expiró');
  }

  return prisma.decision.update({
    where: { id: decisionId },
    data:  { estado: 'revertida', revertidaEn: new Date(), revertidaPor },
  });
}

// Aprobar una decisión de Categoría 3
async function aprobarDecision(decisionId, aprobadaPor) {
  return prisma.decision.update({
    where: { id: decisionId },
    data:  { estado: 'aprobada', aprobadaPor, aprobadaEn: new Date() },
  });
}

// Rechazar una decisión de Categoría 3
async function rechazarDecision(decisionId, rechazadaPor) {
  return prisma.decision.update({
    where: { id: decisionId },
    data:  { estado: 'rechazada', revertidaPor: rechazadaPor, revertidaEn: new Date() },
  });
}

module.exports = { ejecutarCat1, ejecutarCat2, crearPendienteCat3, revertirDecision, aprobarDecision, rechazarDecision };
