'use strict';
// Módulo 2 — Marco de Campaña (spec Sección 4)
// NADA se ejecuta sin un marco aprobado (el presupuesto de negocio lo fija el hotelero aquí)
const express  = require('express');
const { prisma }   = require('../services/db');
const { adminAuth } = require('../middleware/auth');

const router = express.Router();
router.use(adminAuth());

// ── Listar marcos de un hotel
router.get('/', async (req, res) => {
  try {
    const { hotelId } = req.query;
    if (!hotelId) return res.status(400).json({ error: 'hotelId requerido' });
    const frameworks = await prisma.campaignFramework.findMany({
      where: { hotelId },
      include: { campaigns: { select: { id: true, nombre: true, estado: true, plataforma: true } } },
      orderBy: { creadoEn: 'desc' },
    });
    res.json({ frameworks });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Obtener un marco por ID
router.get('/:id', async (req, res) => {
  try {
    const fw = await prisma.campaignFramework.findUnique({
      where: { id: req.params.id },
      include: { campaigns: true, audiences: true },
    });
    if (!fw) return res.status(404).json({ error: 'Marco no encontrado' });
    res.json({ framework: fw });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Crear marco (Paso 1 del briefing guiado — 8 pasos, spec Sección 4.3)
// El marco empieza en estado 'borrador' hasta que el hotelero lo aprueba.
router.post('/', async (req, res) => {
  try {
    const {
      hotelId,
      nombre,
      objetivo,
      presupuestoTotal,
      presupuestoMinimoDiario,
      presupuestoMaximoDiario,
      fechaInicio,
      fechaFin,
      metricaExito,
      beneficioReservaDirecta,
      restriccionesCreativas,
      notas,
    } = req.body;

    if (!hotelId || !nombre || !objetivo || !presupuestoTotal) {
      return res.status(400).json({ error: 'hotelId, nombre, objetivo y presupuestoTotal son requeridos' });
    }

    const fw = await prisma.campaignFramework.create({
      data: {
        hotelId,
        nombre,
        objetivo,
        presupuestoTotal,
        presupuestoMinimoDiario,
        presupuestoMaximoDiario,
        fechaInicio: fechaInicio ? new Date(fechaInicio) : null,
        fechaFin:    fechaFin    ? new Date(fechaFin)    : null,
        metricaExito:            metricaExito || 'cpa',
        beneficioReservaDirecta: beneficioReservaDirecta || null,
        restriccionesCreativas:  restriccionesCreativas  || null,
        notas:                   notas || null,
        estado:                  'borrador',
      },
    });
    res.status(201).json({ framework: fw });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Actualizar marco (modificar cualquier campo antes de aprobarlo)
router.patch('/:id', async (req, res) => {
  try {
    const fw = await prisma.campaignFramework.findUnique({ where: { id: req.params.id } });
    if (!fw) return res.status(404).json({ error: 'Marco no encontrado' });
    if (fw.estado === 'activo') return res.status(400).json({ error: 'No se puede editar un marco activo. Primero pausalo.' });

    const updatable = [
      'nombre','objetivo','presupuestoTotal','presupuestoMinimoDiario','presupuestoMaximoDiario',
      'fechaInicio','fechaFin','metricaExito','beneficioReservaDirecta','restriccionesCreativas','notas',
    ];
    const data = {};
    for (const k of updatable) {
      if (req.body[k] !== undefined) {
        data[k] = (k === 'fechaInicio' || k === 'fechaFin') ? new Date(req.body[k]) : req.body[k];
      }
    }

    const updated = await prisma.campaignFramework.update({ where: { id: req.params.id }, data });
    res.json({ framework: updated });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Aprobar un marco (activa la posibilidad de ejecutar campañas)
router.post('/:id/aprobar', async (req, res) => {
  try {
    const fw = await prisma.campaignFramework.findUnique({ where: { id: req.params.id } });
    if (!fw) return res.status(404).json({ error: 'Marco no encontrado' });
    if (fw.estado === 'activo') return res.status(400).json({ error: 'Marco ya está activo' });

    const updated = await prisma.campaignFramework.update({
      where: { id: req.params.id },
      data:  { estado: 'activo', aprobadoEn: new Date(), aprobadoPor: req.body.aprobadoPor || 'consultor' },
    });
    res.json({ framework: updated, mensaje: 'Marco aprobado — las campañas dentro de este marco pueden ejecutarse' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Pausar/archivar un marco
router.post('/:id/pausar', async (req, res) => {
  try {
    const updated = await prisma.campaignFramework.update({
      where: { id: req.params.id },
      data:  { estado: req.body.archivar ? 'archivado' : 'pausado' },
    });
    res.json({ framework: updated });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ── Gestión de audiencias del marco
router.post('/:id/audiencias', async (req, res) => {
  try {
    const { tipo, nombre, descripcion, criterios } = req.body;
    const audience = await prisma.campaignAudience.create({
      data: { frameworkId: req.params.id, tipo, nombre, descripcion, criterios },
    });
    res.status(201).json({ audience });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

module.exports = router;
