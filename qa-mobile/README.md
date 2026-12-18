# TARS POS / PET integrated mobile QA
Candidate only. The product is determined by qa-mobile/product.txt. Do not run the old business installers or modify existing services to test this candidate. This installer uses a distinct private data directory ~/.tars-mobile-candidates/PRODUCT, registers tars-mobile-candidate-PRODUCT disabled by default in the existing Termux runit supervisor, runs the real commercial API with dynamic local ports, and connects only to the QA Worker. No WhatsApp, external AI/routing or physical printing. Existing product runtime, keys, boot scripts and data are untouched. The app can exercise catalog, agenda, simulated commercial operations and read-only supervisor status on dedicated QA data. QA and the preexisting products may coexist.

## REDMI / Termux
From the candidate checkout:
```sh
bash qa-mobile/install.sh
```
Only the short-lived registry entry (not private keys) is printed. Combine POS and PET entries in a single QA_REGISTRY secret of the existing **tars-mobile-qa** Worker; retain any other authorized active records. Never change production. Once the Worker accepts both:
```sh
product="$(cat qa-mobile/product.txt)"
node qa-mobile/installer.mjs start "$product"
node qa-mobile/probe.mjs "$product"
node qa-mobile/installer.mjs profile "$product"
```
The final command displays the private native connection profile (URL, SHA256 fingerprint and individual key) only in an interactive terminal. Do not share a screenshot or paste the key into chat. In the Android app select the QA mobile connection; in iPhone Settings choose Datos móviles. Enter the respective profile and probe before saving. Both apps use their separate QA package identities. iOS requires user-provided Apple signing/SideStore. Android APK is debug-signed; do not update the real product with it.

```sh
node qa-mobile/installer.mjs status "$product"
node qa-mobile/installer.mjs stop "$product"
```
A stop is persistent. No automatic boot script is changed. Expiry closes the transport, stops the API and marks down. To manually enable automatic supervisor start use enable only after validating the candidate. disable keeps a running session active but prevents automatic supervisor startup. unregister stops and removes the exact QA symlink, retaining QA data.

## Renewal
```sh
node qa-mobile/installer.mjs stage-renew "$product"
```
The new registry entry is printed; no existing credentials are changed. Add the pending record to QA_REGISTRY while retaining the old record. After Cloudflare has applied the new registration:
```sh
node qa-mobile/installer.mjs activate-renew "$product"
node qa-mobile/installer.mjs start "$product"
node qa-mobile/probe.mjs "$product"
node qa-mobile/installer.mjs profile "$product"
```
Activation verifies the new agent authentication before stopping the old instance, then atomically replaces agent ID/key, client key and TLS certificate. Re-enter the new native profile. Remove the old entry from QA_REGISTRY once the new one is verified; the old keys are no longer accepted by the product, even if the old registry was not removed. No automatic Cloudflare administration token is stored on the phone. Rotation is operator-assisted, not unattended. Do not replace data or identity files manually.

## Release gates
The included GitHub Actions workflow builds/debug-tests/lints Android and compiles an unsigned iPhone IPA on public standard runners. It does not deploy any Worker. Artifacts are only available once the workflow succeeds. Physical cross-network use, Apple signing, final business acceptance, real provider/WhatsApp and printer tests remain required before production. 

## Corrección o renovación del certificado TLS

Ejecuta `node qa-mobile/installer.mjs renew-cert pet`. Conserva las credenciales y datos; actualiza la huella en iOS.
