# Expansion architecture decisions

The [architecture audit](EXISTING_ARCHITECTURE_AUDIT.md) records the pre-expansion baseline, prior attempts and outstanding work. The [parity matrix](FEATURE_PARITY_MATRIX.md) and [verification report](VERIFICATION_REPORT.md) record what has been demonstrated.

## Shared dashboard

Next.js renders the authenticated web entry point and serves APIs. Capacitor bundles the dashboard's React components and static assets using esbuild and Tailwind. A mobile adapter supplies routing and a native HTTPS transport. A full static export would require moving server-side session and dashboard data access first. React Native would require a second rendering layer. The bundled entry point keeps the existing dashboard and task workflows shared.

## Data and synchronization

PostgreSQL owns domain rules, reward journals, receipts and the task change feed. An account-level lock serializes task and reward writes. A database trigger publishes change revisions under a transaction-held clock. The feed covers writes from the browser, Android, API and assistant.

IndexedDB lets the two clients use the same snapshot, transaction and outbox model. A native SQLite adapter remains an option if longer-running device tests show that the WebView storage falls short. Clients keep pending intent when sessions expire or users sign out. The current database session and expected account govern every push and pull. See [offline synchronization](OFFLINE_SYNC.md).

## Assistant

Provider tool protocols stay behind the same bounded server tool dispatcher. A provider may propose exact changes. User approval happens in the application and execution checks the stored arguments and current task versions. Domain changes and proposal consumption commit together. See [assistant behavior](VOICE_ASSISTANT.md).
