import { useEffect, useState, useMemo } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  ShieldAlert,
  Truck,
  Lock,
  Radio,
  Copy,
  Check,
  LogOut,
  Plus,
  Repeat,
} from 'lucide-react';
import type {
  CoopMemberLot,
  CoopSession,
  MarketTarget,
  ProductEntry,
  SprayRecord,
} from '../types';
import { addDaysIso, formatDisplayDate, formatIsoDate, summarizePlots } from '../engine/safetyMath';
import { makeQuickSyncHash } from '../services/telemetry';
import {
  ensureMembership,
  generateCoopCode,
  joinOrCreateCoopRoom,
  leaveCoopRoom,
  loadCoopSession,
  normalizeCoopCode,
  removeMember,
  saveCoopSession,
  setMemberRole,
  subscribeCoopLots,
  subscribeCoopMembers,
  syncPlotsToCoopRoom,
  type CoopMember,
  type CoopRole,
} from '../services/coop';
import { getFirebaseRuntime } from '../services/firebase';
import { CropIcon } from './CropIcon';

interface Props {
  userRecords: SprayRecord[];
  products: ProductEntry[];
}

function buildBaselineMemberLots(): CoopMemberLot[] {
  const today = formatIsoDate(new Date());
  return [
    {
      id: 'coop-m1',
      growerName: 'Maria Santos',
      farmCode: 'FARM-04',
      plot: 'Terrace 2',
      crop: 'tomato',
      estimatedKg: 4200,
      lastProduct: 'Amistar (azoxystrobin)',
      lastSprayDate: addDaysIso(today, -6),
      safeHarvestDate: addDaysIso(today, -5),
      daysRemaining: 0,
      status: 'SAFE',
      euExportEligible: true,
      usEpaEligible: true,
      omriOrganicEligible: false,
      integrityHash: makeQuickSyncHash('coop-m1'),
      isSample: true,
    },
    {
      id: 'coop-m2',
      growerName: 'Kofi Mensah',
      farmCode: 'FARM-09',
      plot: 'River Block',
      crop: 'tomato',
      estimatedKg: 3800,
      lastProduct: 'Dithane M-45 (mancozeb)',
      lastSprayDate: addDaysIso(today, -9),
      safeHarvestDate: addDaysIso(today, -4),
      daysRemaining: 0,
      status: 'SAFE',
      euExportEligible: false,
      usEpaEligible: true,
      omriOrganicEligible: false,
      integrityHash: makeQuickSyncHash('coop-m2'),
      isSample: true,
    },
    {
      id: 'coop-m3',
      growerName: 'Elena Vance',
      farmCode: 'FARM-12',
      plot: 'High Tunnel 3',
      crop: 'strawberry',
      estimatedKg: 2600,
      lastProduct: 'Entrust (spinosad)',
      lastSprayDate: addDaysIso(today, -4),
      safeHarvestDate: addDaysIso(today, -3),
      daysRemaining: 0,
      status: 'SAFE',
      euExportEligible: true,
      usEpaEligible: true,
      omriOrganicEligible: true,
      integrityHash: makeQuickSyncHash('coop-m3'),
      isSample: true,
    },
    {
      id: 'coop-m4',
      growerName: 'Ibrahim Musa',
      farmCode: 'FARM-19',
      plot: 'South Strip',
      crop: 'beans',
      estimatedKg: 3100,
      lastProduct: 'Karate Zeon (lambda-cyhalothrin)',
      lastSprayDate: addDaysIso(today, -5),
      safeHarvestDate: addDaysIso(today, 9),
      daysRemaining: 9,
      status: 'WAIT',
      euExportEligible: true,
      usEpaEligible: true,
      omriOrganicEligible: false,
      integrityHash: makeQuickSyncHash('coop-m4'),
      isSample: true,
    },
  ];
}

const MARKETS: { id: MarketTarget; label: string; hint: string }[] = [
  { id: 'eu_export', label: 'EU export', hint: 'EU residue limits (EFSA)' },
  { id: 'us_epa', label: 'US buyer', hint: 'US EPA tolerances' },
  { id: 'domestic', label: 'Local market', hint: 'Label waiting period only' },
  { id: 'organic_omri', label: 'Organic', hint: 'OMRI-listed inputs only' },
];

export function CoopHub({ userRecords, products }: Props) {
  const [targetMarket, setTargetMarket] = useState<MarketTarget>('eu_export');
  const [session, setSession] = useState<CoopSession | null>(() => loadCoopSession());
  const [liveLots, setLiveLots] = useState<CoopMemberLot[]>([]);
  const [liveMode, setLiveMode] = useState<'firestore' | 'local'>('local');
  const [showSamples, setShowSamples] = useState<boolean>(() => !loadCoopSession());

  // Join / Create form state
  const [codeInput, setCodeInput] = useState('');
  const [growerInput, setGrowerInput] = useState('Adebayo Farms');
  const [farmCodeInput, setFarmCodeInput] = useState('FARM-01');
  const [coopNameInput, setCoopNameInput] = useState('GreenValley Growers Co-op');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [members, setMembers] = useState<CoopMember[]>([]);
  const [myRole, setMyRole] = useState<CoopRole | null>(null);

  const userPlots = useMemo(
    () => summarizePlots(userRecords, formatIsoDate(new Date()), products),
    [userRecords, products]
  );

  // Sync user's confirmed plots into the active Co-op room whenever records change
  useEffect(() => {
    if (!session) return;
    void syncPlotsToCoopRoom(session, userPlots);
  }, [session, userPlots]);

  // Subscribe to real-time updates in the active Co-op room
  useEffect(() => {
    if (!session) {
      setLiveLots([]);
      return;
    }
    // Only members can read a room's lots: make sure this grower is one first.
    let unsubLots: (() => void) | null = null;
    let unsubMembers: (() => void) | null = null;
    let cancelled = false;
    void ensureMembership(session).then((role) => {
      if (cancelled) return;
      setMyRole(role);
      unsubLots = subscribeCoopLots(session.code, (lots, src) => {
        setLiveLots(lots);
        setLiveMode(src);
      });
      unsubMembers = subscribeCoopMembers(session.code, (list) => {
        setMembers(list);
        const uid = getFirebaseRuntime().auth?.currentUser?.uid;
        const me = list.find((m) => m.uid === uid);
        if (me) setMyRole(me.role);
      });
    });
    return () => {
      cancelled = true;
      unsubLots?.();
      unsubMembers?.();
    };
  }, [session]);

  async function handleJoinOrCreate(codeToUse: string, customCoopName?: string) {
    setJoining(true);
    setJoinError(null);
    try {
      const res = await joinOrCreateCoopRoom({
        code: codeToUse,
        coopName: customCoopName,
        growerName: growerInput,
        farmCode: farmCodeInput,
      });
      setSession(res.session);
      setLiveMode(res.mode);
      setShowSamples(false);
      await syncPlotsToCoopRoom(res.session, userPlots);
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : String(err));
    } finally {
      setJoining(false);
    }
  }

  async function handleLeaveRoom() {
    if (session) await leaveCoopRoom(session.code);
    saveCoopSession(null);
    setSession(null);
    setLiveLots([]);
    setMembers([]);
    setMyRole(null);
    setShowSamples(true);
  }

  function handleCopyCode() {
    if (!session) return;
    void navigator.clipboard?.writeText(session.code);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  // Fallback local lots when not in a live Co-op room yet
  const soloUserLots: CoopMemberLot[] = userPlots.map((p, idx) => ({
    id: `you-${idx}`,
    growerName: 'Your farm',
    farmCode: 'YOU-01',
    plot: p.plot,
    crop: p.crop,
    estimatedKg: Math.max(100, Math.round((p.plotAreaHa || 1) * 1200)),
    lastProduct: p.latestRecord.productName,
    lastSprayDate: p.latestRecord.sprayDate,
    safeHarvestDate: p.safeHarvestDate,
    daysRemaining: p.daysRemaining,
    repeatSprays14d: p.repeatWarning?.count14d ?? 1,
    status: p.status,
    euExportEligible: p.euExportEligible,
    usEpaEligible: p.usEpaEligible,
    omriOrganicEligible: p.omriOrganicEligible,
    integrityHash: p.latestRecord.integrityHash,
    isCurrentUser: true,
  }));

  const baseLots = session ? liveLots : soloUserLots;
  const allLots = showSamples ? [...baseLots, ...buildBaselineMemberLots()] : baseLots;

  function gate(lot: CoopMemberLot): { kind: 'cleared' | 'waiting' | 'held'; reason: string } {
    if (lot.daysRemaining > 0) {
      return {
        kind: 'waiting',
        reason: `Wait ${lot.daysRemaining} day${lot.daysRemaining === 1 ? '' : 's'}`,
      };
    }
    if (targetMarket === 'eu_export' && !lot.euExportEligible) {
      return { kind: 'held', reason: 'Held: not allowed in the EU' };
    }
    if (targetMarket === 'us_epa' && !lot.usEpaEligible) {
      return { kind: 'held', reason: 'Held: no US tolerance' };
    }
    if (targetMarket === 'organic_omri' && !lot.omriOrganicEligible) {
      return { kind: 'held', reason: 'Held: not organic' };
    }
    return { kind: 'cleared', reason: 'Cleared to load' };
  }

  const decided = allLots.map((l) => ({ lot: l, g: gate(l) }));
  const cleared = decided.filter((d) => d.g.kind === 'cleared');
  const clearedKg = cleared.reduce((s, d) => s + d.lot.estimatedKg, 0);
  const totalKg = allLots.reduce((s, l) => s + l.estimatedKg, 0);
  const held = decided.filter((d) => d.g.kind !== 'cleared');
  const market = MARKETS.find((m) => m.id === targetMarket)!;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Co-op gate</h1>
          <p>
            Before a shared truck or export container is loaded, check every member's lot against
            the buyer's rules. One non-compliant lot can get a whole shipment rejected.
          </p>
        </div>
      </div>

      {/* Live Multi-Device Co-op Room Card */}
      <section className="card coop-room-card">
        {session ? (
          <div className="coop-live-bar">
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="badge badge-safe">
                  <Radio size={12} />
                  {liveMode === 'firestore' ? 'Live Firestore room' : 'Live local room'}
                </span>
                <strong style={{ fontSize: '1.05rem' }}>{session.coopName}</strong>
              </div>
              <p className="small muted" style={{ marginTop: 4 }}>
                Signed in as <strong>{session.growerName}</strong> ({session.farmCode}). Open Haven
                on a second phone or laptop and enter this code to watch member lots update live.
              </p>
            </div>

            <div className="coop-code-actions">
              <button
                type="button"
                className="coop-code-pill"
                onClick={handleCopyCode}
                title="Copy 6-character Co-op join code"
              >
                <span>Code</span>
                <code>{session.code}</code>
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void handleLeaveRoom()}
                title="Leave this Co-op room"
              >
                <LogOut size={14} />
                Leave
              </button>
            </div>
          </div>
        ) : null}
        {session && members.length > 0 && (
          <CoopMembers
            code={session.code}
            members={members}
            myRole={myRole}
            myUid={getFirebaseRuntime().auth?.currentUser?.uid ?? null}
          />
        )}
        {session ? null : (
          <div>
            <div className="card-head" style={{ marginBottom: 14 }}>
              <div>
                <h2 className="card-title">
                  <Radio size={18} /> Join or start a live Co-op room
                </h2>
                <p className="card-sub">
                  Share a 6-character code across member phones and the packhouse desk. Every
                  confirmed plot syncs here in real time.
                </p>
              </div>
            </div>

            <div className="draft-grid" style={{ marginBottom: 12 }}>
              <label className="field">
                <span>Your farm or grower name</span>
                <input
                  className="input"
                  type="text"
                  value={growerInput}
                  onChange={(e) => setGrowerInput(e.target.value)}
                  placeholder="e.g. Adebayo Farms"
                />
              </label>
              <label className="field">
                <span>Member / lot code</span>
                <input
                  className="input"
                  type="text"
                  value={farmCodeInput}
                  onChange={(e) => setFarmCodeInput(e.target.value)}
                  placeholder="e.g. FARM-01"
                />
              </label>
              <label className="field">
                <span>Have a Co-op code?</span>
                <input
                  className="input mono"
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(normalizeCoopCode(e.target.value))}
                  placeholder="e.g. OYO204"
                />
              </label>
              <label className="field">
                <span>Co-op name (if starting new)</span>
                <input
                  className="input"
                  type="text"
                  value={coopNameInput}
                  onChange={(e) => setCoopNameInput(e.target.value)}
                  placeholder="e.g. Valley Tomato Co-op"
                />
              </label>
            </div>

            {joinError && (
              <p className="small text-alert" style={{ marginBottom: 10 }}>
                {joinError}
              </p>
            )}

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={joining || codeInput.trim().length < 4}
                onClick={() => void handleJoinOrCreate(codeInput, coopNameInput)}
              >
                Join code {codeInput ? `“${codeInput}”` : ''}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={joining}
                onClick={() => void handleJoinOrCreate(generateCoopCode(), coopNameInput)}
              >
                <Plus size={16} />
                Create new 6-letter code
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-head" style={{ marginBottom: 12 }}>
          <div>
            <h2 className="card-title">
              <Truck size={18} /> Where is this load going?
            </h2>
            <p className="card-sub">{market.hint}</p>
          </div>
          <label className="small muted" style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showSamples}
              onChange={(e) => setShowSamples(e.target.checked)}
            />
            Include 4 demo member lots
          </label>
        </div>
        <div className="segmented" role="tablist" aria-label="Destination market">
          {MARKETS.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={targetMarket === m.id}
              className={targetMarket === m.id ? 'active' : ''}
              onClick={() => setTargetMarket(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
      </section>

      <div className="stat-grid">
        <div className="stat">
          <span>
            <Truck size={14} /> Ready to load
          </span>
          <strong className="text-safe">{(clearedKg / 1000).toFixed(1)} t</strong>
          <small>of {(totalKg / 1000).toFixed(1)} t across all lots</small>
        </div>
        <div className="stat">
          <span>
            <CheckCircle2 size={14} /> Lots cleared
          </span>
          <strong>
            {cleared.length}
            <span className="muted" style={{ display: 'inline', fontSize: '1rem' }}>
              {' '}
              / {allLots.length}
            </span>
          </strong>
          <small>for {market.label.toLowerCase()}</small>
        </div>
        <div className="stat">
          <span>
            <ShieldAlert size={14} /> Kept off the truck
          </span>
          <strong className={held.length > 0 ? 'text-alert' : 'text-safe'}>{held.length}</strong>
          <small>{held.length === 0 ? 'Every lot passes' : 'still waiting or not allowed'}</small>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">
              <Users size={18} /> Member lots ({allLots.length})
            </h2>
            <p className="card-sub">
              {session
                ? `Live lots synced to room ${session.code}.${
                    showSamples ? ' Demo lots are badged Sample.' : ''
                  }`
                : 'Start or join a live Co-op code above so multiple phones update this gate in real time.'}
            </p>
          </div>
        </div>
        {allLots.length === 0 ? (
          <div className="empty">
            <span className="empty-art">
              <Users size={24} />
            </span>
            <h3>No member lots in room {session?.code} yet</h3>
            <p>Log and confirm a spray on this device or another phone joined to {session?.code}.</p>
          </div>
        ) : (
          <div className="lot-list">
            {decided.map(({ lot, g }) => (
              <div
                key={lot.id}
                className={`lot is-${g.kind} ${lot.isCurrentUser ? 'is-you' : ''}`}
              >
                <div className="lot-who">
                  <strong>
                    {lot.growerName} ({lot.farmCode}){' '}
                    {lot.isSample ? (
                      <span className="sample-tag">Sample</span>
                    ) : (
                      <span className="badge badge-safe" style={{ padding: '1px 7px', fontSize: '0.68rem' }}>
                        Live
                      </span>
                    )}
                  </strong>
                  <span>
                    <CropIcon crop={lot.crop} /> {lot.plot} · {lot.crop} ·{' '}
                    {lot.estimatedKg.toLocaleString()} kg
                  </span>
                </div>
                <div className="lot-detail">
                  <span>
                    Last spray <b>{lot.lastProduct.split(' (')[0]}</b>
                  </span>
                  <span>
                    Safe from <b>{formatDisplayDate(lot.safeHarvestDate)}</b>
                  </span>
                  {typeof lot.repeatSprays14d === 'number' && lot.repeatSprays14d >= 2 && (
                    <span className="badge badge-wait" title="Repeated active/class within 14 days">
                      <Repeat size={11} /> {lot.repeatSprays14d}× in 14d
                    </span>
                  )}
                  <span className="hash" title={lot.integrityHash}>
                    <Lock size={11} />
                    {lot.integrityHash.slice(0, 10)}
                  </span>
                </div>
                <span
                  className={`badge ${
                    g.kind === 'cleared'
                      ? 'badge-safe'
                      : g.kind === 'waiting'
                        ? 'badge-wait'
                        : 'badge-restricted'
                  }`}
                >
                  {g.kind === 'cleared' ? (
                    <CheckCircle2 size={13} />
                  ) : g.kind === 'waiting' ? (
                    <Clock size={13} />
                  ) : (
                    <ShieldAlert size={13} />
                  )}
                  {g.reason}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

const ROLE_LABEL: Record<CoopRole, string> = {
  manager: 'Manager',
  grower: 'Grower',
  inspector: 'Inspector',
};

const ROLE_HINT: Record<CoopRole, string> = {
  manager: 'Runs the room: renames it, changes roles, removes members',
  grower: 'Shares their own plots',
  inspector: 'Sees every lot, shares nothing (packhouse, buyer, auditor)',
};

/** Who is in the room. Managers can change roles and remove members. */
function CoopMembers({
  code,
  members,
  myRole,
  myUid,
}: {
  code: string;
  members: CoopMember[];
  myRole: CoopRole | null;
  myUid: string | null;
}) {
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isManager = myRole === 'manager';

  async function act(uid: string, fn: () => Promise<void>) {
    setBusyUid(uid);
    setError(null);
    try {
      await fn();
    } catch (err) {
      console.warn('[Haven] Member change failed:', err);
      setError('That change did not go through. Check your signal and try again.');
    } finally {
      setBusyUid(null);
    }
  }

  return (
    <div className="coop-members">
      <p className="eyebrow">
        Members · {members.length}
        {myRole && <> · you are {ROLE_LABEL[myRole].toLowerCase()}</>}
      </p>
      <ul>
        {members.map((m) => (
          <li key={m.uid}>
            <span className="coop-member-name">
              {m.growerName}
              {m.uid === myUid && <span className="muted"> (you)</span>}
            </span>
            {isManager && m.uid !== myUid ? (
              <span className="coop-member-actions">
                <select
                  className="select select-sm"
                  aria-label={`Role for ${m.growerName}`}
                  value={m.role}
                  disabled={busyUid === m.uid}
                  onChange={(e) => void act(m.uid, () => setMemberRole(code, m.uid, e.target.value as CoopRole))}
                >
                  {(Object.keys(ROLE_LABEL) as CoopRole[]).map((r) => (
                    <option key={r} value={r} title={ROLE_HINT[r]}>
                      {ROLE_LABEL[r]}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={busyUid === m.uid}
                  onClick={() => void act(m.uid, () => removeMember(code, m.uid))}
                  aria-label={`Remove ${m.growerName} from the room`}
                >
                  Remove
                </button>
              </span>
            ) : (
              <span className={`badge role-${m.role}`} title={ROLE_HINT[m.role]}>
                {ROLE_LABEL[m.role]}
              </span>
            )}
          </li>
        ))}
      </ul>
      {error && (
        <p className="small account-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
