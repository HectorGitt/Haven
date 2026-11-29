# Running Haven in production

Console steps that code can't do: billing, alerts, backups and sign-in providers. Do them once
per Firebase project (production `haven-spray-diary`, and staging when it exists).

## 1. Sign-in methods

Firebase console → **Authentication → Sign-in method**:

- **Google**: enable, pick the support email.
- **Phone**: enable. Phone sign-in sends real SMS, which is billed per message.
  - Under **Settings → SMS region policy**, choose **Allow** and list only the countries you
    serve (for example Nigeria, Kenya, Ghana, Mexico). This stops SMS fraud to premium numbers.
  - Add a few **test phone numbers** with fixed codes for development and demos.
- **Settings → Authorized domains**: keep `localhost` and `haven-spray-diary.web.app`; add the
  staging domain when it exists.
- **Anonymous**: keep enabled (growers start anonymous). Under **Settings → User account
  cleanup**, turn on automatic clean-up of anonymous accounts older than 30 days. Linked accounts
  are never removed.

## 2. Budget and alerts

Google Cloud console → **Billing → Budgets & alerts → Create budget**:

- Scope: the project. Amount: what you're willing to spend per month (for example $25).
- Alert thresholds: 50%, 90%, 100% of actual spend, and 100% of forecast.
- Email: billing admins and users.

A budget only warns; it does not stop spending. The hard limits are the per-grower function
limits in `functions/limits.js` and the AI limits below.

## 3. AI usage limits

Firebase console → **AI Logic → Settings**:

- Set a **per-user rate limit** (requests per minute per user). The default is generous; 20 per
  minute is plenty for one grower logging sprays.
- Keep **App Check enforcement** on for the Gemini API.

## 4. Error Reporting

Errors from the app are sent by the `reportClientError` function; errors in functions are logged
directly. Both appear in Google Cloud console → **Error Reporting**, grouped by stack.

- Click **Configure notifications** and turn on email (or a Slack channel) for new errors.
- The `version` on each error is the git commit of the build (`HAVEN_RELEASE` in CI).

## 5. Alerts when a function fails

Google Cloud console → **Monitoring → Alerting → Create policy**:

- Metric: **Cloud Run Revision → Request count**, filtered to `response_code_class = 5xx`, for
  the `harvestreminders`, `weather`, `speak` and `confirmreminders` services.
- Condition: more than 5 in 10 minutes. Notification: email.
- A second policy on the log-based metric `severity>=ERROR` for `harvestreminders` catches a
  failed 7 am run even when it returns normally.

## 6. Backups

Firestore holds every grower's diary. Turn on both:

- **Point-in-time recovery** (restore to any minute in the last 7 days):

  ```
  gcloud firestore databases update --database="(default)" --enable-pitr --project haven-spray-diary
  ```

- **Daily exports** kept for 30 days, from Firebase console → **Firestore → Disaster
  recovery → Backups → Create schedule** (daily, 30-day retention).

Test a restore into the staging project once, so you know it works before you need it.

## 7. Performance

Firebase console → **Performance**: page load, first paint and network timings from real
phones, split by country and connection. Watch the slow tail on cheap Android phones.
