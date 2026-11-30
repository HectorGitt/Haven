import { useEffect, useState } from 'react';
import {
  Cpu,
  Cloud,
  ShieldCheck,
  Activity,
  RefreshCw,
  Database,
  CheckCircle2,
  XCircle,
  Inbox,
  Trash2,
} from 'lucide-react';
import {
  getTelemetrySnapshot,
  subscribeTelemetry,
  type TelemetrySnapshot,
} from '../services/telemetry';
import { getFirebaseRuntime } from '../services/firebase';
import type { NanoCapabilities } from '../services/hybridAi';
import type { ProductEntry, QueuedEscalationItem, RegionPack } from '../types';
import type { LabelSource } from '../services/labels';
import { TestHarness } from './TestHarness';
import { MarketMark } from './MarketMark';

interface Props {
  products: ProductEntry[];
  productSource: LabelSource;
  region: RegionPack;
  nanoCap: NanoCapabilities;
  firebaseConfigured: boolean;
  isOnline: boolean;
  queue: QueuedEscalationItem[];
  onProcessQueue: () => Promise<void>;
  onDeleteShelfProduct: (id: string) => Promise<void>;
}

function Check({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="review-item" style={{ background: 'var(--surface)' }}>
      <div className="review-fields">
        <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {ok ? (
            <CheckCircle2 size={16} className="text-safe" />
          ) : (
            <XCircle size={16} className="text-wait" />
          )}
          {label}
        </strong>
        <span>{detail}</span>
      </div>
    </li>
  );
}

export function UnderTheHood({
  products,
  productSource,
  region,
  nanoCap,
  firebaseConfigured,
  isOnline,
  queue,
  onProcessQueue,
  onDeleteShelfProduct,
}: Props) {
  const [snap, setSnap] = useState<TelemetrySnapshot>(() => getTelemetrySnapshot());
  const [syncing, setSyncing] = useState(false);
  useEffect(() => subscribeTelemetry(setSnap), []);

  const rt = getFirebaseRuntime();
  const queued = queue.filter((q) => q.status === 'queued_offline');
  const reviewing = queue.filter((q) => q.status === 'awaiting_review');
  const done = queue.filter((q) => q.status === 'resolved');
  const shelfCount = products.filter((p) => p.sourceType === 'grower_bottle_label').length;
  const verifiedCount = products.length - shelfCount;

  async function runQueue() {
    setSyncing(true);
    try {
      await onProcessQueue();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Under the hood</h1>
          <p>
            How Haven splits the work between Gemini Nano on this device and Gemini in the cloud,
            both through the Firebase AI Logic hybrid SDK. The safety dates never come from AI.
          </p>
        </div>
      </div>

      <div className="route-legend">
        <div className="route-card nano">
          <h3>
            <Cpu size={16} /> On-device
          </h3>
          <p>
            Short field notes and diary questions. <code>PREFER_ON_DEVICE</code> with a JSON{' '}
            <code>responseConstraint</code>. Free, private, works with no signal.
          </p>
          <span className="count">{snap.onDeviceCount}</span>
          <span className="small muted">
            calls{snap.avgOnDeviceMs > 0 ? ` · ${snap.avgOnDeviceMs} ms avg` : ''}
          </span>
        </div>
        <div className="route-card cloud">
          <h3>
            <Cloud size={16} /> Cloud
          </h3>
          <p>
            Mixed tank notes, unknown products and buyer summaries. <code>ONLY_IN_CLOUD</code> with a{' '}
            <code>Schema.object</code> response schema.
          </p>
          <span className="count">{snap.cloudCount}</span>
          <span className="small muted">
            calls{snap.avgCloudMs > 0 ? ` · ${snap.avgCloudMs} ms avg` : ''}
          </span>
        </div>
        <div className="route-card rules">
          <h3>
            <ShieldCheck size={16} /> Safety net
          </h3>
          <p>
            Not an engine: with no model and no signal, plain matching drafts the note and anything
            hard waits for Cloud Gemini, so the diary never stops working.
          </p>
          <span className="count">{snap.fallbackCount}</span>
          <span className="small muted">calls</span>
        </div>
      </div>

      <div className="log-layout">
        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">
                <Activity size={18} /> Live call log
              </h2>
              <p className="card-sub">
                Every AI call this session: which engine answered, the mode requested, the time
                taken and the raw structured output.
              </p>
            </div>
          </div>
          {snap.events.length === 0 ? (
            <div className="empty">
              <span className="empty-art">
                <Activity size={24} />
              </span>
              <p>No calls yet. Log a spray, ask your diary, or run the benchmark below.</p>
            </div>
          ) : (
            <div className="event-list">
              {snap.events.map((ev, idx) => (
                <div key={`${ev.timestamp}-${idx}`} className="event">
                  <div className="event-head">
                    <strong>{ev.modelLabel}</strong>
                    <code>{ev.inferenceModeUsed}</code>
                    <span className="muted">{ev.latencyMs} ms</span>
                    <span className="muted small">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="event-reason">{ev.reason}</p>
                  {ev.rawJsonPreview && <pre className="event-json">{ev.rawJsonPreview}</pre>}
                </div>
              ))}
            </div>
          )}
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <section className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Engine check
            </h2>
            <ul className="review-items">
              <Check
                ok={nanoCap.status === 'available'}
                label="Gemini Nano on this device"
                detail={
                  nanoCap.status === 'available'
                    ? `Ready (${nanoCap.apiVariant})`
                    : nanoCap.status === 'downloadable' || nanoCap.status === 'downloading'
                      ? 'Supported. Use "Get on-device AI" in the top bar to download it.'
                      : 'Not available in this browser. Haven falls back to the cloud or offline rules.'
                }
              />
              <Check
                ok={firebaseConfigured}
                label="Firebase AI Logic, App Check, Firestore"
                detail={
                  firebaseConfigured
                    ? `Connected · cloud model ${rt.cloudModelName}`
                    : 'Not configured in this build (local demo mode).'
                }
              />
              <Check
                ok={productSource !== 'bundled'}
                label="Label table from Firestore"
                detail={`${verifiedCount} sourced labels${shelfCount ? ` + ${shelfCount} on your shelf` : ''}, ${
                  productSource === 'firestore'
                    ? 'live: corrections reach this phone at once'
                    : productSource === 'firestore_cached'
                      ? 'saved on this phone for offline use'
                      : 'built-in copy until the first sync'
                }`}
              />
              <Check
                ok={isOnline}
                label="Network"
                detail={isOnline ? 'Online' : 'Offline. On-device and rules paths only.'}
              />
            </ul>
          </section>

          <section className="card">
            <div className="card-head" style={{ marginBottom: 12 }}>
              <div>
                <h2 className="card-title">
                  <Inbox size={18} /> Offline queue
                </h2>
                <p className="card-sub">Notes saved with no signal, waiting for Cloud Gemini.</p>
              </div>
              {queued.length > 0 && isOnline && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={syncing}
                  onClick={() => void runQueue()}
                >
                  <RefreshCw size={14} />
                  {syncing ? 'Sending…' : 'Send now'}
                </button>
              )}
            </div>
            <div className="stat-grid">
              <div className="stat">
                <span>Waiting for signal</span>
                <strong className={queued.length ? 'text-wait' : ''}>{queued.length}</strong>
              </div>
              <div className="stat">
                <span>Needs your check</span>
                <strong className={reviewing.length ? 'text-wait' : ''}>{reviewing.length}</strong>
              </div>
              <div className="stat">
                <span>Done</span>
                <strong>{done.length}</strong>
              </div>
            </div>
          </section>
        </div>
      </div>

      <TestHarness products={products} />

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">
              <Database size={18} /> Label table ({verifiedCount} sourced
              {shelfCount > 0 ? ` + ${shelfCount} shelf` : ''})
            </h2>
            <p className="card-sub">
              Every row cites a registered product label (or your confirmed physical bottle). This
              table—never the AI—sets every safe harvest date. Pack: {region.standardName}.
            </p>
          </div>
          <span className="badge badge-neutral">
            {productSource === 'firestore'
              ? 'Live from Firestore'
              : productSource === 'firestore_cached'
                ? 'Saved on this phone'
                : 'Built-in copy'}
          </span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Product</th>
                <th>Active ingredient &amp; group</th>
                <th>WHO</th>
                <th>Wait / re-entry</th>
                <th>Export</th>
                <th>Source / crop waits</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.commonBrands.slice(0, 3).join(', ')}</strong>
                    <span className="sub">
                      {p.category}
                      {p.sourceType === 'grower_bottle_label' ? ' · Your Farm Shelf' : ''}
                    </span>
                  </td>
                  <td>
                    {p.activeIngredient}
                    {p.chemicalGroup && <span className="sub">{p.chemicalGroup}</span>}
                  </td>
                  <td>
                    <span className={`who who-${p.whoClass.toLowerCase()}`}>{p.whoClass}</span>
                  </td>
                  <td>
                    <strong>{p.defaultPhiDays} d</strong> / {p.reiHours} h
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        p.markets.euExportAllowed ? 'badge-safe' : 'badge-restricted'
                      }`}
                    >
                      EU <MarketMark ok={p.markets.euExportAllowed} />
                    </span>{' '}
                    <span
                      className={`badge ${
                        p.markets.usEpaAllowed ? 'badge-safe' : 'badge-restricted'
                      }`}
                    >
                      US <MarketMark ok={p.markets.usEpaAllowed} />
                    </span>
                    {p.markets.omriOrganic && (
                      <>
                        {' '}
                        <span className="badge badge-organic">Organic</span>
                      </>
                    )}
                  </td>
                  <td className="small muted">
                    {p.labelCitation && (
                      <div style={{ color: 'var(--ink-2)', fontWeight: 550 }}>
                        {p.labelCitation}
                      </div>
                    )}
                    <div>
                      {Object.entries(p.cropPhiDays)
                        .map(([c, d]) => `${c} ${d} d`)
                        .join(' · ')}
                    </div>
                    {p.sourceType === 'grower_bottle_label' && (
                      <button
                        type="button"
                        className="btn btn-danger-ghost btn-sm"
                        style={{ marginTop: 4, height: 26, padding: '0 8px' }}
                        onClick={() => void onDeleteShelfProduct(p.id)}
                      >
                        <Trash2 size={12} /> Remove from shelf
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
