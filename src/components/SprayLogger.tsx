import { useState } from 'react';
import {
  Mic,
  MicOff,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  CloudUpload,
  ShieldAlert,
  Calendar,
  Globe,
  Clock,
  MapPin,
} from 'lucide-react';
import type {
  ParsedSprayDraft,
  ProductEntry,
  QueuedEscalationItem,
  RegionPack,
  SprayRecord,
} from '../types';
import { parseSprayEntryHybrid } from '../services/hybridAi';
import { computeRecordIntegrityHash } from '../services/telemetry';
import {
  computeSafetyIntervals,
  formatDisplayDate,
  formatIsoDate,
} from '../engine/safetyMath';
import { RouteBadge } from './RouteBadge';

interface Props {
  products: ProductEntry[];
  region: RegionPack;
  isOnline: boolean;
  onSaveRecord: (record: SprayRecord) => Promise<void>;
  onQueueOfflineEscalation: (item: QueuedEscalationItem) => void;
}

export function SprayLogger({
  products,
  region,
  isOnline,
  onSaveRecord,
  onQueueOfflineEscalation,
}: Props) {
  const [input, setInput] = useState('');
  const [parsing, setParsing] = useState(false);
  const [listening, setListening] = useState(false);
  const [draft, setDraft] = useState<ParsedSprayDraft | null>(null);

  const [selectedProductId, setSelectedProductId] = useState('');
  const [crop, setCrop] = useState('');
  const [plot, setPlot] = useState('');
  const [sprayDate, setSprayDate] = useState(formatIsoDate(new Date()));
  const [gpsCoords, setGpsCoords] = useState<string | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);

  async function runParse(textToParse: string, forceCloud = false) {
    if (!textToParse.trim()) return;
    setParsing(true);
    setQueuedNotice(null);
    try {
      const parsed = await parseSprayEntryHybrid(textToParse.trim(), products, {
        forceCloud,
      });
      setDraft(parsed);
      setSelectedProductId(parsed.matchedProductId ?? '');
      setCrop(parsed.crop === 'unknown' ? '' : parsed.crop);
      setPlot(parsed.plot);
      setSprayDate(parsed.sprayDate);
    } finally {
      setParsing(false);
    }
  }

  function handleCaptureGps() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsCoords(`${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}`);
      },
      () => {
        // Ignore denied permission
      },
      { timeout: 5000 }
    );
  }

  function handleVoiceInput() {
    const SpeechRecognitionCtor =
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
      (window as unknown as Record<string, unknown>).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      alert('Voice dictation is not supported in this browser. Please type your spray note.');
      return;
    }

    const recognition = new (SpeechRecognitionCtor as new () => {
      lang: string;
      interimResults: boolean;
      onstart: () => void;
      onend: () => void;
      onerror: () => void;
      onresult: (event: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void;
      start: () => void;
    })();

    recognition.lang = region.speechLang;
    recognition.interimResults = false;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onerror = () => setListening(false);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setInput(transcript);
      }
    };
    recognition.start();
  }

  function handleQueueForOnlineAudit() {
    if (!draft) return;
    const item: QueuedEscalationItem = {
      id: `esc-${Date.now()}`,
      rawInput: draft.rawInput,
      createdAt: new Date().toISOString(),
      provisionalDraft: draft,
      status: 'queued_offline',
    };
    onQueueOfflineEscalation(item);
    setQueuedNotice(
      'Queued for Cloud Gemini audit. When signal returns it will be split into separate entries for you to review and confirm.'
    );
  }

  const matchedProduct = products.find((p) => p.id === selectedProductId) ?? null;
  const safetyPreview =
    matchedProduct && crop.trim() && sprayDate
      ? computeSafetyIntervals(matchedProduct, crop, sprayDate)
      : null;

  async function handleConfirmSave() {
    if (!matchedProduct || !crop.trim() || !plot.trim() || !sprayDate || !safetyPreview) {
      return;
    }
    setSaving(true);
    try {
      const createdAt = new Date().toISOString();
      const integrityHash = await computeRecordIntegrityHash({
        productId: matchedProduct.id,
        crop: crop.trim().toLowerCase(),
        plot: plot.trim(),
        sprayDate,
        safeHarvestDate: safetyPreview.safeHarvestDate,
        createdAt,
      });

      const primaryRecord: SprayRecord = {
        id: `spray-${Date.now()}`,
        rawInput: draft?.rawInput || input,
        productId: matchedProduct.id,
        productName: `${matchedProduct.commonBrands[0]} (${matchedProduct.id})`,
        activeIngredient: matchedProduct.activeIngredient,
        crop: crop.trim().toLowerCase(),
        plot: plot.trim(),
        sprayDate,
        phiDays: safetyPreview.phiDays,
        reiHours: safetyPreview.reiHours,
        safeHarvestDate: safetyPreview.safeHarvestDate,
        safeReentryIso: safetyPreview.safeReentryIso,
        markets: matchedProduct.markets,
        restrictedWarning: matchedProduct.restrictedWarning,
        confirmedByFarmer: true,
        integrityHash,
        gpsCoords,
        syncStatus: isOnline ? 'synced' : 'pending_sync',
        inferenceRoute: draft?.telemetry.route ?? 'DETERMINISTIC_FALLBACK',
        createdAt,
      };
      await onSaveRecord(primaryRecord);

      // Also persist any split tank-mix / multi-plot items confirmed in the draft
      if (draft?.additionalItems?.length) {
        for (let i = 0; i < draft.additionalItems.length; i++) {
          const extra = draft.additionalItems[i];
          const extraProd = products.find((p) => p.id === extra.matchedProductId);
          if (!extraProd) continue;
          const extraCrop = extra.crop !== 'unknown' ? extra.crop : crop.trim().toLowerCase();
          const extraMath = computeSafetyIntervals(extraProd, extraCrop, extra.sprayDate);
          const extraHash = await computeRecordIntegrityHash({
            productId: extraProd.id,
            crop: extraCrop,
            plot: extra.plot,
            sprayDate: extra.sprayDate,
            safeHarvestDate: extraMath.safeHarvestDate,
            createdAt,
          });
          await onSaveRecord({
            id: `spray-${Date.now()}-${i + 1}`,
            rawInput: draft.rawInput,
            productId: extraProd.id,
            productName: `${extraProd.commonBrands[0]} (${extraProd.id})`,
            activeIngredient: extraProd.activeIngredient,
            crop: extraCrop,
            plot: extra.plot,
            sprayDate: extra.sprayDate,
            phiDays: extraMath.phiDays,
            reiHours: extraMath.reiHours,
            safeHarvestDate: extraMath.safeHarvestDate,
            safeReentryIso: extraMath.safeReentryIso,
            markets: extraProd.markets,
            restrictedWarning: extraProd.restrictedWarning,
            confirmedByFarmer: true,
            integrityHash: extraHash,
            gpsCoords,
            syncStatus: isOnline ? 'synced' : 'pending_sync',
            inferenceRoute: draft.telemetry.route,
            createdAt,
          });
        }
      }

      setInput('');
      setDraft(null);
      setSelectedProductId('');
      setCrop('');
      setPlot('');
      setGpsCoords(undefined);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card logger-card">
      <div className="card-header">
        <div>
          <h2>Log a Field Spray Application</h2>
          <p className="muted">
            Speak or type in English, Spanish, French, or regional slang—even offline. AI extracts structured fields; deterministic code computes PHI, REI &amp; MRL eligibility.
          </p>
        </div>
        <span className="region-pack-tag" title={region.regulatoryNote}>
          <Globe size={13} />
          {region.shortBadge}
        </span>
      </div>

      <div className="input-row">
        <textarea
          rows={2}
          className="spray-textarea"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`e.g. "${region.examplePrompts[0]}"`}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void runParse(input);
            }
          }}
        />
        <div className="input-actions">
          <button
            type="button"
            className={`btn btn-icon ${listening ? 'btn-recording' : 'btn-secondary'}`}
            onClick={handleVoiceInput}
            title={`Speak spray log (${region.speechLang})`}
          >
            {listening ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={parsing || !input.trim()}
            onClick={() => void runParse(input)}
          >
            <Sparkles size={16} />
            {parsing ? 'Parsing...' : 'Parse Entry'}
          </button>
        </div>
      </div>

      <div className="example-chips">
        <span className="chips-label">Try ({region.shortBadge}):</span>
        {region.examplePrompts.map((ex) => (
          <button
            key={ex}
            type="button"
            className="chip"
            onClick={() => {
              setInput(ex);
              void runParse(ex);
            }}
          >
            {ex}
          </button>
        ))}
      </div>

      {queuedNotice && (
        <div className="alert alert-amber" style={{ marginTop: '0.85rem' }}>
          <Clock size={16} />
          <div className="alert-body">{queuedNotice}</div>
        </div>
      )}

      {draft && (
        <div className="confirm-panel">
          <div className="confirm-header">
            <div className="confirm-title">
              <CheckCircle2 size={18} className="text-green" />
              <strong>Confirm Extracted Record</strong>
              {draft.detectedLanguage && draft.detectedLanguage !== 'en' && (
                <span className="diff-tag">Lang: {draft.detectedLanguage.toUpperCase()}</span>
              )}
              <span className="muted-sm">(SHA-256 signed on confirmation)</span>
            </div>
            <RouteBadge route={draft.telemetry.route} latencyMs={draft.telemetry.latencyMs} />
          </div>

          <p className="telemetry-note">{draft.telemetry.reason}</p>

          {draft.needsCloudEscalation && (
            <div className="alert alert-amber">
              <AlertTriangle size={16} />
              <div className="alert-body">
                <strong>Complex / Ambiguous Note Detected:</strong>{' '}
                {draft.ambiguityNote || 'Low confidence or multiple products detected.'}
              </div>
              {isOnline ? (
                <button
                  type="button"
                  className="btn btn-sm btn-cloud"
                  disabled={parsing}
                  onClick={() => void runParse(draft.rawInput, true)}
                >
                  <CloudUpload size={14} />
                  Escalate to Cloud Gemini
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-sm btn-secondary"
                  onClick={handleQueueForOnlineAudit}
                >
                  <Clock size={14} />
                  Queue Auto-Audit When Online
                </button>
              )}
            </div>
          )}

          {draft.additionalItems && draft.additionalItems.length > 0 && (
            <div className="split-items-box">
              <strong>
                Tank-Mix / Multi-Entry Split (+{draft.additionalItems.length} additional application
                {draft.additionalItems.length > 1 ? 's' : ''} will also be logged):
              </strong>
              <ul>
                {draft.additionalItems.map((it, idx) => (
                  <li key={idx}>
                    {it.productText} ({it.matchedProductId ?? 'unmatched'}) → {it.crop} @ {it.plot} ({it.sprayDate})
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="form-grid">
            <label className="field">
              <span>Product (Verified Active Ingredient Table)</span>
              <select
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
              >
                <option value="">-- Select verified product --</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.commonBrands.slice(0, 2).join(' / ')} — {p.activeIngredient} (PHI: {p.defaultPhiDays}d)
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>Crop</span>
              <input
                type="text"
                value={crop}
                onChange={(e) => setCrop(e.target.value)}
                placeholder="e.g. tomato, grape, strawberry"
              />
            </label>

            <label className="field">
              <span>Block / Plot / Greenhouse</span>
              <input
                type="text"
                value={plot}
                onChange={(e) => setPlot(e.target.value)}
                placeholder="e.g. North Block, Vineyard B"
              />
            </label>

            <label className="field">
              <span>Spray Date</span>
              <input
                type="date"
                value={sprayDate}
                onChange={(e) => setSprayDate(e.target.value)}
              />
            </label>
          </div>

          {matchedProduct?.restrictedWarning && (
            <div className="alert alert-red">
              <ShieldAlert size={18} />
              <div>
                <strong>Global MRL &amp; Regulatory Alert:</strong> {matchedProduct.restrictedWarning}
              </div>
            </div>
          )}

          {safetyPreview && matchedProduct && (
            <div className="safety-preview">
              <div className="preview-metric">
                <span className="metric-label">Pre-Harvest Interval (PHI)</span>
                <strong>{safetyPreview.phiDays} days</strong>
              </div>
              <div className="preview-metric">
                <span className="metric-label">Worker Re-Entry (REI)</span>
                <strong>{safetyPreview.reiHours} hours</strong>
              </div>
              <div className="preview-metric">
                <span className="metric-label">EU / US Export MRL</span>
                <strong>
                  {matchedProduct.markets.euExportAllowed ? 'EU OK' : 'EU Hold'} •{' '}
                  {matchedProduct.markets.usEpaAllowed ? 'US OK' : 'US Hold'}
                </strong>
              </div>
              <div className="preview-metric highlight">
                <span className="metric-label">
                  <Calendar size={13} /> Safe to Harvest From
                </span>
                <strong>{formatDisplayDate(safetyPreview.safeHarvestDate)}</strong>
              </div>
            </div>
          )}

          <div className="confirm-footer">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCaptureGps}
              title="Attach offline GPS field coordinates"
            >
              <MapPin size={14} />
              {gpsCoords ? `GPS: ${gpsCoords}` : 'Pin Field GPS'}
            </button>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setDraft(null)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={saving || !matchedProduct || !crop.trim() || !plot.trim()}
              onClick={() => void handleConfirmSave()}
            >
              <CheckCircle2 size={16} />
              {saving
                ? 'Signing & Saving...'
                : draft.additionalItems?.length
                  ? `Confirm & Save ${1 + draft.additionalItems.length} Entries`
                  : 'Confirm & Sign Record'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
