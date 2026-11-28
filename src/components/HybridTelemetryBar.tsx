import { useEffect, useState } from 'react';
import {
  Activity,
  Cpu,
  Cloud,
  ChevronDown,
  ChevronUp,
  RefreshCw,
} from 'lucide-react';
import {
  getTelemetrySnapshot,
  subscribeTelemetry,
  type TelemetrySnapshot,
} from '../services/telemetry';
import type { QueuedEscalationItem } from '../types';

interface Props {
  queue: QueuedEscalationItem[];
  isOnline: boolean;
  onProcessQueue: () => Promise<void>;
}

export function HybridTelemetryBar({ queue, isOnline, onProcessQueue }: Props) {
  const [snap, setSnap] = useState<TelemetrySnapshot>(() => getTelemetrySnapshot());
  const [expanded, setExpanded] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => subscribeTelemetry(setSnap), []);

  const pendingQueue = queue.filter((q) => q.status === 'queued_offline');

  async function handleManualSync() {
    setSyncing(true);
    try {
      await onProcessQueue();
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="xray-bar no-print">
      <div className="xray-summary">
        <div className="xray-metrics">
          <span className="xray-title">
            <Activity size={14} />
            Hybrid AI Telemetry
          </span>
          <span className="xray-stat stat-local">
            <Cpu size={13} />
            Local: <strong>{snap.onDeviceCount + snap.fallbackCount}</strong>
            {snap.avgOnDeviceMs > 0 && <em>({snap.avgOnDeviceMs}ms avg)</em>}
            <span className="zero-cost">$0.00 • ~{snap.estimatedCloudTokensSaved} tok saved</span>
          </span>
          <span className="xray-stat stat-cloud">
            <Cloud size={13} />
            Cloud Escalations: <strong>{snap.cloudCount}</strong>
            {snap.avgCloudMs > 0 && <em>({snap.avgCloudMs}ms avg)</em>}
          </span>
          {pendingQueue.length > 0 && (
            <span className="xray-queue-badge">
              {pendingQueue.length} Queued Offline Audit{pendingQueue.length > 1 ? 's' : ''}
              {isOnline && (
                <button
                  type="button"
                  className="btn-inline-sync"
                  disabled={syncing}
                  onClick={() => void handleManualSync()}
                >
                  <RefreshCw size={11} />
                  {syncing ? 'Auditing...' : 'Run Now'}
                </button>
              )}
            </span>
          )}
        </div>

        <button
          type="button"
          className="xray-toggle"
          onClick={() => setExpanded((v) => !v)}
        >
          SDK Inspector
          {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>

      {expanded && (
        <div className="xray-drawer">
          {snap.events.length === 0 ? (
            <p className="muted-sm" style={{ margin: 0 }}>
              No AI calls recorded in this session yet. Parse a spray entry or run the 25-Test Harness to inspect live routing metadata.
            </p>
          ) : (
            <div className="xray-event-list">
              {snap.events.map((ev, idx) => (
                <div key={`${ev.timestamp}-${idx}`} className="xray-event">
                  <div className="xray-event-head">
                    <strong>{ev.modelLabel}</strong>
                    <span>Mode: <code>{ev.inferenceModeUsed}</code></span>
                    <span>{ev.latencyMs}ms</span>
                    <span className="muted-sm">{ev.reason}</span>
                  </div>
                  {ev.rawJsonPreview && (
                    <pre className="xray-json">{ev.rawJsonPreview}</pre>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
