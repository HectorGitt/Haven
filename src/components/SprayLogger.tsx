import { useEffect, useRef, useState } from 'react';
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
  Repeat,
  CloudRain,
  PlusCircle,
} from 'lucide-react';
import type {
  ParsedSprayDraft,
  ProductCategory,
  ProductEntry,
  QueuedEscalationItem,
  RegionPack,
  ShelfProductRecord,
  SprayRecord,
} from '../types';
import { parseSprayEntryHybrid } from '../services/hybridAi';
import {
  readProductLabel,
  readProductLabelBase64,
  toJpegBase64,
  type LabelScanResult,
} from '../services/labelReader';
import { fetchFieldRainFact, type RainFactResult } from '../services/weather';
import { computeRecordIntegrityHash } from '../services/telemetry';
import {
  computeSafetyIntervals,
  evaluateRepeatSprays,
  formatDisplayDate,
  formatIsoDate,
  normalizeCropName,
} from '../engine/safetyMath';
import { RouteBadge } from './RouteBadge';
import { MarketMark } from './MarketMark';

interface Props {
  products: ProductEntry[];
  existingRecords: SprayRecord[];
  region: RegionPack;
  isOnline: boolean;
  queuedCount: number;
  onSaveRecord: (record: SprayRecord) => Promise<void>;
  onAddShelfProduct: (shelf: ShelfProductRecord) => Promise<void>;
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
  existingRecords,
  region,
  isOnline,
  queuedCount,
  onSaveRecord,
  onAddShelfProduct,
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
  const [plotAreaHa, setPlotAreaHa] = useState('1.0');
  const [sprayDate, setSprayDate] = useState(formatIsoDate(new Date()));
  const [gpsCoords, setGpsCoords] = useState<string | undefined>(undefined);
  const [rainFact, setRainFact] = useState<RainFactResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [queuedNotice, setQueuedNotice] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [labelScan, setLabelScan] = useState<LabelScanResult | null>(null);
  const [showShelfModal, setShowShelfModal] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [pendingPhoto, setPendingPhoto] = useState<string | null>(null);
  /** The photo being (or last) read, shown beside the result so the farmer sees what the AI saw. */
  const [labelPhotoUrl, setLabelPhotoUrl] = useState<string | null>(null);
  const labelProductId = labelScan?.match.status === 'matched' ? labelScan.match.product.id : null;

  // Fetch factual Open-Meteo rain check whenever GPS + sprayDate are present while online
  useEffect(() => {
    if (!gpsCoords || !sprayDate || !isOnline) {
      setRainFact(null);
      return;
    }
    let alive = true;
    void fetchFieldRainFact(gpsCoords, sprayDate).then((res) => {
      if (alive) setRainFact(res);
    });
    return () => {
      alive = false;
    };
  }, [gpsCoords, sprayDate, isOnline]);

  async function handleLabelPhoto(file: File | undefined) {
    if (!file) return;
    setScanning(true);
    setLabelScan(null);
    setPendingPhoto(null);
    setLabelPhotoUrl(null);
    try {
      let photo: string;
      try {
        photo = await toJpegBase64(file);
        setLabelPhotoUrl(`data:image/jpeg;base64,${photo}`);
      } catch {
        setLabelScan(await readProductLabel(file, products));
        return;
      }
      const result = await readProductLabelBase64(photo, products);
      if (result.error && !navigator.onLine) {
        setPendingPhoto(photo);
        return;
      }
      setLabelScan(result);
      if (result.match.status === 'matched') {
        const p = result.match.product;
        if (draft) {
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
        setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
      }
    };
    recognition.start();
  }

  function handleQueueForOnlineAudit() {
    const rawNote = draft?.rawInput || input.trim();
    if (!rawNote) return;
    const fallbackDraft: ParsedSprayDraft = draft ?? {
      rawInput: rawNote,
      productText: '',
      matchedProductId: null,
      crop: crop.trim() || 'unknown',
      plot: plot.trim() || 'Main Plot',
      sprayDate,
      confidence: 'low',
      needsCloudEscalation: true,
      telemetry: {
        route: 'DETERMINISTIC_FALLBACK',
        modelLabel: 'Offline Queue',
        inferenceModeUsed: 'QUEUED_WITH_PHOTO',
        latencyMs: 0,
        escalated: false,
        reason: 'Queued offline with label photo',
        timestamp: new Date().toISOString(),
      },
    };
    const item: QueuedEscalationItem = {
      id: `esc-${Date.now()}`,
      rawInput: rawNote,
      createdAt: new Date().toISOString(),
      provisionalDraft: fallbackDraft,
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
      ? computeSafetyIntervals(matchedProduct, crop, sprayDate, formatIsoDate(new Date()), Date.now())
      : null;

  // Pre-save Repeat-Spray / Mode-of-Action Stacking preview on this plot
  const preSaveRepeatWarning = (() => {
    if (!matchedProduct || !plot.trim() || !crop.trim() || !sprayDate || !safetyPreview) {
      return undefined;
    }
    const plotNorm = plot.trim().toLowerCase();
    const cropNorm = normalizeCropName(crop);
    const samePlotHistory = existingRecords.filter(
      (r) => r.plot.trim().toLowerCase() === plotNorm && normalizeCropName(r.crop) === cropNorm
    );
    const hypothetical: SprayRecord = {
      id: 'preview',
      rawInput: input,
      productId: matchedProduct.id,
      productName: `${matchedProduct.commonBrands[0]} (${matchedProduct.id})`,
      activeIngredient: matchedProduct.activeIngredient,
      crop: cropNorm,
      plot: plot.trim(),
      sprayDate,
      phiDays: safetyPreview.phiDays,
      reiHours: safetyPreview.reiHours,
      safeHarvestDate: safetyPreview.safeHarvestDate,
      safeReentryIso: safetyPreview.safeReentryIso,
      confirmedByFarmer: true,
      integrityHash: 'preview',
      syncStatus: 'local_only',
      inferenceRoute: 'DETERMINISTIC_FALLBACK',
      createdAt: new Date().toISOString(),
    };
    return evaluateRepeatSprays([hypothetical, ...samePlotHistory], products);
  })();

  async function handleConfirmSave() {
    if (!matchedProduct || !crop.trim() || !plot.trim() || !sprayDate || !safetyPreview) {
      return;
    }
    setSaving(true);
    try {
      const nowMs = Date.now();
      const createdAt = new Date(nowMs).toISOString();
      const parsedArea = Math.max(0.1, Math.min(10000, parseFloat(plotAreaHa) || 1.0));
      const liveSafety = computeSafetyIntervals(
        matchedProduct,
        crop,
        sprayDate,
        formatIsoDate(new Date()),
        nowMs
      );
      const integrityHash = await computeRecordIntegrityHash({
        productId: matchedProduct.id,
        crop: crop.trim().toLowerCase(),
        plot: plot.trim(),
        sprayDate,
        safeHarvestDate: liveSafety.safeHarvestDate,
        createdAt,
      });

      const primaryRecord: SprayRecord = {
        id: `spray-${nowMs}`,
        rawInput: draft?.rawInput || input,
        productId: matchedProduct.id,
        productName: `${matchedProduct.commonBrands[0]} (${matchedProduct.id})`,
        activeIngredient: matchedProduct.activeIngredient,
        crop: crop.trim().toLowerCase(),
        plot: plot.trim(),
        plotAreaHa: Math.round(parsedArea * 10) / 10,
        sprayDate,
        phiDays: liveSafety.phiDays,
        reiHours: liveSafety.reiHours,
        safeHarvestDate: liveSafety.safeHarvestDate,
        safeReentryIso: liveSafety.safeReentryIso,
        markets: matchedProduct.markets,
        restrictedWarning: matchedProduct.restrictedWarning,
        sourceType: matchedProduct.sourceType ?? 'verified_table',
        confirmedByFarmer: true,
        integrityHash,
        gpsCoords,
        rainMm3h: rainFact?.rainMm3h,
        syncStatus: isOnline ? 'synced' : 'pending_sync',
        inferenceRoute: draft?.telemetry.route ?? 'DETERMINISTIC_FALLBACK',
        createdAt,
      };
      await onSaveRecord(primaryRecord);

      if (draft?.additionalItems?.length) {
        for (let i = 0; i < draft.additionalItems.length; i++) {
          const extra = draft.additionalItems[i];
          const extraProd = products.find((p) => p.id === extra.matchedProductId);
          if (!extraProd) continue;
          const extraCrop = extra.crop !== 'unknown' ? extra.crop : crop.trim().toLowerCase();
          const extraMath = computeSafetyIntervals(
            extraProd,
            extraCrop,
            extra.sprayDate,
            formatIsoDate(new Date()),
            nowMs
          );
          const extraHash = await computeRecordIntegrityHash({
            productId: extraProd.id,
            crop: extraCrop,
            plot: extra.plot,
            sprayDate: extra.sprayDate,
            safeHarvestDate: extraMath.safeHarvestDate,
            createdAt,
          });
          await onSaveRecord({
            id: `spray-${nowMs}-${i + 1}`,
            rawInput: draft.rawInput,
            productId: extraProd.id,
            productName: `${extraProd.commonBrands[0]} (${extraProd.id})`,
            activeIngredient: extraProd.activeIngredient,
            crop: extraCrop,
            plot: extra.plot,
            plotAreaHa: Math.round(parsedArea * 10) / 10,
            sprayDate: extra.sprayDate,
            phiDays: extraMath.phiDays,
            reiHours: extraMath.reiHours,
            safeHarvestDate: extraMath.safeHarvestDate,
            safeReentryIso: extraMath.safeReentryIso,
            markets: extraProd.markets,
            restrictedWarning: extraProd.restrictedWarning,
            sourceType: extraProd.sourceType ?? 'verified_table',
            confirmedByFarmer: true,
            integrityHash: extraHash,
            gpsCoords,
            rainMm3h: rainFact?.rainMm3h,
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
      setRainFact(null);
      setLabelScan(null);
      setPendingPhoto(null);
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveShelfBottle(shelfRec: ShelfProductRecord) {
    await onAddShelfProduct(shelfRec);
    setSelectedProductId(shelfRec.id);
    setShowShelfModal(false);
    if (!draft && !input.trim()) {
      setInput(`Sprayed ${shelfRec.brandName} on `);
      requestAnimationFrame(() => noteRef.current?.focus());
    }
  }

  const langName =
    draft?.detectedLanguage && draft.detectedLanguage !== 'en'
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

          {scanning && labelPhotoUrl && (
            <div className="alert alert-info" role="status">
              <span className="label-photo is-scanning">
                <img src={labelPhotoUrl} alt="The label photo being read" />
              </span>
              <div className="alert-body">
                <span>
                  <strong>Reading the label…</strong> Gemini transcribes the printed text; Haven
                  then checks it against the label table.
                </span>
              </div>
            </div>
          )}

          {labelScan && (
            <LabelScanCard
              scan={labelScan}
              photoUrl={labelPhotoUrl}
              onDismiss={() => {
                setLabelScan(null);
                setLabelPhotoUrl(null);
              }}
              onOpenShelfForm={() => setShowShelfModal(true)}
            />
          )}

          {showShelfModal && (
            <BottleShelfForm
              initialBrand={labelScan?.reading.brandName || draft?.productText || ''}
              initialActive={labelScan?.reading.activeIngredient || ''}
              initialReg={labelScan?.reading.registrationNumber || ''}
              initialPhi={labelScan?.reading.printedPhiDays ?? null}
              initialRei={labelScan?.reading.printedReiHours ?? null}
              onSave={handleSaveShelfBottle}
              onCancel={() => setShowShelfModal(false)}
            />
          )}

          {pendingPhoto && (
            <div className="alert alert-info" role="status">
              <span className="label-photo">
                <img src={`data:image/jpeg;base64,${pendingPhoto}`} alt="The kept label photo" />
              </span>
              <div className="alert-body">
                <span>
                  <strong>Label photo kept.</strong> With no signal Haven can't read the photo yet.
                  Type the crop, plot and date above, then save both to check automatically when
                  signal returns.
                </span>
                {input.trim() && (
                  <div>
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      onClick={handleQueueForOnlineAudit}
                    >
                      <Clock size={14} />
                      Save note &amp; photo for when I have signal
                    </button>
                  </div>
                )}
              </div>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setPendingPhoto(null)}
                aria-label="Discard photo"
              >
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
                  <p>Fix anything that is wrong. Nothing is saved until you confirm.</p>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {langName && (
                    <span className="badge badge-neutral">
                      <Languages size={12} /> Read from {langName}
                    </span>
                  )}
                  <RouteBadge
                    route={draft.telemetry.route}
                    latencyMs={draft.telemetry.latencyMs}
                    compact
                  />
                </div>
              </div>

              {(draft.needsCloudEscalation || pendingPhoto) && (
                <div className="alert alert-warn">
                  <AlertTriangle size={18} />
                  <div className="alert-body">
                    <span>
                      <strong>
                        {pendingPhoto && !draft.needsCloudEscalation
                          ? 'Label photo waiting for signal.'
                          : 'This note needs a closer look.'}
                      </strong>{' '}
                      {pendingPhoto && !draft.needsCloudEscalation
                        ? 'Save this note with the bottle photo to verify the label when you are back online, or confirm now using the selected product below.'
                        : draft.ambiguityNote || 'It mentions several products or is unclear.'}
                    </span>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {isOnline && draft.needsCloudEscalation ? (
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
                      {!matchedProduct && (
                        <button
                          type="button"
                          className="btn btn-sm btn-secondary"
                          onClick={() => setShowShelfModal(true)}
                        >
                          <PlusCircle size={14} />
                          Add from my bottle label
                        </button>
                      )}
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
                        {p.sourceType === 'grower_bottle_label' ? ' [Your bottle]' : ''}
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
                <label className="field">
                  <span>Plot size (ha)</span>
                  <input
                    className="input"
                    type="number"
                    min="0.1"
                    max="1000"
                    step="0.1"
                    value={plotAreaHa}
                    onChange={(e) => setPlotAreaHa(e.target.value)}
                  />
                </label>
              </div>

              {!showShelfModal && (
                <div>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setShowShelfModal(true)}
                  >
                    <PlusCircle size={14} />
                    Bottle not in the list? Enter waiting days from your physical label
                  </button>
                </div>
              )}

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

              {preSaveRepeatWarning && (
                <div className="alert alert-warn">
                  <Repeat size={18} />
                  <div className="alert-body">
                    <span>
                      <strong>{preSaveRepeatWarning.label}:</strong> {preSaveRepeatWarning.detail}
                    </span>
                  </div>
                </div>
              )}

              {rainFact && (rainFact.rainMm3h >= 1 || rainFact.rainMm24h >= 5) && (
                <div className="alert alert-info">
                  <CloudRain size={18} />
                  <div className="alert-body">
                    <span>
                      <strong>Field rain fact ({formatDisplayDate(rainFact.sprayDate)}):</strong>{' '}
                      {rainFact.rainMm24h} mm of rain fell at this GPS location ({rainFact.rainMm3h}{' '}
                      mm between 08:00–11:00). Check your physical label's rainfastness instructions
                      before re-spraying—spraying again restarts the waiting period and stacks
                      residue.
                    </span>
                  </div>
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
                    <span className="small muted">
                      Safe to harvest from{' '}
                      {matchedProduct.sourceType === 'grower_bottle_label'
                        ? '(your bottle label)'
                        : '(verified label table)'}
                    </span>
                    <div className="verdict-date">
                      {formatDisplayDate(safetyPreview.safeHarvestDate)}
                    </div>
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
                        EU <MarketMark ok={matchedProduct.markets.euExportAllowed} />{' '}
                        US <MarketMark ok={matchedProduct.markets.usEpaAllowed} />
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
                  title="Attach field GPS coordinates & check spray-day rainfall"
                >
                  <MapPin size={14} />
                  {gpsCoords ? gpsCoords : 'Add GPS & rain check'}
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
              <strong>Say it or snap the bottle</strong>
              <span>
                Gemini Nano reads your note on this device, even with no signal. Brand names, slang,
                Spanish/French, and “yesterday” all work.
              </span>
            </div>
          </li>
          <li>
            <div>
              <strong>You check every detail</strong>
              <span>
                Nothing goes in the diary until you confirm the product, crop, plot, and date.
              </span>
            </div>
          </li>
          <li>
            <div>
              <strong>The label sets the date</strong>
              <span>
                Safe-to-harvest and worker re-entry clocks come from sourced label tables (or your
                own physical bottle label)—never guessed by AI.
              </span>
            </div>
          </li>
          <li>
            <div>
              <strong>Stacking, rain &amp; cloud splits</strong>
              <span>
                Haven flags repeat-active stacking offline, checks factual GPS rainfall online, and
                queues mixed tank notes for Cloud Gemini
                {queuedCount > 0
                  ? ` (${queuedCount} waiting now).`
                  : '.'}
              </span>
            </div>
          </li>
        </ol>
      </aside>
    </div>
  );
}

function LabelScanCard({
  scan,
  photoUrl,
  onDismiss,
  onOpenShelfForm,
}: {
  scan: LabelScanResult;
  photoUrl: string | null;
  onDismiss: () => void;
  onOpenShelfForm: () => void;
}) {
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
    body = `The label says "${printed}"${reg}. That doesn't look like a pesticide, so there is no waiting period to log.`;
  } else if (match.status === 'unknown') {
    title = 'Not in the reference table yet';
    const phiHint =
      typeof reading.printedPhiDays === 'number'
        ? ` We read a ${reading.printedPhiDays}-day waiting period on the label.`
        : '';
    body = `The bottle reads "${printed}"${reg}.${phiHint} Haven never guesses waiting periods—you can confirm the waiting days printed on your bottle to save it to your Farm Shelf.`;
  } else {
    title = "Couldn't read a label";
    body =
      scan.error ??
      'Try again closer, in good light, with the product name in view. Or type it.';
  }

  return (
    <div className={`alert ${tone}`} role="status">
      {photoUrl ? (
        <span className="label-photo">
          <img src={photoUrl} alt="The label photo that was read" />
        </span>
      ) : (
        <ScanLine size={18} />
      )}
      <div className="alert-body">
        <span>
          <strong>{title}</strong> {body}
        </span>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {scan.latencyMs > 0 && (
            <RouteBadge route={scan.route} latencyMs={scan.latencyMs} compact />
          )}
          {match.status === 'unknown' && (
            <button
              type="button"
              className="btn btn-sm btn-secondary"
              onClick={onOpenShelfForm}
            >
              <PlusCircle size={14} />
              Save from my bottle label
            </button>
          )}
        </div>
      </div>
      <button type="button" className="icon-btn" onClick={onDismiss} aria-label="Dismiss">
        <X size={16} />
      </button>
    </div>
  );
}

function BottleShelfForm({
  initialBrand,
  initialActive,
  initialReg,
  initialPhi,
  initialRei,
  onSave,
  onCancel,
}: {
  initialBrand: string;
  initialActive: string;
  initialReg: string;
  initialPhi: number | null;
  initialRei: number | null;
  onSave: (rec: ShelfProductRecord) => Promise<void>;
  onCancel: () => void;
}) {
  const [brandName, setBrandName] = useState(initialBrand);
  const [activeIngredient, setActiveIngredient] = useState(initialActive);
  const [regNo, setRegNo] = useState(initialReg);
  const [category, setCategory] = useState<ProductCategory>('insecticide');
  const [phiDays, setPhiDays] = useState(initialPhi !== null ? String(initialPhi) : '');
  const [reiHours, setReiHours] = useState(initialRei !== null ? String(initialRei) : '12');
  const [confirmed, setConfirmed] = useState(false);

  const phiNum = parseInt(phiDays, 10);
  const reiNum = parseInt(reiHours, 10);
  const valid =
    brandName.trim().length >= 2 &&
    activeIngredient.trim().length >= 2 &&
    !Number.isNaN(phiNum) &&
    phiNum >= 0 &&
    phiNum <= 365 &&
    !Number.isNaN(reiNum) &&
    reiNum >= 0 &&
    reiNum <= 720 &&
    confirmed;

  function submit() {
    if (!valid) return;
    const slug = brandName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48);
    const id = `shelf-${slug}-${Date.now().toString(36).slice(-4)}`;
    void onSave({
      id,
      brandName: brandName.trim(),
      activeIngredient: activeIngredient.trim(),
      category,
      defaultPhiDays: phiNum,
      reiHours: reiNum,
      registrationNumber: regNo.trim() || undefined,
      labelCitation: regNo.trim()
        ? `Grower bottle label (Reg. ${regNo.trim()})`
        : 'Grower bottle label (confirmed by farmer)',
      confirmedByFarmer: true,
      createdAt: new Date().toISOString(),
    });
  }

  return (
    <div className="shelf-form">
      <div className="draft-head">
        <div>
          <h3>Save bottle to your Farm Shelf</h3>
          <p>
            Copy the waiting period (PHI) and re-entry hours printed on the physical container in
            your hand. Entries using this bottle are badged <em>From your bottle label</em>.
          </p>
        </div>
        <button type="button" className="icon-btn" onClick={onCancel} aria-label="Close">
          <X size={16} />
        </button>
      </div>

      <div className="draft-grid">
        <label className="field">
          <span>Brand name on bottle</span>
          <input
            className="input"
            type="text"
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            placeholder="e.g. NeemGuard EC"
          />
        </label>
        <label className="field">
          <span>Active ingredient</span>
          <input
            className="input"
            type="text"
            value={activeIngredient}
            onChange={(e) => setActiveIngredient(e.target.value)}
            placeholder="e.g. Azadirachtin 0.3%"
          />
        </label>
        <label className="field">
          <span>Type</span>
          <select
            className="select"
            value={category}
            onChange={(e) => setCategory(e.target.value as ProductCategory)}
          >
            <option value="insecticide">Insecticide</option>
            <option value="fungicide">Fungicide</option>
            <option value="herbicide">Herbicide</option>
            <option value="acaricide">Acaricide</option>
          </select>
        </label>
        <label className="field">
          <span>Label waiting period (days)</span>
          <input
            className="input"
            type="number"
            min="0"
            max="365"
            value={phiDays}
            onChange={(e) => setPhiDays(e.target.value)}
            placeholder="Days printed on bottle"
          />
        </label>
        <label className="field">
          <span>Re-entry keep-out (hours)</span>
          <input
            className="input"
            type="number"
            min="0"
            max="720"
            value={reiHours}
            onChange={(e) => setReiHours(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Registration no. (optional)</span>
          <input
            className="input"
            type="text"
            value={regNo}
            onChange={(e) => setRegNo(e.target.value)}
            placeholder="EPA / NAFDAC / national reg."
          />
        </label>
      </div>

      <label className="shelf-confirm">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>
          I read this waiting period directly off the registered product label in my hand.
        </span>
      </label>

      <div className="draft-foot">
        <span className="spacer" />
        <button type="button" className="btn btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!valid}
          onClick={submit}
        >
          <CheckCircle2 size={15} />
          Save bottle to shelf
        </button>
      </div>
    </div>
  );
}
