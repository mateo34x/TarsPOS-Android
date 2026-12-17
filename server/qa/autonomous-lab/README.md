# Isolated autonomous laboratory

Synthetic offline tests only. No production imports or runtime activation. Inspired by the independent Astra audit, adapted for explicit ledger provisioning, hashed identities, strict shadow plans and separate metrics windows.

Run: `node --test server/qa/autonomous-lab/modules.test.cjs` with Node supporting node:sqlite.

A claim grants permission for one dispatch, not exactly-once delivery. Never reset a missing ledger, expire a started claim, or restore an older ledger independently of business data. SQLite and business JSON are not one atomic transaction. Use only a private local filesystem. No customer data, session or credentials in fixtures; shadow has no real executor and is not a security sandbox. Metrics are volatile, per completed observed task. Real Termux compatibility, backup reconciliation, domain-specific keys and effect adapters remain unverified.

## Physical Termux acceptance

Run `node server/qa/autonomous-lab/termux-preflight.cjs` from a separate laboratory checkout on the Android device, without replacing the installed server. Require exit status 0 and all probe flags true. CI on Ubuntu is not evidence of Android compatibility. A failed probe must not change the installed bot, business databases or WhatsApp session. Do not enable autonomous production mode based on this probe alone.
