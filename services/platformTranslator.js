'use strict';
// Traduce un CampaignFramework + AdVariant al payload nativo de cada plataforma.
// Abstracción entre la lógica de negocio y los servicios de plataforma.
const meta   = require('./metaAdsService');
const google = require('./googleAdsService');

// Sube un creativo a la plataforma correcta y devuelve el ID externo.
async function publicarCreativo(hotelId, campaign, variant) {
  if (campaign.plataforma === 'meta') {
    return meta.subirCreativo(hotelId, campaign, variant);
  }
  if (campaign.plataforma === 'google') {
    return google.subirCreativo(hotelId, campaign, variant);
  }
  throw new Error(`Plataforma desconocida: ${campaign.plataforma}`);
}

// Pausa o activa un anuncio en la plataforma.
async function cambiarEstadoAnuncio(hotelId, campaign, externalId, status) {
  const platformStatus = campaign.plataforma === 'meta'
    ? (status === 'active' ? 'ACTIVE' : 'PAUSED')
    : (status === 'active' ? 'ENABLED' : 'PAUSED');

  if (campaign.plataforma === 'meta') {
    return meta.setAdStatus(hotelId, externalId, platformStatus);
  }
  return google.setAdStatus(hotelId, externalId, platformStatus);
}

// Ajusta presupuesto dentro del rango del marco (Cat.2).
// Valida que el nuevo monto esté dentro de los límites del framework.
async function ajustarPresupuesto(hotelId, campaign, framework, nuevoBudget) {
  const min = framework.presupuestoMinimoDiario;
  const max = framework.presupuestoMaximoDiario;
  if (min && nuevoBudget < min) throw new Error(`Presupuesto ${nuevoBudget} por debajo del mínimo del marco (${min})`);
  if (max && nuevoBudget > max) throw new Error(`Presupuesto ${nuevoBudget} supera el máximo del marco (${max})`);

  if (campaign.plataforma === 'meta') {
    return meta.ajustarPresupuesto(hotelId, campaign.plataformaCampaignId, nuevoBudget);
  }
  return google.ajustarPresupuesto(hotelId, campaign.plataformaBudgetId, nuevoBudget);
}

// Obtiene insights de rendimiento normalizados (misma forma independiente de plataforma).
async function obtenerInsights(hotelId, campaign) {
  let raw;
  if (campaign.plataforma === 'meta') {
    const data = await meta.getCampaignInsights(hotelId, campaign.plataformaCampaignId);
    const d = (data.data || [])[0] || {};
    raw = {
      gasto:       parseFloat(d.spend || 0),
      impresiones: parseInt(d.impressions || 0),
      clics:       parseInt(d.clicks || 0),
      conversiones: (d.actions || []).filter(a => a.action_type === 'purchase').reduce((acc, a) => acc + parseInt(a.value), 0),
      roas:        parseFloat(((d.purchase_roas || [])[0]?.value) || 0),
    };
  } else {
    const m = raw?.metrics || {};
    const data = await google.getCampaignInsights(hotelId, campaign.plataformaCampaignId);
    const mm = data?.metrics || {};
    raw = {
      gasto:       (mm.costMicros || 0) / 1_000_000,
      impresiones: parseInt(mm.impressions || 0),
      clics:       parseInt(mm.clicks || 0),
      conversiones: parseFloat(mm.conversions || 0),
      roas:        mm.conversionValue && mm.costMicros
        ? (mm.conversionValue / (mm.costMicros / 1_000_000))
        : 0,
    };
  }
  return { ...raw, plataforma: campaign.plataforma, campaignId: campaign.id };
}

module.exports = { publicarCreativo, cambiarEstadoAnuncio, ajustarPresupuesto, obtenerInsights };
