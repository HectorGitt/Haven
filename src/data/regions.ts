import type { RegionId, RegionPack } from '../types';

export const REGION_PACKS: Record<RegionId, RegionPack> = {
  global_gap: {
    id: 'global_gap',
    label: 'Global / EU Export (GlobalG.A.P.)',
    shortBadge: 'GlobalG.A.P. / EU MRL',
    standardName: 'GlobalG.A.P. & Codex / EU EFSA MRL Reference',
    defaultMarket: 'eu_export',
    speechLang: 'en-GB',
    defaultFarmName: 'GreenValley Growers Cooperative — Block 14 (GlobalG.A.P.)',
    regulatoryNote:
      'Enforces export Pre-Harvest Intervals (PHI) and flags active ingredients disqualified by EU EFSA 0.01 mg/kg Maximum Residue Limits (MRLs).',
    examplePrompts: [
      'Sprayed Karate on the tomatoes yesterday, North Block.',
      'Applied Entrust on grapes in Vineyard B 3 days ago.',
      'Pulvérisé Decis sur tomates hier, Parcelle B.',
      'Mixed Ridomil Gold and Karate on strawberries in Greenhouse 2 yesterday.',
    ],
  },
  us_epa: {
    id: 'us_epa',
    label: 'North America (US EPA / WPS)',
    shortBadge: 'US EPA WPS',
    standardName: 'US EPA Worker Protection Standard (REI & PHI)',
    defaultMarket: 'us_epa',
    speechLang: 'en-US',
    defaultFarmName: 'Central Valley Family Farms — Ranch #4 (US EPA WPS)',
    regulatoryNote:
      'Tracks mandatory Worker Protection Standard (WPS) Re-Entry Intervals (REI) alongside crop Pre-Harvest Intervals.',
    examplePrompts: [
      'Applied Kocide 2000 on tomatoes in Block C yesterday.',
      'Used Entrust on bell peppers in High Tunnel 1 this morning.',
      'Sprayed Roundup on corn borders in Field 4 five days ago.',
      'Mixed Ridomil Gold and Karate on watermelon in South Field yesterday.',
    ],
  },
  latam_asia: {
    id: 'latam_asia',
    label: 'LatAm & South Asia (Hort / Export)',
    shortBadge: 'LatAm & Asia Hort',
    standardName: 'Horticultural Export & Cooperative PHI Reference',
    defaultMarket: 'eu_export',
    speechLang: 'es-MX',
    defaultFarmName: 'Andes-Deccan Fresh Produce Collective — Sector 7',
    regulatoryNote:
      'Supports multilingual field logs (Spanish/Portuguese/English) and regional trade names (Confidor, Bavistin, Curacron, Vertimec).',
    examplePrompts: [
      'Ayer apliqué Ridomil Gold en uvas, Lote Norte.',
      'Applied Confidor on chili peppers in Sector 2 yesterday.',
      'Sprayed Bavistin on watermelon in Plot 5 three days ago.',
      'Used Vertimec on cucumbers in Polyhouse B this morning.',
    ],
  },
  west_africa: {
    id: 'west_africa',
    label: 'West Africa & Tropics (Domestic + Export)',
    shortBadge: 'West Africa + Export',
    standardName: 'ECOWAS / NAFDAC & Export Residue Guardrails',
    defaultMarket: 'domestic',
    speechLang: 'en-NG',
    defaultFarmName: 'Savannah Smallholder Cooperative — Lot #14',
    regulatoryNote:
      'Recognizes regional trade aliases (Lara Force, Z-Force, DDForce) and prevents MRL-banned lots from contaminating export containers.',
    examplePrompts: [
      'Sprayed Lara Force on the tomatoes yesterday, Back Plot.',
      'We used Z-Force on peppers in Plot A this morning.',
      'Put DDForce on cowpea in Store Plot 2 days ago.',
      'Mixed Ridomil and Karate on tomatoes in Back Plot yesterday.',
    ],
  },
};

export const REGION_LIST: RegionPack[] = [
  REGION_PACKS.global_gap,
  REGION_PACKS.us_epa,
  REGION_PACKS.latam_asia,
  REGION_PACKS.west_africa,
];
