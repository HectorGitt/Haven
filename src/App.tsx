import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sprout,
  Wifi,
  WifiOff,
  Cpu,
  BookOpen,
  FileCheck2,
  FlaskConical,
  Database,
  Globe,
  Download,
  Users,
  CheckCircle2,
} from 'lucide-react';
import { DEFAULT_PRODUCTS } from './data/products';
import { REGION_LIST, REGION_PACKS } from './data/regions';
import { getFirebaseRuntime, syncRemoteConfigProducts } from './services/firebase';
import {
  detectChromeNano,
  initializeChromeNanoModel,
  parseSprayEntryHybrid,
  type NanoCapabilities,
} from './services/hybridAi';
import { computeRecordIntegrityHash } from './services/telemetry';
import { computeSafetyIntervals } from './engine/safetyMath';
import {
  buildSampleDemoRecords,
  fetchAllRecords,
  loadEscalationQueue,
  persistSprayRecord,
  removeSprayRecord,
  saveEscalationQueue,
  saveLocalRecords,
} from './services/storage';
import type {
  ProductEntry,
  QueuedEscalationItem,
  RegionId,
  SprayRecord,
} from './types';
import { SprayLogger } from './components/SprayLogger';
import { PlotDashboard } from './components/PlotDashboard';
import { BuyerReport } from './components/BuyerReport';
import { TestHarness } from './components/TestHarness';
import { CoopHub } from './components/CoopHub';
import { HybridTelemetryBar } from './components/HybridTelemetryBar';
import { ReviewQueue } from './components/ReviewQueue';

type Tab = 'diary' | 'coop' | 'report' | 'benchmark' | 'products';

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('diary');
  const [regionId, setRegionId] = useState<RegionId>('global_gap');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [products, setProducts] = useState<ProductEntry[]>(DEFAULT_PRODUCTS);
  const [productSource, setProductSource] = useState<'remote_config' | 'bundled_default'>(
    'bundled_default'
  );
  const [records, setRecords] = useState<SprayRecord[]>([]);
  const [escalationQueue, setEscalationQueue] = useState<QueuedEscalationItem[]>(() =>
    loadEscalationQueue()
  );
  const [syncBanner, setSyncBanner] = useState<string | null>(null);
  const [nanoCap, setNanoCap] = useState<NanoCapabilities>({
    status: 'unavailable',
    apiVariant: 'none',
  });
  const [downloadingNano, setDownloadingNano] = useState(false);
  const [nanoProgress, setNanoProgress] = useState<number | null>(null);

  const firebaseRt = getFirebaseRuntime();
  const activeRegion = REGION_PACKS[regionId];

  const handleSaveRecord = useCallback(async (record: SprayRecord) => {
    const saved = await persistSprayRecord(record);
    setRecords((prev) =>
      [saved, ...prev.filter((r) => r.id !== saved.id)].sort((a, b) =>
        b.sprayDate.localeCompare(a.sprayDate)
      )
    );
  }, []);

  /**
   * Automatic Dead-Zone -> Online Cloud Escalation processor:
   * Resolves queued ambiguous/tank-mix notes via Cloud Gemini when signal returns.
   */
  const processingQueueRef = useRef(false);
  const productsRef = useRef(products);
  productsRef.current = products;

  const updateQueue = useCallback(
    (fn: (q: QueuedEscalationItem[]) => QueuedEscalationItem[]) => {
      const next = fn(loadEscalationQueue());
      saveEscalationQueue(next);
      setEscalationQueue(next);
    },
    []
  );

  /**
   * Dead-zone -> online escalation: when signal returns, each queued note is sent to
   * Cloud Gemini (ONLY_IN_CLOUD) to be split into separate entries. The results wait
   * for the grower to confirm; nothing is written to the diary automatically.
   */
  const processOfflineEscalationQueue = useCallback(async () => {
    if (processingQueueRef.current || !navigator.onLine) return;
    const pending = loadEscalationQueue().filter((q) => q.status === 'queued_offline');
    if (pending.length === 0) return;

    processingQueueRef.current = true;
    let audited = 0;
    let entries = 0;
    let failed = 0;
    try {
      for (const item of pending) {
        const parsed = await parseSprayEntryHybrid(item.rawInput, productsRef.current, {
          forceCloud: true,
        });
        // Only accept a real cloud answer. A local fallback is not an audit.
        if (parsed.telemetry.route !== 'CLOUD_FIREBASE') {
          failed++;
          continue;
        }
        const allItems = [
          {
            productText: parsed.productText,
            matchedProductId: parsed.matchedProductId,
            crop: parsed.crop,
            plot: parsed.plot,
            sprayDate: parsed.sprayDate,
          },
          ...(parsed.additionalItems ?? []),
        ];
        audited++;
        entries += allItems.length;
        updateQueue((q) =>
          q.map((x) =>
            x.id === item.id
              ? {
                  ...x,
                  status: 'awaiting_review',
                  resolvedItems: allItems,
                  resolvedAt: new Date().toISOString(),
                }
              : x
          )
        );
      }
    } finally {
      processingQueueRef.current = false;
    }

    if (audited > 0) {
      setSyncBanner(
        `Signal restored: Cloud Gemini split ${audited} offline note(s) into ${entries} entr${entries === 1 ? 'y' : 'ies'}. Review and confirm them below.`
      );
    } else if (failed > 0) {
      setSyncBanner(
        `Back online, but Cloud Gemini could not be reached. ${failed} note(s) stay queued and will retry.`
      );
    }
  }, [updateQueue]);

  async function handleConfirmQueuedEntry(queueId: string, index: number) {
    const item = loadEscalationQueue().find((q) => q.id === queueId);
    const entry = item?.resolvedItems?.[index];
    if (!item || !entry) return;
    const prod = products.find((p) => p.id === entry.matchedProductId);
    if (!prod || entry.crop === 'unknown') return;

    const createdAt = new Date().toISOString();
    const math = computeSafetyIntervals(prod, entry.crop, entry.sprayDate);
    const integrityHash = await computeRecordIntegrityHash({
      productId: prod.id,
      crop: entry.crop,
      plot: entry.plot,
      sprayDate: entry.sprayDate,
      safeHarvestDate: math.safeHarvestDate,
      createdAt,
    });
    await handleSaveRecord({
      id: `cloud-audit-${Date.now()}-${index}`,
      rawInput: item.rawInput,
      productId: prod.id,
      productName: `${prod.commonBrands[0]} (${prod.id})`,
      activeIngredient: prod.activeIngredient,
      crop: entry.crop,
      plot: entry.plot,
      sprayDate: entry.sprayDate,
      phiDays: math.phiDays,
      reiHours: math.reiHours,
      safeHarvestDate: math.safeHarvestDate,
      safeReentryIso: math.safeReentryIso,
      markets: prod.markets,
      restrictedWarning: prod.restrictedWarning,
      confirmedByFarmer: true,
      integrityHash,
      syncStatus: 'pending_sync', // persistSprayRecord sets the real value
      inferenceRoute: 'CLOUD_FIREBASE',
      createdAt,
    });
    removeQueuedEntry(queueId, index, true);
  }

  function removeQueuedEntry(queueId: string, index: number, confirmed: boolean) {
    updateQueue((q) =>
      q.map((x) => {
        if (x.id !== queueId) return x;
        const rest = (x.resolvedItems ?? []).filter((_, i) => i !== index);
        return {
          ...x,
          resolvedItems: rest,
          confirmedCount: (x.confirmedCount ?? 0) + (confirmed ? 1 : 0),
          status: rest.length === 0 ? 'resolved' : x.status,
        };
      })
    );
  }

  // Load once on start-up.
  useEffect(() => {
    void detectChromeNano().then(setNanoCap);
    void fetchAllRecords().then(setRecords);
    void syncRemoteConfigProducts().then((res) => {
      setProducts(res.products);
      setProductSource(res.source);
    });
  }, []);

  // Track connectivity; process the queue when signal returns (and on start-up if online).
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void processOfflineEscalationQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    void processOfflineEscalationQueue();
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [processOfflineEscalationQueue]);

  async function handleDownloadNano() {
    setDownloadingNano(true);
    setNanoProgress(0);
    try {
      const updated = await initializeChromeNanoModel((pct) => setNanoProgress(pct));
      setNanoCap(updated);
    } catch (err) {
      console.warn('[HarvestSafe] Nano download failed:', err);
    } finally {
      setDownloadingNano(false);
    }
  }

  function handleQueueOfflineEscalation(item: QueuedEscalationItem) {
    updateQueue((q) => [item, ...q]);
    // If there is signal already, audit straight away.
    if (navigator.onLine) void processOfflineEscalationQueue();
  }

  async function handleDeleteRecord(id: string) {
    await removeSprayRecord(id);
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }

  function handleLoadDemoData() {
    const demo = buildSampleDemoRecords();
    saveLocalRecords(demo);
    setRecords(demo);
  }

  return (
    <div className="app-shell">
      <header className="app-header no-print">
        <div className="brand">
          <div className="brand-icon">
            <Sprout size={22} />
          </div>
          <div>
            <h1>Haven</h1>
            <p>Global Offline Spray Diary, PHI &amp; Export MRL Compliance</p>
          </div>
        </div>

        <div className="status-pills">
          <label className="region-pill" title="Switch regional brand aliases & market compliance pack">
            <Globe size={13} />
            <select
              value={regionId}
              onChange={(e) => setRegionId(e.target.value as RegionId)}
              aria-label="Regional market standard"
            >
              {REGION_LIST.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>

          <span className={`env-pill ${isOnline ? 'pill-online' : 'pill-offline'}`}>
            {isOnline ? <Wifi size={13} /> : <WifiOff size={13} />}
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>

          {nanoCap.status === 'downloadable' || nanoCap.status === 'downloading' || downloadingNano ? (
            <button
              type="button"
              className="env-pill pill-nano-download"
              disabled={downloadingNano}
              onClick={() => void handleDownloadNano()}
              title="Click to download and activate Chrome's built-in Gemini Nano model"
            >
              <Download size={13} />
              {downloadingNano
                ? `Downloading Nano${nanoProgress !== null ? ` (${nanoProgress}%)` : '...'}`
                : 'Click to Download Gemini Nano'}
            </button>
          ) : (
            <span
              className={`env-pill ${
                nanoCap.status === 'available' ? 'pill-nano-ready' : 'pill-nano-off'
              }`}
              title="Chrome Built-in Gemini Nano status"
            >
              <Cpu size={13} />
              {nanoCap.status === 'available'
                ? `Gemini Nano Ready (${nanoCap.apiVariant})`
                : 'Nano Unavailable (Fallback)'}
            </span>
          )}

          <span
            className={`env-pill ${firebaseRt.configured ? 'pill-fb-on' : 'pill-fb-demo'}`}
            title="Firebase AI Logic + Firestore + Remote Config"
          >
            <Database size={13} />
            {firebaseRt.configured ? 'Firebase Connected' : 'Local Demo Mode'}
          </span>
        </div>
      </header>

      <HybridTelemetryBar
        queue={escalationQueue}
        isOnline={isOnline}
        onProcessQueue={processOfflineEscalationQueue}
      />

      {syncBanner && (
        <div className="sync-banner no-print">
          <CheckCircle2 size={16} />
          <span>{syncBanner}</span>
          <button type="button" onClick={() => setSyncBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      <nav className="tab-nav no-print">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'diary' ? 'active' : ''}`}
          onClick={() => setActiveTab('diary')}
        >
          <BookOpen size={16} />
          Grower Diary
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'coop' ? 'active' : ''}`}
          onClick={() => setActiveTab('coop')}
        >
          <Users size={16} />
          Coop / Packhouse Gate
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'report' ? 'active' : ''}`}
          onClick={() => setActiveTab('report')}
        >
          <FileCheck2 size={16} />
          QR Harvest Passport
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'benchmark' ? 'active' : ''}`}
          onClick={() => setActiveTab('benchmark')}
        >
          <FlaskConical size={16} />
          Global 25-Test Harness
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'products' ? 'active' : ''}`}
          onClick={() => setActiveTab('products')}
        >
          <Database size={16} />
          PHI &amp; MRL Table ({products.length})
        </button>
      </nav>

      <main className="app-main">
        {activeTab === 'diary' && (
          <div className="diary-layout">
            <SprayLogger
              products={products}
              region={activeRegion}
              isOnline={isOnline}
              onSaveRecord={handleSaveRecord}
              onQueueOfflineEscalation={handleQueueOfflineEscalation}
            />
            <ReviewQueue
              queue={escalationQueue}
              products={products}
              onConfirm={handleConfirmQueuedEntry}
              onDiscard={(id, idx) => removeQueuedEntry(id, idx, false)}
            />
            <PlotDashboard
              records={records}
              onDeleteRecord={handleDeleteRecord}
              onLoadDemoData={handleLoadDemoData}
            />
          </div>
        )}

        {activeTab === 'coop' && <CoopHub userRecords={records} />}

        {activeTab === 'report' && (
          <BuyerReport records={records} region={activeRegion} isOnline={isOnline} />
        )}

        {activeTab === 'benchmark' && <TestHarness products={products} />}

        {activeTab === 'products' && (
          <section className="card">
            <div className="card-header">
              <div>
                <h2>Global Active Ingredient PHI, REI &amp; MRL Table ({products.length} Products)</h2>
                <p className="muted">
                  Active Pack: <strong>{activeRegion.standardName}</strong> • Source:{' '}
                  <strong>
                    {productSource === 'remote_config'
                      ? 'Firebase Remote Config (Live)'
                      : 'Bundled Offline Reference'}
                  </strong>
                  . Records only—never recommends chemicals or dosages.
                </p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Global &amp; Regional Trade Brands</th>
                    <th>Active Ingredient</th>
                    <th>WHO</th>
                    <th>PHI / REI</th>
                    <th>Destination MRLs</th>
                    <th>Crop-Specific PHIs</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.commonBrands.join(', ')}</strong>
                        <div className="muted-sm">{p.category}</div>
                      </td>
                      <td>{p.activeIngredient}</td>
                      <td>
                        <span className={`who-pill who-${p.whoClass.toLowerCase()}`}>
                          {p.whoClass}
                        </span>
                      </td>
                      <td>
                        <strong>{p.defaultPhiDays}d</strong> / {p.reiHours}h
                      </td>
                      <td>
                        <div className="market-badges">
                          <span className={`mrl-chip ${p.markets.euExportAllowed ? 'mrl-ok' : 'mrl-hold'}`}>
                            {p.markets.euExportAllowed ? 'EU OK' : 'EU Hold'}
                          </span>
                          <span className={`mrl-chip ${p.markets.usEpaAllowed ? 'mrl-ok' : 'mrl-hold'}`}>
                            {p.markets.usEpaAllowed ? 'US OK' : 'US Hold'}
                          </span>
                          {p.markets.omriOrganic && (
                            <span className="mrl-chip mrl-organic">OMRI</span>
                          )}
                        </div>
                      </td>
                      <td className="muted-sm">
                        {Object.entries(p.cropPhiDays)
                          .map(([c, d]) => `${c}: ${d}d`)
                          .join(' • ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
export default App;
