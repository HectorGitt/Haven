import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, LogOut, Phone, ShieldCheck, Trash2, X } from 'lucide-react';
import type { ConfirmationResult } from 'firebase/auth';
import {
  confirmPhoneCode,
  deleteMyAccount,
  exportMyData,
  linkWithGoogle,
  sendPhoneCode,
  signOutAndClear,
  unsentRecordCount,
  type AccountInfo,
  type LinkResult,
} from '../services/account';

/** Phone sign-in sends paid SMS; it shows only when switched on for this build. */
const PHONE_SIGNIN = import.meta.env.VITE_ENABLE_PHONE_SIGNIN === 'true';

interface Props {
  open: boolean;
  account: AccountInfo;
  isOnline: boolean;
  onClose: () => void;
  /** Called after linking or switching accounts, so the app reloads the diary. */
  onAccountChanged: (result: Extract<LinkResult, { ok: true }>) => void;
}

/**
 * "Save your diary": link the anonymous account to Google or a phone number, so the
 * diary survives a lost phone and opens on another one. Signed in: sign out of this
 * phone (for shared phones), which removes this phone's copy only.
 */
export function AccountPanel({ open, account, isOnline, onClose, onAccountChanged }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [deleteWord, setDeleteWord] = useState('');

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  useEffect(() => {
    if (!open) {
      setError(null);
      setDone(null);
      setCode('');
      setConfirmation(null);
    }
  }, [open]);

  function finish(res: LinkResult) {
    if (!res.ok) {
      setError(res.reason);
      return;
    }
    setDone(
      res.switched
        ? `Signed in to your existing account.${res.copied > 0 ? ` ${res.copied} record${res.copied === 1 ? '' : 's'} from this phone ${res.copied === 1 ? 'was' : 'were'} added to it.` : ''}`
        : 'Your diary is saved to your account. If you lose this phone, sign in on another one to get it back.'
    );
    onAccountChanged(res);
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  }

  const unsent = unsentRecordCount();

  return (
    <dialog ref={ref} className="account-dialog" onClose={onClose} aria-labelledby="account-title">
      <div className="account-head">
        <h2 id="account-title">{account.anonymous ? 'Save your diary' : 'Your account'}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <X size={18} />
        </button>
      </div>

      {done ? (
        <div className="alert alert-safe" role="status">
          <CheckCircle2 size={18} />
          <div className="alert-body">
            <span>{done}</span>
            <div>
              <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        </div>
      ) : account.anonymous ? (
        <>
          <p className="muted account-lead">
            Right now your spray diary lives only on this phone. Link it to your Google account
            {PHONE_SIGNIN ? ' or phone number' : ''}, and it stays safe if the phone is lost or
            reset. You can then open it on another phone.
          </p>
          {!isOnline && (
            <p className="small account-warn">Needs signal. Your diary is safe on this phone until then.</p>
          )}

          <button
            type="button"
            className="btn btn-lg btn-secondary account-google"
            disabled={busy || !isOnline}
            onClick={() => void run(async () => finish(await linkWithGoogle()))}
          >
            <GoogleMark /> Continue with Google
          </button>

          {PHONE_SIGNIN && (
            <>
          <div className="account-or">
            <span>or with your phone number</span>
          </div>

          {!confirmation ? (
            <form
              className="account-row"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  const res = await sendPhoneCode(phone, 'recaptcha-container');
                  if (res.ok) setConfirmation(res.confirmation);
                  else setError(res.reason);
                });
              }}
            >
              <label className="field account-grow">
                <span>Phone number</span>
                <input
                  className="input"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+234 803 123 4567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </label>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || !isOnline || phone.replace(/\D/g, '').length < 8}
              >
                <Phone size={16} /> Send code
              </button>
            </form>
          ) : (
            <form
              className="account-row"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => finish(await confirmPhoneCode(confirmation, code)));
              }}
            >
              <label className="field account-grow">
                <span>Code from the SMS sent to {phone}</span>
                <input
                  className="input"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                />
              </label>
              <button type="submit" className="btn btn-primary" disabled={busy || code.length < 6}>
                <ShieldCheck size={16} /> Confirm
              </button>
            </form>
          )}
          <div id="recaptcha-container" />
            </>
          )}
        </>
      ) : (
        <>
          <p className="account-who">
            Signed in as <strong>{account.label}</strong>
          </p>
          <p className="muted">
            Your diary is saved to this account and opens on any phone you sign in on.
          </p>
          <div className="account-signout">
            <p className="small muted">
              On a shared phone? Signing out removes the diary from this phone only. It stays in
              your account.
            </p>
            {unsent > 0 && (
              <p className="small account-warn">
                {unsent} record{unsent === 1 ? ' has' : 's have'} not reached your account yet.
                Connect to the internet first, or {unsent === 1 ? 'it' : 'they'} will be lost.
              </p>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busy || unsent > 0}
              onClick={() =>
                void run(async () => {
                  await signOutAndClear();
                  window.location.reload();
                })
              }
            >
              <LogOut size={16} /> Sign out of this phone
            </button>
          </div>
        </>
      )}

      {!done && (
        <details className="account-data">
          <summary>Your data</summary>
          <p className="small muted">Download everything Haven holds for you, or delete it all.</p>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const blob = await exportMyData();
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `haven-diary-${new Date().toISOString().slice(0, 10)}.json`;
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 5000);
              })
            }
          >
            <Download size={14} /> Download my data
          </button>

          <div className="account-delete">
            <p className="small">
              <strong>Delete my account and data.</strong> Removes your diary, Farm Shelf,
              reminders, crate passports and co-op entries from Haven for good. This can't be
              undone. Type <strong>DELETE</strong> to confirm.
            </p>
            <div className="account-row">
              <input
                className="input account-grow"
                aria-label="Type DELETE to confirm"
                value={deleteWord}
                onChange={(e) => setDeleteWord(e.target.value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={busy || !isOnline || deleteWord.trim() !== 'DELETE'}
                onClick={() =>
                  void run(async () => {
                    const res = await deleteMyAccount();
                    if (res.ok) window.location.reload();
                    else setError(res.reason);
                  })
                }
              >
                <Trash2 size={14} /> Delete everything
              </button>
            </div>
            {!isOnline && <p className="small account-warn">Needs signal.</p>}
          </div>
        </details>
      )}

      {error && (
        <p className="small account-error" role="alert">
          {error}
        </p>
      )}
    </dialog>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
