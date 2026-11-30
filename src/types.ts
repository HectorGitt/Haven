export type ProductCategory = 'insecticide' | 'fungicide' | 'herbicide' | 'acaricide';

export type WhoHazardClass = 'Ib' | 'II' | 'III' | 'U';

export type RegionId = 'global_gap' | 'us_epa' | 'west_africa' | 'latam_asia';

export type MarketTarget = 'domestic' | 'eu_export' | 'us_epa' | 'organic_omri';

export type ProductSourceType = 'verified_table' | 'grower_bottle_label';

export interface RegionPack {
  id: RegionId;
  label: string;
  shortBadge: string;
  standardName: string;
  defaultMarket: MarketTarget;
  speechLang: string;
  defaultFarmName: string;
  regulatoryNote: string;
  examplePrompts: string[];
}

export interface MarketClearance {
  euExportAllowed: boolean;
  usEpaAllowed: boolean;
  omriOrganic: boolean;
  euMrlNote?: string;
}

export interface ProductEntry {
  id: string;
  activeIngredient: string;
  /** Chemical mode-of-action group (e.g. "Pyrethroid (IRAC 3A)", "Organophosphate (IRAC 1B)") for stacking & rotation alerts */
  chemicalGroup?: string;
  commonBrands: string[];
  aliases: string[];
  category: ProductCategory;
  whoClass: WhoHazardClass;
  /** Default Pre-Harvest Interval in days when crop is not listed in cropPhiDays */
  defaultPhiDays: number;
  /** Crop-specific PHI days (lowercase crop keys) */
  cropPhiDays: Record<string, number>;
  /** Re-Entry Interval in hours (US EPA WPS / GlobalG.A.P.) */
  reiHours: number;
  /** Destination market MRL & regulatory eligibility */
  markets: MarketClearance;
  /** Flag for heavily restricted / export-rejection high-risk chemicals */
  restrictedWarning?: string;
  /** Source citation (e.g. "US EPA Reg. No. 100-1097 / Syngenta Karate Zeon label" or "Grower bottle label") */
  labelCitation?: string;
  sourceType?: ProductSourceType;
  labelNote: string;
  /** Imported from the EU Pesticides Database (CC BY 4.0) by refreshEuLabels. */
  eu?: EuRegistryInfo;
}

export interface EuResidueLimit {
  substance: string;
  productCode: string;
  /** mg/kg */
  value: number;
  /** At the limit of determination: effectively no detectable residue allowed. */
  atLod: boolean;
  /** No specific EU limit: the EU default (0.01 mg/kg) applies. */
  isDefault: boolean;
  regulation?: string | null;
  regulationUrl?: string | null;
  from?: string | null;
  product?: string | null;
}

export interface EuRegistryInfo {
  approved: boolean;
  substances: {
    name: string;
    status: string;
    approvalDate: string | null;
    expiryDate: string | null;
    cas: string | null;
    residue: string | null;
  }[];
  crops: Record<string, EuResidueLimit[]>;
  unmappedCrops: string[];
  source: string;
  importedAt: string;
}

export interface ShelfProductRecord {
  id: string;
  brandName: string;
  activeIngredient: string;
  category: ProductCategory;
  defaultPhiDays: number;
  reiHours: number;
  registrationNumber?: string;
  labelCitation?: string;
  confirmedByFarmer: true;
  createdAt: string;
  updatedAt?: string;
}

export type InferenceRoute =
  | 'ON_DEVICE_FIREBASE'
  | 'ON_DEVICE_CHROME_API'
  | 'CLOUD_FIREBASE'
  | 'DETERMINISTIC_FALLBACK';

export interface InferenceTelemetry {
  route: InferenceRoute;
  modelLabel: string;
  inferenceModeUsed: string;
  latencyMs: number;
  escalated: boolean;
  reason: string;
  rawJsonPreview?: string;
  timestamp: string;
}

export interface ExtractedSprayItem {
  productText: string;
  matchedProductId: string | null;
  crop: string;
  plot: string;
  sprayDate: string; // YYYY-MM-DD
}

export interface ParsedSprayDraft {
  rawInput: string;
  detectedLanguage?: string;
  productText: string;
  matchedProductId: string | null;
  crop: string;
  plot: string;
  sprayDate: string; // YYYY-MM-DD
  /** Additional split items when a multi-product tank-mix or multi-plot note is parsed */
  additionalItems?: ExtractedSprayItem[];
  expiryFlagged?: boolean;
  confidence: 'high' | 'medium' | 'low';
  needsCloudEscalation: boolean;
  ambiguityNote?: string;
  telemetry: InferenceTelemetry;
}

export interface QueuedEscalationItem {
  id: string;
  rawInput: string;
  createdAt: string;
  provisionalDraft: ParsedSprayDraft;
  status: 'queued_offline' | 'resolving' | 'awaiting_review' | 'resolved';
  resolvedItems?: ExtractedSprayItem[];
  confirmedCount?: number;
  resolvedAt?: string;
  labelPhoto?: string;
  labelNote?: string;
}

export interface SprayRecord {
  id: string;
  rawInput: string;
  productId: string;
  productName: string;
  activeIngredient: string;
  crop: string;
  plot: string;
  /** Optional plot area in hectares for visual Farm Yard sizing */
  plotAreaHa?: number;
  sprayDate: string; // YYYY-MM-DD
  phiDays: number;
  reiHours: number;
  safeHarvestDate: string; // YYYY-MM-DD
  safeReentryIso: string;
  markets?: MarketClearance;
  restrictedWarning?: string;
  sourceType?: ProductSourceType;
  confirmedByFarmer: boolean;
  /** SHA-256 tamper-evident fingerprint of record payload + creation timestamp */
  integrityHash: string;
  gpsCoords?: string;
  /** Factual precipitation (mm) measured at GPS location in the 3h window after spraying */
  rainMm3h?: number;
  syncStatus: 'synced' | 'pending_sync' | 'local_only';
  inferenceRoute: InferenceRoute;
  createdAt: string;
}

export type HarvestSafetyState = 'SAFE' | 'WAIT' | 'RESTRICTED';

export interface RepeatSprayWarning {
  kind: 'same_active' | 'same_group';
  count14d: number;
  count30d: number;
  label: string;
  detail: string;
}

export interface PlotSafetySummary {
  plot: string;
  crop: string;
  plotAreaHa: number;
  latestRecord: SprayRecord;
  recordCount: number;
  safeHarvestDate: string;
  daysRemaining: number;
  status: HarvestSafetyState;
  reentrySafe: boolean;
  /** Remaining minutes of worker Keep-Out (REI) if still active right now */
  reiMinutesRemaining: number;
  euExportEligible: boolean;
  usEpaEligible: boolean;
  omriOrganicEligible: boolean;
  /** Diary-derived repeat active-ingredient / mode-of-action stacking alert */
  repeatWarning?: RepeatSprayWarning;
  restrictedWarning?: string;
}

export interface CoopSession {
  code: string;
  coopName: string;
  growerName: string;
  farmCode: string;
  joinedAt: string;
}

export interface CoopMemberLot {
  id: string;
  ownerUid?: string;
  growerName: string;
  farmCode: string;
  plot: string;
  crop: string;
  estimatedKg: number;
  lastProduct: string;
  lastSprayDate: string;
  safeHarvestDate: string;
  daysRemaining: number;
  repeatSprays14d?: number;
  status: HarvestSafetyState;
  euExportEligible: boolean;
  usEpaEligible: boolean;
  omriOrganicEligible: boolean;
  integrityHash: string;
  updatedAt?: string;
  isCurrentUser?: boolean;
  isSample?: boolean;
}

export interface BenchmarkCase {
  id: string;
  regionTag: string;
  input: string;
  expectedProductId: string | null;
  expectedCrop: string;
  expectedPlot: string;
  expectedDateOffsetDays: number;
  expectCloudEscalation?: boolean;
  difficulty:
    | 'standard'
    | 'typo'
    | 'regional_brand'
    | 'multilingual'
    | 'relative_date'
    | 'complex_escalate';
}

export interface BenchmarkResult {
  caseId: string;
  regionTag: string;
  input: string;
  difficulty: BenchmarkCase['difficulty'];
  passed: boolean;
  productMatch: boolean;
  cropMatch: boolean;
  plotMatch: boolean;
  dateMatch: boolean;
  parsed: ParsedSprayDraft;
  expectedDate: string;
}
