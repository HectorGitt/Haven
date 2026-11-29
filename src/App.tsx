import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Home,
  PenLine,
  Users,
  ScrollText,
  Cpu,
  Cloud,
  ShieldCheck,
  Download,
  Globe,
  CheckCircle2,
  X,
  Sun,
  Moon,
  type LucideIcon,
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
import { computeSafetyIntervals, formatIsoDate } from './engine/safetyMath';
import { applyLabelToEntries } from './engine/extraction';
import { readProductLabelBase64 } from './services/labelReader';
import {
  fetchShelfProducts,
  loadLocalShelfProducts,
  persistShelfProduct,
  removeShelfProduct,
  shelfRecordToProductEntry,
} from './services/shelf';
import {
  buildSampleDemoRecords,
  fetchAllRecords,
  loadEscalationQueue,
  loadLocalRecords,
  persistSprayRecord,
  removeSprayRecord,
  saveEscalationQueue,
  saveLocalRecords,
} from './services/storage';
import type {
  ProductEntry,
  QueuedEscalationItem,
  RegionId,
  ShelfProductRecord,
  SprayRecord,
} from './types';
import { SprayLogger } from './components/SprayLogger';
import { FarmHome } from './components/FarmHome';
import { BuyerReport } from './components/BuyerReport';
import { CoopHub } from './components/CoopHub';
import { UnderTheHood } from './components/UnderTheHood';
import { ReviewQueue } from './components/ReviewQueue';
import { BrandMark } from './components/BrandMark';
import { FieldCover } from './components/FieldCover';

type Tab = 'farm' | 'log' | 'coop' | 'passport' | 'lab';
const COVER_ENTERED_KEY = 'haven_cover_entered_v1';

const NAV: { id: Tab; label: string; short: string; icon: LucideIcon; title: string }[] = [
  { id: 'farm', label: 'My farm', short: 'Farm', icon: Home, title: 'My farm' },
  { id: 'log', label: 'Log a spray', short: 'Log', icon: PenLine, title: 'Log a spray' },
  { id: 'coop', label: 'Co-op gate', short: 'Co-op', icon: Users, title: 'Co-op & packhouse gate' },
  { id: 'passport', label: 'Harvest passport', short: 'Passport', icon: ScrollText, title: 'Harvest passport' },
  { id: 'lab', label: 'Under the hood', short: 'AI', icon: Cpu, title: 'Under the hood: hybrid AI' },
];

export function App() {
  const [activeTab, setActiveTab] = useState<Tab>('farm');
  const manualCoverRef = useRef(false);
  const [coverEnteredBefore, setCoverEnteredBefore] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COVER_ENTERED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showCover, setShowCover] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('cover') === '1') return true;
      const local = loadLocalRecords();
      if (local.some((r) => !r.id.startsWith('demo-'))) return false;
      return localStorage.getItem(COVER_ENTERED_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('haven_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('haven_theme', theme);
    } catch {
      // Ignore
    }
  }, [theme]);
  const [regionId, setRegionId] = useState<RegionId>('global_gap');
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [baseProducts, setBaseProducts] = useState<ProductEntry[]>(DEFAULT_PRODUCTS);
  const [shelfRecords, setShelfRecords] = useState<ShelfProductRecord[]>(() =>
    loadLocalShelfProducts()
  );
  const [productSource, setProductSource] = useState<'remote_config' | 'bundled_default'>(
    'bundled_default'
  );
  const [records, setRecords] = useState<SprayRecord[]>(() => loadLocalRecords());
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

  const products = useMemo<ProductEntry[]>(
    () => [...shelfRecords.map(shelfRecordToProductEntry), ...baseProducts],
    [shelfRecords, baseProducts]
  );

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

  const handleAddShelfProduct = useCallback(async (rec: ShelfProductRecord) => {
    const saved = await persistShelfProduct(rec);
    setShelfRecords((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
  }, []);

  const handleDeleteShelfProduct = useCallback(async (id: string) => {
    await removeShelfProduct(id);
    setShelfRecords((prev) => prev.filter((x) => x.id !== id));
  }, []);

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
        if (parsed.telemetry.route !== 'CLOUD_FIREBASE') {
          failed++;
          continue;
        }
        let allItems = [
          {
            productText: parsed.productText,
            matchedProductId: parsed.matchedProductId,
            crop: parsed.crop,
            plot: parsed.plot,
            sprayDate: parsed.sprayDate,
          },
          ...(parsed.additionalItems ?? []),
        ];
        let labelNote = item.labelNote;
        if (item.labelPhoto) {
          const scan = await readProductLabelBase64(item.labelPhoto, productsRef.current);
          if (scan.error) {
            failed++;
            continue;
          }
          const applied = applyLabelToEntries(allItems, scan.match, scan.reading);
          allItems = applied.entries;
          labelNote = applied.note;
        }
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
                  labelPhoto: undefined,
                  labelNote,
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
        `Signal restored: Cloud Gemini split ${audited} offline note(s) into ${entries} entr${
          entries === 1 ? 'y' : 'ies'
        }. Review and confirm them below.`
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

    const nowMs = Date.now();
    const createdAt = new Date(nowMs).toISOString();
    const math = computeSafetyIntervals(
      prod,
      entry.crop,
      entry.sprayDate,
      formatIsoDate(new Date()),
      nowMs
    );
    const integrityHash = await computeRecordIntegrityHash({
      productId: prod.id,
      crop: entry.crop,
      plot: entry.plot,
      sprayDate: entry.sprayDate,
      safeHarvestDate: math.safeHarvestDate,
      createdAt,
    });
    await handleSaveRecord({
      id: `cloud-audit-${nowMs}-${index}`,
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
      sourceType: prod.sourceType ?? 'verified_table',
      confirmedByFarmer: true,
      integrityHash,
      syncStatus: 'pending_sync',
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

  useEffect(() => {
    void detectChromeNano().then(setNanoCap);
    void fetchShelfProducts().then(setShelfRecords);
    void fetchAllRecords().then((fetched) => {
      if (!manualCoverRef.current && fetched.some((r) => !r.id.startsWith('demo-'))) {
        setShowCover(false);
      }
      setRecords((prev) => {
        if (prev.length === 0) return fetched;
        const byId = new Map(fetched.map((r) => [r.id, r]));
        for (const r of prev) byId.set(r.id, r);
        const merged = [...byId.values()].sort((a, b) => b.sprayDate.localeCompare(a.sprayDate));
        saveLocalRecords(merged);
        return merged;
      });
    });
    void syncRemoteConfigProducts().then((res) => {
      // Preserve bundled citations/chemicalGroups when Remote Config supplies older rows
      const byDefault = new Map(DEFAULT_PRODUCTS.map((d) => [d.id, d]));
      const merged = res.products.map((p) => {
        const def = byDefault.get(p.id);
        return def
          ? {
              ...def,
              ...p,
              chemicalGroup: p.chemicalGroup ?? def.chemicalGroup,
              labelCitation: p.labelCitation ?? def.labelCitation,
            }
          : p;
      });
      for (const d of DEFAULT_PRODUCTS) {
        if (!merged.some((m) => m.id === d.id)) merged.push(d);
      }
      setBaseProducts(merged);
      setProductSource(res.source);
    });
  }, []);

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
      console.warn('[Haven] Nano download failed:', err);
    } finally {
      setDownloadingNano(false);
    }
  }

  function handleQueueOfflineEscalation(item: QueuedEscalationItem) {
    updateQueue((q) => [item, ...q]);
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

  const reviewCount = escalationQueue
    .filter((q) => q.status === 'awaiting_review')
    .reduce((n, q) => n + (q.resolvedItems?.length ?? 0), 0);
  const queuedCount = escalationQueue.filter((q) => q.status === 'queued_offline').length;
  const logBadge = reviewCount + queuedCount;

  const engine: { kind: 'nano' | 'cloud' | 'rules'; long: string; short: string; icon: LucideIcon } =
    nanoCap.status === 'available'
      ? { kind: 'nano', long: 'On-device AI · Gemini Nano', short: 'On-device', icon: Cpu }
      : firebaseRt.configured && isOnline
        ? { kind: 'cloud', long: 'Cloud AI · Gemini', short: 'Cloud', icon: Cloud }
        : { kind: 'rules', long: 'Offline rules engine', short: 'Rules', icon: ShieldCheck };
  const EngineIcon = engine.icon;
  const canDownloadNano =
    nanoCap.status === 'downloadable' || nanoCap.status === 'downloading' || downloadingNano;

  const current = NAV.find((n) => n.id === activeTab)!;

  function go(tab: Tab) {
    setActiveTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function markCoverEntered() {
    try {
      localStorage.setItem(COVER_ENTERED_KEY, '1');
    } catch {
      // Ignore
    }
    setCoverEnteredBefore(true);
    setShowCover(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function handleOpenDemoFromCover() {
    handleLoadDemoData();
    setActiveTab('farm');
    markCoverEntered();
  }

  function handleOpenBlankFromCover() {
    if (records.length > 0 && records.every((r) => r.id.startsWith('demo-'))) {
      saveLocalRecords([]);
      setRecords([]);
    }
    setActiveTab('farm');
    markCoverEntered();
  }

  function handleJumpFromCover(tab: 'log' | 'coop' | 'lab') {
    setActiveTab(tab);
    markCoverEntered();
  }

  function handleReopenCover() {
    manualCoverRef.current = true;
    setShowCover(true);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  if (showCover) {
    return (
      <FieldCover
        products={products}
        canReturnToLedger={records.length > 0 || coverEnteredBefore}
        isOnline={isOnline}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        engineLabel={engine.long}
        engineKind={engine.kind}
        canDownloadNano={canDownloadNano}
        downloadingNano={downloadingNano}
        nanoProgress={nanoProgress}
        onDownloadNano={() => void handleDownloadNano()}
        onOpenDemoFarm={handleOpenDemoFromCover}
        onOpenBlankLedger={handleOpenBlankFromCover}
        onReturnToLedger={markCoverEntered}
        onJumpToTab={handleJumpFromCover}
      />
    );
  }

  return (
    <div className="app">
      <aside className="sidebar no-print">
        <button
          type="button"
          className="brand brand-trigger"
          onClick={handleReopenCover}
          title="Open Haven field cover"
        >
          <BrandMark />
          <div>
            <div className="brand-name">Haven</div>
            <div className="brand-sub">Spray diary &amp; harvest safety</div>
          </div>
        </button>

        <nav className="nav" aria-label="Main">
          {NAV.slice(0, 4).map((n) => {
            const Icon = n.icon;
            return (
              <button
                key={n.id}
                type="button"
                className={`nav-item ${activeTab === n.id ? 'active' : ''}`}
                onClick={() => go(n.id)}
                aria-current={activeTab === n.id ? 'page' : undefined}
              >
                <Icon size={18} />
                {n.label}
                {n.id === 'log' && logBadge > 0 && <span className="nav-count">{logBadge}</span>}
              </button>
            );
          })}
          <span className="eyebrow nav-section">For judges &amp; builders</span>
          <button
            type="button"
            className={`nav-item ${activeTab === 'lab' ? 'active' : ''}`}
            onClick={() => go('lab')}
            aria-current={activeTab === 'lab' ? 'page' : undefined}
          >
            <Cpu size={18} />
            Under the hood
          </button>
        </nav>

        <div className="sidebar-foot">
          <span>
            <strong>Records only.</strong> Haven never tells you what to spray or how much. Safe
            dates come from label intervals, worked out by plain code.
          </span>
        </div>
      </aside>

      <div className="main">
        <header className="topbar no-print">
          <button
            type="button"
            className="topbar-brand topbar-brand-btn"
            onClick={handleReopenCover}
            title="Open Haven field cover"
          >
            <BrandMark />
            <span className="brand-name">Haven</span>
          </button>
          <span className="topbar-title">{current.title}</span>

          <div className="topbar-chips">
            <label className="region-select" title={activeRegion.regulatoryNote}>
              <Globe size={14} />
              <span className="sr-only">Market standard</span>
              <select
                value={regionId}
                onChange={(e) => setRegionId(e.target.value as RegionId)}
              >
                {REGION_LIST.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.shortBadge}
                  </option>
                ))}
              </select>
            </label>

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
                onClick={() => void handleDownloadNano()}
                title="Download Chrome's built-in Gemini Nano so Haven can run AI on this device, offline"
              >
                <Download size={14} />
                <span className="chip-label-long">
                  {downloadingNano
                    ? `Downloading Nano${nanoProgress !== null ? ` ${nanoProgress}%` : '…'}`
                    : 'Get on-device AI'}
                </span>
                <span className="chip-label-short">
                  {downloadingNano && nanoProgress !== null ? `${nanoProgress}%` : 'Nano'}
                </span>
              </button>
            ) : (
              <button
                type="button"
                className={`status-chip engine-${engine.kind}`}
                onClick={() => go('lab')}
                title="Which AI engine is handling your notes. Click for details."
              >
                <EngineIcon size={14} />
                <span className="chip-label-long">{engine.long}</span>
                <span className="chip-label-short">{engine.short}</span>
              </button>
            )}
            <button
              type="button"
              className="status-chip"
              onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              title={theme === 'light' ? 'Switch to dark slate theme' : 'Switch to archival paper theme'}
              aria-label="Toggle color theme"
            >
              {theme === 'light' ? <Moon size={13} /> : <Sun size={13} />}
            </button>
          </div>
        </header>

        <main className="content">
          {syncBanner && (
            <div className="banner no-print" role="status">
              <CheckCircle2 size={18} />
              <span>{syncBanner}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-icon"
                onClick={() => setSyncBanner(null)}
                aria-label="Dismiss"
              >
                <X size={16} />
              </button>
            </div>
          )}

          {activeTab === 'farm' && (
            <FarmHome
              records={records}
              products={products}
              reviewCount={reviewCount}
              onLog={() => go('log')}
              onReview={() => go('log')}
              onLoadDemoData={handleLoadDemoData}
              onDeleteRecord={handleDeleteRecord}
            />
          )}

          {activeTab === 'log' && (
            <>
              <div className="page-head">
                <div>
                  <h1>Log a spray</h1>
                  <p>
                    Say or type what you sprayed, or photograph the bottle. Haven fills in the
                    details, you check them, and the safe-to-harvest date comes straight from the
                    label.
                  </p>
                </div>
              </div>
              <ReviewQueue
                queue={escalationQueue}
                products={products}
                onConfirm={handleConfirmQueuedEntry}
                onDiscard={(id, idx) => removeQueuedEntry(id, idx, false)}
              />
              <SprayLogger
                products={products}
                existingRecords={records}
                region={activeRegion}
                isOnline={isOnline}
                queuedCount={queuedCount}
                onSaveRecord={handleSaveRecord}
                onAddShelfProduct={handleAddShelfProduct}
                onSaved={() => go('farm')}
                onQueueOfflineEscalation={handleQueueOfflineEscalation}
              />
            </>
          )}

          {activeTab === 'coop' && <CoopHub userRecords={records} products={products} />}

          {activeTab === 'passport' && (
            <BuyerReport records={records} region={activeRegion} isOnline={isOnline} />
          )}

          {activeTab === 'lab' && (
            <UnderTheHood
              products={products}
              productSource={productSource}
              region={activeRegion}
              nanoCap={nanoCap}
              firebaseConfigured={firebaseRt.configured}
              isOnline={isOnline}
              queue={escalationQueue}
              onProcessQueue={processOfflineEscalationQueue}
              onDeleteShelfProduct={handleDeleteShelfProduct}
            />
          )}
        </main>
      </div>

      <nav className="bottom-nav no-print" aria-label="Main">
        {NAV.map((n) => {
          const Icon = n.icon;
          return (
            <button
              key={n.id}
              type="button"
              className={`bottom-nav-item ${activeTab === n.id ? 'active' : ''}`}
              onClick={() => go(n.id)}
              aria-current={activeTab === n.id ? 'page' : undefined}
            >
              <Icon size={20} />
              {n.short}
              {n.id === 'log' && logBadge > 0 && <span className="nav-dot">{logBadge}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
export default App;
