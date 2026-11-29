export type ProductCategory = 'insecticide' | 'fungicide' | 'herbicide' | 'acaricide';

export type WhoHazardClass = 'Ib' | 'II' | 'III' | 'U';

export type RegionId = 'global_gap' | 'us_epa' | 'west_africa' | 'latam_asia';

export type MarketTarget = 'domestic' | 'eu_export' | 'us_epa' | 'organic_omri';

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
  labelNote: string;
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
  /**
   * queued_offline  → waiting for signal
   * awaiting_review → Cloud Gemini split the note; the grower must confirm each entry
   * resolved        → every entry confirmed or discarded by the grower
   */
  status: 'queued_offline' | 'resolving' | 'awaiting_review' | 'resolved';
  resolvedItems?: ExtractedSprayItem[];
  /** How many entries the grower confirmed and saved from this note. */
  confirmedCount?: number;
  resolvedAt?: string;
  /** Product label photo (JPEG base64) taken with no signal, read once signal returns. */
  labelPhoto?: string;
  /** What reading the label photo found, shown to the grower at review. */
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
  sprayDate: string; // YYYY-MM-DD
  phiDays: number;
  reiHours: number;
  safeHarvestDate: string; // YYYY-MM-DD
  safeReentryIso: string;
  markets?: MarketClearance;
  restrictedWarning?: string;
  confirmedByFarmer: boolean;
  /** SHA-256 tamper-evident fingerprint of record payload + creation timestamp */
  integrityHash: string;
  gpsCoords?: string;
  syncStatus: 'synced' | 'pending_sync' | 'local_only';
  inferenceRoute: InferenceRoute;
  createdAt: string;
}

export type HarvestSafetyState = 'SAFE' | 'WAIT' | 'RESTRICTED';

export interface PlotSafetySummary {
  plot: string;
  crop: string;
  latestRecord: SprayRecord;
  recordCount: number;
  safeHarvestDate: string;
  daysRemaining: number;
  status: HarvestSafetyState;
  reentrySafe: boolean;
  euExportEligible: boolean;
  usEpaEligible: boolean;
  omriOrganicEligible: boolean;
  restrictedWarning?: string;
}

export interface CoopMemberLot {
  id: string;
  growerName: string;
  farmCode: string;
  plot: string;
  crop: string;
  estimatedKg: number;
  lastProduct: string;
  lastSprayDate: string;
  safeHarvestDate: string;
  daysRemaining: number;
  status: HarvestSafetyState;
  euExportEligible: boolean;
  usEpaEligible: boolean;
  omriOrganicEligible: boolean;
  integrityHash: string;
  isCurrentUser?: boolean;
}

export interface BenchmarkCase {
  id: string;
  regionTag: string;
  input: string;
  expectedProductId: string | null;
  expectedCrop: string;
  expectedPlot: string;
  /** Offset in days relative to today (e.g. -1 = yesterday, 0 = today) */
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
