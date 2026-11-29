import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Cpu,
  Cloud,
  ShieldCheck,
  Download,
  Moon,
  Sun,
  Loader2,
} from 'lucide-react';
import type { InferenceRoute, ProductEntry } from '../types';
import { parseNoteWithRules } from '../engine/extraction';
import { parseSprayEntryHybrid } from '../services/hybridAi';
import {
  computeSafetyIntervals,
  diffDaysIso,
  formatDisplayDate,
  formatIsoDate,
} from '../engine/safetyMath';
import { cropCode } from '../data/crops';
import { BrandMark } from './BrandMark';
import { RouteBadge } from './RouteBadge';

interface SpecimenPreset {
  id: string;
  label: string;
  note: string;
}

const SPECIMEN_PRESETS: SpecimenPreset[] = [
  {
    id: 'typo',
    label: 'English typo',
    note: 'sprayed karatte zeon on north block tomato yesterday',
  },
  {
    id: 'es',
    label: 'Español',
    note: 'apliqué entrust en viñedo b uva hace 8 días',
  },
  {
    id: 'ban',
    label: 'EU/US export hold',
    note: 'put ddvp on lot 3 beans 4 days ago',
  },
  {
    id: 'unknown',
    label: 'Unlisted brand (refusal)',
    note: 'sprayed cypercot 25 on back plot cabbage yesterday',
  },
];

interface SpecimenState {
  productText: string;
  matchedProductId: string | null;
  crop: string;
  plot: string;
  sprayDate: string;
  route: InferenceRoute;
  latencyMs: number;
}

function buildInitialSpecimen(note: string, products: ProductEntry[]): SpecimenState {
  const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
  const r = parseNoteWithRules(note, products, new Date());
  const elapsed =
    typeof performance !== 'undefined' ? Math.max(1, Math.round(performance.now() - t0)) : 1;
  return {
    productText: r.productText,
    matchedProductId: r.matchedProductId,
    crop: r.crop,
    plot: r.plot,
    sprayDate: r.sprayDate,
    route: 'DETERMINISTIC_FALLBACK',
    latencyMs: elapsed,
  };
}

export interface FieldCoverProps {
  products: ProductEntry[];
  canReturnToLedger: boolean;
  isOnline: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  engineLabel: string;
  engineKind: 'nano' | 'cloud' | 'rules';
  canDownloadNano: boolean;
  downloadingNano: boolean;
  nanoProgress: number | null;
  onDownloadNano: () => void;
  onOpenDemoFarm: () => void;
  onOpenBlankLedger: () => void;
  onReturnToLedger: () => void;
  onJumpToTab: (tab: 'log' | 'coop' | 'lab') => void;
}

export function FieldCover({
  products,
  canReturnToLedger,
  isOnline,
  theme,
  onToggleTheme,
  engineLabel,
  engineKind,
  canDownloadNano,
  downloadingNano,
  nanoProgress,
  onDownloadNano,
  onOpenDemoFarm,
  onOpenBlankLedger,
  onReturnToLedger,
  onJumpToTab,
}: FieldCoverProps) {
  const [noteInput, setNoteInput] = useState(SPECIMEN_PRESETS[0].note);
  const [activePresetId, setActivePresetId] = useState<string>(SPECIMEN_PRESETS[0].id);
  const [runningAi, setRunningAi] = useState(false);
  const [specimen, setSpecimen] = useState<SpecimenState>(() =>
    buildInitialSpecimen(SPECIMEN_PRESETS[0].note, products)
  );

  const todayIso = formatIsoDate(new Date());

  const matchedProduct = useMemo(
    () =>
      specimen.matchedProductId
        ? products.find((p) => p.id === specimen.matchedProductId) ?? null
        : null,
    [specimen.matchedProductId, products]
  );

  const computed = useMemo(() => {
    if (!matchedProduct) return null;
    const math = computeSafetyIntervals(matchedProduct, specimen.crop, specimen.sprayDate);
    const daysRemaining = Math.max(0, diffDaysIso(math.safeHarvestDate, todayIso));
    const hasExportHold =
      !matchedProduct.markets.euExportAllowed || !matchedProduct.markets.usEpaAllowed;
    const pct =
      daysRemaining === 0
        ? 100
        : math.phiDays > 0
          ? Math.max(8, Math.min(94, Math.round(((math.phiDays - daysRemaining) / math.phiDays) * 100)))
          : 100;
    const tone: 'safe' | 'wait' | 'restricted' = hasExportHold
      ? 'restricted'
      : daysRemaining > 0
        ? 'wait'
        : 'safe';
    return { math, daysRemaining, hasExportHold, pct, tone };
  }, [matchedProduct, specimen.crop, specimen.sprayDate, todayIso]);

  async function runLiveSpecimen(raw: string, presetId = 'custom') {
    const trimmed = raw.trim();
    if (!trimmed) return;
    setNoteInput(raw);
    setActivePresetId(presetId);
    setRunningAi(true);
    try {
      const parsed = await parseSprayEntryHybrid(trimmed, products);
      setSpecimen({
        productText: parsed.productText,
        matchedProductId: parsed.matchedProductId,
        crop: parsed.crop,
        plot: parsed.plot,
        sprayDate: parsed.sprayDate,
        route: parsed.telemetry.route,
        latencyMs: parsed.telemetry.latencyMs,
      });
    } finally {
      setRunningAi(false);
    }
  }

  const EngineIcon =
    engineKind === 'nano' ? Cpu : engineKind === 'cloud' ? Cloud : ShieldCheck;

  return (
    <div className="cover-shell">
      <header className="cover-topbar">
        <div className="cover-brand">
          <BrandMark />
          <span className="brand-name">Haven</span>
          <span className="cover-bulletin">FIELD COMPLIANCE LEDGER · REV 2026</span>
        </div>

        <div className="cover-topbar-actions">
          <span
            className={`status-chip ${isOnline ? 'is-online' : 'is-offline'}`}
            role="status"
          >
            <span className="status-dot" />
            {isOnline ? 'Online' : 'Offline'}
          </span>

          {canDownloadNano ? (
            <button
              type="button"
              className="status-chip engine-download"
              disabled={downloadingNano}
              onClick={onDownloadNano}
              title="Download Chrome's built-in Gemini Nano for local offline parsing"
            >
              <Download size={13} />
              <span>
                {downloadingNano
                  ? `Nano${nanoProgress !== null ? ` ${nanoProgress}%` : '…'}`
                  : 'Get on-device AI'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className={`status-chip engine-${engineKind}`}
              onClick={() => onJumpToTab('lab')}
              title="Inspect Hybrid AI routing & benchmark harness"
            >
              <EngineIcon size={13} />
              <span className="chip-label-long">{engineLabel}</span>
              <span className="chip-label-short">
                {engineKind === 'nano' ? 'On-device' : engineKind === 'cloud' ? 'Cloud' : 'Rules'}
              </span>
            </button>
          )}

          <button
            type="button"
            className="status-chip"
            onClick={onToggleTheme}
            title={theme === 'light' ? 'Switch to dark slate theme' : 'Switch to archival paper theme'}
            aria-label="Toggle color theme"
          >
            {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
          </button>

          {canReturnToLedger && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onReturnToLedger}
            >
              Return to ledger <ArrowRight size={14} />
            </button>
          )}
        </div>
      </header>

      <main className="cover-main">
        <div className="cover-grid">
          {/* Left Column: Editorial Statement & Architectural Index */}
          <section className="cover-statement">
            <div className="cover-kicker">
              DEAD-ZONE SPRAY DIARY · PRE-HARVEST INTERVALS · EXPORT MRL GATE
            </div>

            <h1 className="cover-headline">
              AI reads the field note. Label math sets the harvest lock.
            </h1>

            <p className="cover-lead">
              Every pesticide application starts two legal clocks: when workers may re-enter the
              block (<strong>REI</strong>) and when produce is safe to pick and ship (
              <strong>PHI &amp; MRL</strong>). Haven runs in cellular dead zones—using on-device{' '}
              <strong>Gemini Nano</strong> and <strong>Firebase AI Logic</strong> strictly to
              transcribe hurried notes and bottle labels, while deterministic code computes every
              safe date from cited EPA, EFSA, and IRAC/FRAC tables.
            </p>

            <div className="cover-cta-row">
              <button
                type="button"
                className="btn btn-primary btn-lg"
                onClick={onOpenDemoFarm}
              >
                Open demo farm <ArrowRight size={16} />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={onOpenBlankLedger}
              >
                Start blank ledger
              </button>
            </div>

            <div className="cover-jump-links">
              <span className="muted">Or go directly to:</span>
              <button type="button" className="text-link-btn" onClick={() => onJumpToTab('log')}>
                Log a spray / scan bottle
              </button>
              <span className="mk-sep" aria-hidden="true">·</span>
              <button type="button" className="text-link-btn" onClick={() => onJumpToTab('coop')}>
                Join live Co-op gate
              </button>
              <span className="mk-sep" aria-hidden="true">·</span>
              <button type="button" className="text-link-btn" onClick={() => onJumpToTab('lab')}>
                Hybrid AI benchmark lab
              </button>
            </div>

            <dl className="cover-index">
              <div className="cover-index-row">
                <dt>01 · INPUT</dt>
                <dd>
                  <strong>Three-tier hybrid routing.</strong> Chrome Gemini Nano (
                  <code>PREFER_ON_DEVICE</code>, 0 B network) parses voice and text notes across
                  English, Spanish, French, and Portuguese; Cloud Gemini (
                  <code>ONLY_IN_CLOUD</code>) splits tank mixes and reads container photos; offline
                  rules backstop budget phones with zero signal.
                </dd>
              </div>
              <div className="cover-index-row">
                <dt>02 · SAFETY</dt>
                <dd>
                  <strong>Records only—never recommends chemicals or doses.</strong> Waiting periods,
                  worker re-entry windows, and 14-day IRAC/FRAC stacking alerts come from
                  deterministic TypeScript over 32 cited product labels. Unlisted brands are refused
                  until confirmed from the physical bottle.
                </dd>
              </div>
              <div className="cover-index-row">
                <dt>03 · PROOF</dt>
                <dd>
                  <strong>Packhouse gate &amp; crate QR passports.</strong> Cooperatives screen
                  member lots live via a 6-character Firestore room code and print ISO QR crate
                  labels verifiable at <code>/verify/&#123;id&#125;</code> with a SHA-256 record
                  chain.
                </dd>
              </div>
            </dl>
          </section>

          {/* Right Column: Live Interactive Specimen Sheet */}
          <aside className="specimen-sheet" aria-label="Interactive hybrid parser specimen">
            <div className="specimen-head">
              <span className="specimen-title">LIVE SPECIMEN · PARSE &amp; COMPUTE</span>
              <RouteBadge route={specimen.route} latencyMs={specimen.latencyMs} />
            </div>

            <form
              className="specimen-form"
              onSubmit={(e) => {
                e.preventDefault();
                void runLiveSpecimen(noteInput, 'custom');
              }}
            >
              <label htmlFor="cover-specimen-input" className="specimen-label">
                FIELD NOTE (MULTILINGUAL, SLANG, OR HURRIED TYPOS)
              </label>
              <div className="specimen-input-row">
                <input
                  id="cover-specimen-input"
                  className="input"
                  type="text"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder="e.g. sprayed karate on north block tomato yesterday"
                />
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={runningAi || !noteInput.trim()}
                >
                  {runningAi ? <Loader2 size={15} className="spin" /> : 'Parse'}
                </button>
              </div>

              <div className="specimen-presets">
                <span className="muted">Try:</span>
                {SPECIMEN_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`specimen-preset-btn ${activePresetId === p.id ? 'is-active' : ''}`}
                    onClick={() => void runLiveSpecimen(p.note, p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </form>

            {matchedProduct && computed ? (
              <div className={`spec-card specimen-card is-${computed.tone}`}>
                <div className="spec-head">
                  <div className="spec-id">
                    <div className="spec-code-row">
                      <span className="spec-crop-code">{cropCode(specimen.crop)}</span>
                      <span className="spec-meta-inline">
                        {specimen.crop === 'unknown' ? 'Unspecified crop' : specimen.crop}
                      </span>
                    </div>
                    <div className="spec-plot-name">{specimen.plot}</div>
                  </div>

                  <div className="spec-readout">
                    {computed.daysRemaining > 0 ? (
                      <>
                        <span className={`spec-num is-${computed.tone}`}>
                          {computed.daysRemaining}d
                        </span>
                        <span className="spec-unit">LOCKED</span>
                      </>
                    ) : computed.hasExportHold ? (
                      <>
                        <span className="spec-num is-restricted">HOLD</span>
                        <span className="spec-unit">EXPORT MRL</span>
                      </>
                    ) : (
                      <>
                        <span className="spec-num is-safe">CLEAR</span>
                        <span className="spec-unit">READY TODAY</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="spec-bar" aria-hidden="true">
                  <div className="spec-bar-fill" style={{ width: `${computed.pct}%` }} />
                </div>

                <dl className="spec-dl">
                  <div>
                    <dt>Safe harvest</dt>
                    <dd>
                      {computed.daysRemaining > 0
                        ? `From ${formatDisplayDate(computed.math.safeHarvestDate)}`
                        : `Ended ${formatDisplayDate(computed.math.safeHarvestDate)}`}
                    </dd>
                  </div>
                  <div>
                    <dt>Label wait</dt>
                    <dd>
                      PHI {computed.math.phiDays}d · REI {computed.math.reiHours}h
                    </dd>
                  </div>
                  <div>
                    <dt>Matched active</dt>
                    <dd>
                      {matchedProduct.commonBrands[0]} · {matchedProduct.activeIngredient}
                    </dd>
                  </div>
                  <div>
                    <dt>Spray date</dt>
                    <dd>{formatDisplayDate(specimen.sprayDate)}</dd>
                  </div>
                  <div className="spec-dl-wide">
                    <dt>Market gate</dt>
                    <dd className="spec-markets">
                      <span
                        className={matchedProduct.markets.euExportAllowed ? 'mk-ok' : 'mk-hold'}
                      >
                        {matchedProduct.markets.euExportAllowed ? 'EU OK' : 'EU HOLD'}
                      </span>
                      <span className="mk-sep">·</span>
                      <span className={matchedProduct.markets.usEpaAllowed ? 'mk-ok' : 'mk-hold'}>
                        {matchedProduct.markets.usEpaAllowed ? 'US OK' : 'US HOLD'}
                      </span>
                      {matchedProduct.markets.omriOrganic && (
                        <>
                          <span className="mk-sep">·</span>
                          <span className="mk-ok">ORGANIC</span>
                        </>
                      )}
                    </dd>
                  </div>
                </dl>

                <div className="spec-notes">
                  {matchedProduct.labelCitation && (
                    <div className="spec-note">
                      <strong>Source:</strong> {matchedProduct.labelCitation}
                      {matchedProduct.chemicalGroup ? ` (${matchedProduct.chemicalGroup})` : ''}
                    </div>
                  )}
                  {matchedProduct.restrictedWarning && (
                    <div className="spec-note is-alert">{matchedProduct.restrictedWarning}</div>
                  )}
                </div>
              </div>
            ) : (
              <div className="specimen-refusal" role="status">
                <div className="specimen-refusal-head">
                  UNLISTED PRODUCT — SAFE HARVEST DATE REFUSED
                </div>
                <p>
                  Extracted plot <strong>{specimen.plot}</strong> and crop{' '}
                  <strong>{specimen.crop}</strong> ({formatDisplayDate(specimen.sprayDate)}), but
                  the product in <code>&ldquo;{noteInput.trim()}&rdquo;</code> is not in the
                  32-product cited label table.
                </p>
                <p className="muted">
                  Haven refuses to invent waiting days. Inside the ledger, you either photograph and
                  confirm the PHI printed on your physical bottle (saved to your private{' '}
                  <strong>Farm Shelf</strong>) or hold the lot from automated export clearance.
                </p>
              </div>
            )}

            <div className="specimen-foot">
              <span>Deterministic TypeScript math · Grower confirmation required</span>
              <button
                type="button"
                className="text-link-btn"
                onClick={() => onJumpToTab('log')}
              >
                Open full logger →
              </button>
            </div>
          </aside>
        </div>
      </main>

      <footer className="cover-colophon">
        <span>RECORDS ONLY · NEVER RECOMMENDS PESTICIDES OR DOSAGES · APACHE-2.0</span>
        <span>FIREBASE AI LOGIC · CHROME GEMINI NANO · FIRESTORE OFFLINE · APP CHECK</span>
      </footer>
    </div>
  );
}
