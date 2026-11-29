import { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing } from 'lucide-react';
import {
  disableReminders,
  enableReminders,
  reminderSupport,
  remindersOn,
  type ReminderSupport,
} from '../services/notify';

/**
 * "Remind me on harvest day": at 7 am local time on the day a plot clears its label
 * waiting period, a notification says so (sent by the harvestReminders function).
 */
export function ReminderToggle() {
  const [support, setSupport] = useState<ReminderSupport | null>(null);
  const [on, setOn] = useState(() => remindersOn());
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    void reminderSupport().then(setSupport);
  }, []);

  if (!support || support === 'unsupported') return null;

  return (
    <div className="reminder">
      <button
        type="button"
        className={`btn btn-lg btn-secondary ${on ? 'is-on' : ''}`}
        disabled={busy || support === 'needs-install' || support === 'blocked'}
        title={
          support === 'needs-install'
            ? 'Open Haven from its web address to turn on reminders'
            : support === 'blocked'
              ? 'Notifications are blocked in this browser’s settings'
              : on
                ? 'Stop harvest-day reminders on this phone'
                : 'Get a notification on the morning a plot is safe to harvest'
        }
        onClick={async () => {
          setBusy(true);
          setNote(null);
          try {
            if (on) {
              await disableReminders();
              setOn(false);
            } else {
              const res = await enableReminders();
              if (res.ok) {
                setOn(true);
                setNote('Done. A confirmation should arrive in a few seconds, and then at 7 am on the day each plot is safe.');
              } else {
                setNote(res.reason);
              }
            }
          } finally {
            setBusy(false);
          }
        }}
      >
        {on ? <BellRing size={18} /> : support === 'blocked' ? <BellOff size={18} /> : <Bell size={18} />}
        {busy ? 'Setting up…' : on ? 'Reminders on' : 'Remind me on harvest day'}
      </button>
      {note && <p className="small muted reminder-note">{note}</p>}
    </div>
  );
}
