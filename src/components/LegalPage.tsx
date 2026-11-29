import { BrandMark } from './BrandMark';

/**
 * Who runs Haven and how to reach them. Fill these in before launch; until then the pages
 * show the placeholders plainly rather than inventing a name. Have both pages reviewed by
 * a lawyer for each country you launch in.
 */
const OPERATOR = '[Operator name]';
const CONTACT_EMAIL = '[contact email]';
const UPDATED = '29 November 2026';

export function LegalPage({ page }: { page: 'privacy' | 'terms' }) {
  return (
    <div className="legal">
      <a className="legal-brand" href="/">
        <BrandMark />
        <span className="brand-name">Haven</span>
      </a>
      {page === 'privacy' ? <Privacy /> : <Terms />}
      <p className="small muted legal-foot">
        Last updated {UPDATED}. <a href="/privacy">Privacy policy</a> ·{' '}
        <a href="/terms">Terms of use</a> · <a href="/">Back to Haven</a>
      </p>
    </div>
  );
}

function Privacy() {
  return (
    <article>
      <h1>Privacy policy</h1>
      <p>
        Haven is a spray diary for growers. This page explains what Haven keeps, why, who
        processes it, and how you can download or delete it. Haven is run by {OPERATOR}. Contact:{' '}
        {CONTACT_EMAIL}.
      </p>

      <h2>What Haven keeps</h2>
      <ul>
        <li>
          <strong>Your spray diary:</strong> what you sprayed, on which crop and plot, when, and
          the note you wrote or said. The safe-harvest and re-entry dates Haven works out from
          the label.
        </li>
        <li>
          <strong>Your Farm Shelf:</strong> bottles you saved from their labels, with the
          waiting periods you confirmed.
        </li>
        <li>
          <strong>Your farm's location</strong>, only if you share it, to show weather and
          satellite views of your plots.
        </li>
        <li>
          <strong>Your account:</strong> an anonymous ID, and your Google email or phone number
          if you choose to save your diary to an account.
        </li>
        <li>
          <strong>Reminders:</strong> if you turn on harvest-day reminders, a notification
          token for this phone and its time zone.
        </li>
        <li>
          <strong>Error reports:</strong> if Haven crashes, the error message and the page it
          happened on. Never your notes, plots or location.
        </li>
      </ul>

      <h2>What is shared, and with whom</h2>
      <ul>
        <li>
          <strong>Co-op rooms:</strong> if you join one, your plots' harvest status is shared
          with the room's members.
        </li>
        <li>
          <strong>Crate passports:</strong> a QR code you print can be opened by anyone who
          scans it. It shows that plot's harvest status and spray record, not your other plots.
        </li>
        <li>
          <strong>Google</strong> runs Haven's services and processes data for us: Firebase
          (sign-in, database, hosting, notifications), Gemini (reading notes and label photos
          when your phone can't do it on the device), Google Maps Platform (satellite views,
          weather) and Cloud Text-to-Speech (reading verdicts aloud). When Gemini Nano is on
          your phone, notes are read on the phone and not sent anywhere. Voice notes use your
          browser's speech recognition, which in Chrome is provided by Google.
        </li>
      </ul>
      <p>Haven does not sell your data and does not show ads.</p>

      <h2>Your rights</h2>
      <ul>
        <li>
          <strong>Download</strong> everything Haven holds for you: account → Your data →
          Download my data.
        </li>
        <li>
          <strong>Delete</strong> your account and all your data: account → Your data → Delete
          my account and data. It is removed from Haven's database straight away; backups age
          out within 30 days.
        </li>
        <li>
          For anything else, including correcting data or a complaint, contact {CONTACT_EMAIL}.
          You can also complain to your data protection authority (for example Nigeria's NDPC or
          an EU supervisory authority).
        </li>
      </ul>

      <h2>Children</h2>
      <p>Haven is for farm operators and is not meant for anyone under 16.</p>
    </article>
  );
}

function Terms() {
  return (
    <article>
      <h1>Terms of use</h1>
      <p>
        These terms cover your use of Haven, run by {OPERATOR}. By using Haven you agree to
        them. Contact: {CONTACT_EMAIL}.
      </p>

      <h2>What Haven is, and isn't</h2>
      <ul>
        <li>
          Haven is a <strong>record-keeping aid</strong>. It records what you sprayed and works
          out waiting periods from product labels.
        </li>
        <li>
          <strong>The product label is the legal authority.</strong> If Haven and the label on
          your bottle disagree, follow the label, and tell us.
        </li>
        <li>
          Haven <strong>never recommends</strong> what to spray, how much, or when. It is not
          agronomic, legal or export advice.
        </li>
        <li>
          Haven uses AI to read notes and label photos. AI can misread. Haven asks you to
          confirm every entry; check each one before you confirm it.
        </li>
        <li>
          Export checks reflect the reference data Haven holds, which may be out of date or
          incomplete. Confirm residue limits with your buyer or the destination authority
          before you ship.
        </li>
      </ul>

      <h2>Your responsibilities</h2>
      <ul>
        <li>Keep your records accurate and follow the label and your local law.</li>
        <li>Don't use Haven to make false records, or to mislead a buyer or inspector.</li>
        <li>Don't misuse the service (for example automated abuse or attacks).</li>
      </ul>

      <h2>No warranty, and limits</h2>
      <p>
        Haven is provided as is. To the extent the law allows, {OPERATOR} is not liable for
        losses from relying on Haven instead of the product label, including rejected
        shipments, crop losses or fines. Nothing here limits rights you have by law that
        cannot be limited.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms; the date above shows the latest version. If a change is
        significant, Haven will tell you in the app.
      </p>
    </article>
  );
}
