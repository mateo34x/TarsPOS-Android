# TARS Mobile — isolated installer QA candidate

This branch is not a production release. It does not write to the POS or PET installations or the production Cloudflare configuration. It registers separate services `tars-mobile-qa-pos` and `tars-mobile-qa-pet` in the existing Termux runit directory, **disabled by default**. The server currently exposes only a synthetic, authenticated `GET /qa/status`; no catalog, inventory, orders, appointments, WhatsApp, Workers AI, or existing runtime ports are accessed. It speaks the existing native WSS + inner TLS protocol, not the old Safari echo protocol. The next integration is to point the common bridge at each product's dedicated QA runtime only after isolation and identity contracts are validated.

## Installation contract

Use Node 24, an existing Termux runit supervisor, openssl and the repository checkout at the reviewed commit. Run `npm ci --prefix mobile-installer-deps --omit=optional --ignore-scripts` in the checkout (the lock pins ws). Never use a production token; register only the hashed agent key, QA product, and expiration in the isolated Worker QA registry. Each product has an independent configuration, native client key, certificate and supervisor registration.

A private config file (0600, no links) contains precisely `environment: "qa"`, `product: "pos"` or `"pet"`, `origin: "https://tars-mobile-qa.mateo15rg.workers.dev"`, UUID `id`, random 64 lowercase hex `key` and integer `expires` (milliseconds since epoch, up to 24h). Do not paste the plaintext credentials into chat. The production installer and existing service configuration are unchanged.

Commands from the checkout, replacing pos with pet only after independently provisioning PET:
```sh
node mobile-installer-service.mjs provision pos /absolute/path/private-config.json
node mobile-installer-service.mjs registry pos
node mobile-installer-service.mjs install pos
node mobile-installer-service.mjs status pos
node mobile-installer-service.mjs profile pos
# After the matching hashed registry entry is confirmed on QA only:
node mobile-installer-service.mjs start pos
node mobile-installer-probe.mjs "$HOME/.tars-mobile-qa/pos/client-profile.json"
node mobile-installer-service.mjs stop pos
```

The registry command emits only the ID and agent hash, not either key. Profile emits no secret to the console and creates a separate 0600 file; it contains the TLS trust anchor and QA client key. Never send this private file in chat. The native mobile application must eventually import a verified profile using its existing pairing contract; this preliminary file is for the probe and is not a native app QR code. The earlier browser QA pairing page is not compatible with this TLS service.

`start` respects the current boot setting; `enable` also enables supervisor startup, `disable` disables startup without interrupting an active process, and `stop` persists the stopped state. `unregister` stops and removes only the exact owned QA symlink, retaining credentials and files; run only while the supervisor is available. No automatic boot script is installed or edited; a pre-existing supervisor bootstrap is required. Credentials are short-lived; expiry stops the service and creates the down marker. Reprovisioning/rotation is deliberately not automated: do not overwrite the existing files. A separate rotation workflow is needed before long-lived use.

## Local verification

```sh
npm ci --prefix mobile-installer-deps --omit=optional --ignore-scripts
node --test mobile-installer-*.test.mjs
# Exercise actual runsv and the unchanged isolated Worker from the QA branch:
TARS_RUNSV="$(command -v runsv)" \
TARS_QA_TEST_DEPS=/absolute/path/to/product/central/mobile-qa/node_modules \
TARS_QA_TEST_WORKER=/absolute/path/to/qa-worker.mjs \
node --test mobile-installer-*.test.mjs
```

The runsv suite uses a disposable directory and prevents real network calls with a DNS preload. The transport suite uses local Miniflare over TLS, rejects a different product's token and incorrect TLS certificate, verifies independent POS/PET handling, and opens three concurrent native requests per product. It does not deploy Cloudflare or use production credentials. Physical REDMI and cross-device native-app tests for the registered service remain pending.

## Merge audit — 2026-12-17

- PR #4 (POS Intelligence, 224178bb): reviewed changed commercial and provider code; reran 42 applicable Node tests (pass).
- PR #5 (PET Intelligence, ca462b82): reviewed changed commercial and provider code; reran 158 applicable Node tests (pass).
- PR #6 (POS Android Design 04, bfdd4f79): verified successful CI run 50217279721 and retained APK/UI artifacts. The run was on the preceding tested code, not the final documentation head. The autonomous provider flag remains explicitly disabled pending real validation. Review the photo namespace in LabCatalog: the key uses access-key hash + catalog index, not the server endpoint. Test reuse of a key across a QA clone and production before release. Photos remain local.
- None of the three PRs touches the mobile-installer files. POS Intelligence and POS design share their common POS base and both modify TARS_INTEGRATION_STATUS.md; preserve both reports rather than taking either blindly. PET has a distinct base/product tree; do not merge whole POS and PET branches into each other. Integrate the mobile installer into both product branches independently, then run combined regression suites.
- Real Workers AI/WhatsApp, physical smartphones using the new registered native service, actual product data in QA, and physical printing are not approved as validated by this work.

### Combined candidate compatibility (local, not deployed)

With reviewed checkouts of POS PR 4 and PET PR 5, run the same native transport suite against the real commercial API modules (not the synthetic status route):
```sh
TARS_QA_TEST_DEPS=/absolute/path/to/product/central/mobile-qa/node_modules \
TARS_QA_TEST_WORKER=/absolute/path/to/qa-worker.mjs \
TARS_CANDIDATE_POS=/absolute/path/to/pos-review \
TARS_CANDIDATE_PET=/absolute/path/to/pet-review \
node --test mobile-installer-transport.test.mjs
```
The test fixture creates independent disposable business directories and app keys, blocks external fetch, never loads the WhatsApp runtime, uses dynamically allocated loopback ports, and exercises POS dashboard and PET agenda management endpoints with the native TLS bridge, including foreign credential rejection, mismatched TLS certificate rejection and concurrent requests. Local test passed with the PR heads documented above. This is a compatibility test, not a live installation or a validation of the Android APK against the registered QA service. The on-device service still exposes only the synthetic status route until the product-specific runtime/installer integration is explicitly implemented.
