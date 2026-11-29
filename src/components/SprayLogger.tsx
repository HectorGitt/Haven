import { useRef, useState } from 'react';
import {
  Mic,
  Square,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  CloudUpload,
  ShieldAlert,
  CalendarCheck,
  Clock,
  MapPin,
  Languages,
  X,
  Camera,
  ScanLine,
} from 'lucide-react';
import type {
  ParsedSprayDraft,
  ProductEntry,
  QueuedEscalationItem,
  RegionPack,
  SprayRecord,
} from '../types';
import { parseSprayEntryHybrid } from '../services/hybridAi';
import {
  readProductLabel,
  readProductLabelBase64,
  toJpegBase64,
  type LabelScanResult,
} from '../services/labelReader';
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
  queuedCount: number;
  onSaveRecord: (record: SprayRecord) => Promise<void>;
  onSaved: () => void;
  onQueueOfflineEscalation: (item: QueuedEscalationItem) => void;
}

const LANGUAGE_NAMES: Record<string, string> = {
  es: 'Spanish',
  fr: 'French',
  pt: 'Portuguese',
  pcm: 'Pidgin',
  hi: 'Hindi',
  sw: 'Swahili',
  yo: 'Yoruba',
  ha: 'Hausa',
};

export function SprayLogger({
  products,
  region,
  isOnline,
  queuedCount,
  onSaveRecord,
  onSaved,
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
  const [scanning, setScanning] = useState(false);
  const [labelScan, setLabelScan] = useState<LabelScanResult | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  /** A label photo taken with no signal, kept to be read when signal returns. */
  const [pendingPhoto, setPendingPhoto] = useState<string | null>(null);
  const labelProductId = labelScan?.match.status === 'matched' ? labelScan.match.product.id : null;

  async function handleLabelPhoto(file: File | undefined) {
    if (!file) return;
    setScanning(true);
    setLabelScan(null);
    setPendingPhoto(null);
    try {
      let photo: string;
      try {
        photo = await toJpegBase64(file);
      } catch {
        setLabelScan(await readProductLabel(file, products)); // reports the unreadable photo
        return;
      }
      const result = await readProductLabelBase64(photo, products);
      if (result.error && !navigator.onLine) {
        // No signal and no on-device model that reads images: keep the photo for later.
        setPendingPhoto(photo);
        return;
      }
      setLabelScan(result);
      if (result.match.status === 'matched') {
        const p = result.match.product;
        if (draft) {
          // A photo of the bottle beats a product guessed from words.
          setSelectedProductId(p.id);
        } else if (!input.trim()) {
          setInput(`Sprayed ${result.reading.brandName || p.commonBrands[0]} on `);
          requestAnimationFrame(() => noteRef.current?.focus());
        }
      }
    } finally {
      setScanning(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  async function runParse(textToParse: string, forceCloud = false) {
    if (!textToParse.trim()) return;
    setParsing(true);
    setQueuedNotice(null);
    try {
      const parsed = await parseSprayEntryHybrid(textToParse.trim(), products, {
        forceCloud,
      });
      setDraft(parsed);
      setSelectedProductId(labelProductId ?? parsed.matchedProductId ?? '');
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
        // Append, so a note started from a label photo keeps the product.
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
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
      labelPhoto: pendingPhoto ?? undefined,
    };
    onQueueOfflineEscalation(item);
    setQueuedNotice(
      pendingPhoto
        ? 'Saved for later, with the label photo. When you have signal, Cloud Gemini will read the label and the note for you to check and confirm.'
        : 'Saved for later. When you have signal, Cloud Gemini will split this note into separate entries for you to check and confirm.'
    );
    setPendingPhoto(null);
    setDraft(null);
    setInput('');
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
      setLabelScan(null);
      setPendingPhoto(null);
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  const langName = draft?.detectedLanguage && draft.detectedLanguage !== 'en'
    ? LANGUAGE_NAMES[draft.detectedLanguage] ?? draft.detectedLanguage.toUpperCase()
    : null;
  const entryCount = 1 + (draft?.additionalItems?.length ?? 0);

  return (
    <div className="log-layout">
      <section className="card">
        <div className="composer">
          <div className="composer-box">
            <label htmlFor="spray-note" className="sr-only">
              What did you spray?
            </label>
            <textarea
              ref={noteRef}
              id="spray-note"
              rows={3}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`What did you spray? e.g. "${region.examplePrompts[0]}"`}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void runParse(input);
                }
              }}
            />
            <div className="composer-bar">
              <button
                type="button"
                className={`mic-btn ${listening ? 'is-recording' : ''}`}
                onClick={handleVoiceInput}
                title={listening ? 'Listening…' : `Speak your note (${region.speechLang})`}
                aria-label={listening ? 'Listening' : 'Speak your note'}
              >
                {listening ? <Square size={16} /> : <Mic size={18} />}
              </button>
              <button
                type="button"
                className={`mic-btn ${scanning ? 'is-busy' : ''}`}
                onClick={() => fileRef.current?.click()}
                disabled={scanning}
                title="Photograph the product label"
                aria-label="Photograph the product label"
              >
                {scanning ? <ScanLine size={18} /> : <Camera size={18} />}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                capture="environment"
                hidden
                onChange={(e) => void handleLabelPhoto(e.target.files?.[0])}
              />
              <span className="composer-hint">
                {scanning
                  ? 'Reading the label…'
                  : listening
                    ? 'Listening… speak naturally.'
                    : 'Any language or slang, or snap the label. Press Enter to read it.'}
              </span>
              <button
                type="button"
                className="btn btn-primary"
                disabled={parsing || !input.trim()}
                onClick={() => void runParse(input)}
              >
                <Sparkles size={16} />
                {parsing ? 'Reading…' : 'Read note'}
              </button>
            </div>
          </div>

          <div>
            <p className="eyebrow" style={{ marginBottom: 8 }}>
              Try an example · {region.shortBadge}
            </p>
            <div className="chips">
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
          </div>

          {labelScan && <LabelScanCard scan={labelScan} onDismiss={() => setLabelScan(null)} />}

          {pendingPhoto && (
            <div className="alert alert-info" role="status">
              <Clock size={18} />
              <div className="alert-body">
                <span>
                  <strong>Label photo kept.</strong> With no signal Haven can't read it yet. Add the
                  crop, plot and when, then save the note for later: the label is read as soon as
                  you have signal.
                </span>
              </div>
              <button type="button" className="icon-btn" onClick={() => setPendingPhoto(null)} aria-label="Discard photo">
                <X size={16} />
              </button>
            </div>
          )}

          {queuedNotice && (
            <div className="notice" role="status">
              <Clock size={18} />
              <span>{queuedNotice}</span>
            </div>
          )}

          {draft && (
            <div className="draft">
              <div className="draft-head">
                <div>
                  <h3>Check the details</h3>
                  <p>
                    Fix anything that is wrong. Nothing is saved until you confirm.
                  </p>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {langName && (
                    <span className="badge badge-neutral">
                      <Languages size={12} /> Read from {langName}
                    </span>
                  )}
                  <RouteBadge route={draft.telemetry.route} latencyMs={draft.telemetry.latencyMs} compact />
                </div>
              </div>

              {draft.needsCloudEscalation && (
                <div className="alert alert-warn">
                  <AlertTriangle size={18} />
                  <div className="alert-body">
                    <span>
                      <strong>This note needs a closer look.</strong>{' '}
                      {draft.ambiguityNote || 'It mentions several products or is unclear.'}
                    </span>
                    <div>
                      {isOnline ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-cloud"
                          disabled={parsing}
                          onClick={() => void runParse(draft.rawInput, true)}
                        >
                          <CloudUpload size={14} />
                          {parsing ? 'Asking Cloud Gemini…' : 'Ask Cloud Gemini to split it'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={handleQueueForOnlineAudit}
                        >
                          <Clock size={14} />
                          Save it and check when I have signal
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {!draft.needsCloudEscalation && pendingPhoto && !isOnline && (
                <div className="alert alert-info">
                  <Clock size={18} />
                  <div className="alert-body">
                    <span>
                      <strong>Your label photo is still waiting.</strong> Save the note with it and
                      the label will confirm the product when you have signal. Or confirm below to
                      save now without the photo.
                    </span>
                    <div>
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={handleQueueForOnlineAudit}
                      >
                        <Clock size={14} />
                        Save with the photo, check when I have signal
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="draft-grid">
                <label className="field">
                  <span>Product</span>
                  <select
                    className="select"
                    value={selectedProductId}
                    onChange={(e) => setSelectedProductId(e.target.value)}
                  >
                    <option value="">Choose from the label table…</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.commonBrands.slice(0, 2).join(' / ')} ({p.activeIngredient})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>Crop</span>
                  <input
                    className="input"
                    type="text"
                    value={crop}
                    onChange={(e) => setCrop(e.target.value)}
                    placeholder="tomato, grape, beans…"
                  />
                </label>
                <label className="field">
                  <span>Plot</span>
                  <input
                    className="input"
                    type="text"
                    value={plot}
                    onChange={(e) => setPlot(e.target.value)}
                    placeholder="North Block, Greenhouse 2…"
                  />
                </label>
                <label className="field">
                  <span>Sprayed on</span>
                  <input
                    className="input"
                    type="date"
                    value={sprayDate}
                    max={formatIsoDate(new Date())}
                    onChange={(e) => setSprayDate(e.target.value)}
                  />
                </label>
              </div>

              {draft.additionalItems && draft.additionalItems.length > 0 && (
                <div className="field">
                  <span>Also in this note ({draft.additionalItems.length})</span>
                  <ul className="split-list">
                    {draft.additionalItems.map((it, idx) => (
                      <li key={idx}>
                        <strong>{it.productText || it.matchedProductId || 'Unknown product'}</strong>
                        <span className="muted">
                          {it.crop} · {it.plot} · {formatDisplayDate(it.sprayDate)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {matchedProduct?.restrictedWarning && (
                <div className="alert alert-danger">
                  <ShieldAlert size={18} />
                  <div className="alert-body">
                    <span>
                      <strong>Export warning:</strong> {matchedProduct.restrictedWarning}
                    </span>
                  </div>
                </div>
              )}

              {safetyPreview && matchedProduct && (
                <div className="verdict">
                  <span className="verdict-icon">
                    <CalendarCheck size={24} />
                  </span>
                  <div>
                    <span className="small muted">Safe to harvest from</span>
                    <div className="verdict-date">{formatDisplayDate(safetyPreview.safeHarvestDate)}</div>
                  </div>
                  <div className="verdict-metrics">
                    <div className="verdict-metric">
                      <span>Label wait</span>
                      <strong>{safetyPreview.phiDays} days</strong>
                    </div>
                    <div className="verdict-metric">
                      <span>Keep people out</span>
                      <strong>{safetyPreview.reiHours} hours</strong>
                    </div>
                    <div className="verdict-metric">
                      <span>Export</span>
                      <strong>
                        {matchedProduct.markets.euExportAllowed ? 'EU ✓' : 'EU ✗'}{' '}
                        {matchedProduct.markets.usEpaAllowed ? 'US ✓' : 'US ✗'}
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              <div className="draft-foot">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCaptureGps}
                  title="Attach this field's GPS location to the record"
                >
                  <MapPin size={14} />
                  {gpsCoords ? gpsCoords : 'Add location'}
                </button>
                <span className="spacer" />
                <button type="button" className="btn btn-ghost" onClick={() => setDraft(null)}>
                  <X size={16} />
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
                    ? 'Saving…'
                    : entryCount > 1
                      ? `Confirm ${entryCount} entries`
                      : pendingPhoto
                        ? 'Save without the photo'
                        : 'Confirm & save'}
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      <aside className="card">
        <h2 className="card-title" style={{ marginBottom: 14 }}>
          How it works
        </h2>
        <ol className="steps">
          <li>
            <div>
              <strong>Say it your way</strong>
              <span>
                Gemini Nano reads your note on this device, even with no signal. Brand names, slang
                and “yesterday” all work.
              </span>
            </div>
          </li>
          <li>
            <div>
              <strong>You check it</strong>
              <span>Nothing goes in the diary until you confirm the product, crop, plot and date.</span>
            </div>
          </li>
          <li>
            <div>
              <strong>The label sets the date</strong>
              <span>
                The safe-to-harvest date comes from the product's label waiting period, worked out
                by plain code. The AI never decides it.
              </span>
            </div>
          </li>
          <li>
            <div>
              <strong>Hard notes go to the cloud</strong>
              <span>
                Mixed tank notes are split by Cloud Gemini when you have signal
                {queuedCount > 0 ? `. ${queuedCount} note${queuedCount === 1 ? ' is' : 's are'} waiting now.` : '.'}
              </span>
            </div>
          </li>
        </ol>
      </aside>
    </div>
  );
}

function LabelScanCard({ scan, onDismiss }: { scan: LabelScanResult; onDismiss: () => void }) {
  const { match, reading } = scan;
  const printed = [reading.brandName, reading.activeIngredient].filter(Boolean).join(' · ');
  const reg = reading.registrationNumber ? ` · Reg. ${reading.registrationNumber}` : '';

  let tone = 'alert-warn';
  let title: string;
  let body: string;
  if (match.status === 'matched') {
    tone = 'alert-safe';
    title = `Label read: ${match.product.commonBrands[0]}`;
    body = `${printed}${reg}. Found in the label table as ${match.product.activeIngredient}. Now add the crop, plot and when.`;
  } else if (match.status === 'conflict') {
    title = "The label doesn't add up";
    body = `The brand looks like ${match.byBrand.commonBrands[0]} but the active ingredient looks like ${match.byIngredient.activeIngredient}. Haven won't pick one. Type the product name.`;
  } else if (match.status === 'not_pesticide') {
    title = 'Not a pesticide';
    body = `The label says "${printed}"${reg}. That doesn't look like a pesticide, so there is no waiting period to log. Only sprays of pesticides go in the diary.`;
  } else if (match.status === 'unknown') {
    title = 'Product not in the label table';
    body = `The label says "${printed}"${reg}. Haven has no waiting period for it, so it can't give a safe date. Check the label or ask your extension officer.`;
  } else {
    title = "Couldn't read a label";
    body = scan.error ?? 'Try again closer, in good light, with the product name in view. Or type it.';
  }

  return (
    <div className={`alert ${tone}`} role="status">
      <ScanLine size={18} />
      <div className="alert-body">
        <span>
          <strong>{title}</strong> {body}
        </span>
        {scan.latencyMs > 0 && (
          <div>
            <RouteBadge route={scan.route} latencyMs={scan.latencyMs} compact />
          </div>
        )}
      </div>
      <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}
