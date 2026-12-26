# Decisiones Técnicas — Migración TARS POS a Runtime v27

| Fecha | ID | Decisión | Justificación |
| --- | --- | --- | --- |
| 2026-12-25 | DEC-001 | Crear rama independiente `migration/runtime-v27` desde `38d27d2a3daeb8df44836683862bd431e8f819df` (`feature/tars-brain`) | Mantener intactos `feature/tars-brain` y PR #9. Verificado que ningún workflow de GitHub Actions dispara en `migration/runtime-v27` ni en `pull_request`. |
| 2026-12-25 | DEC-002 | Conservar `CONTINUIDAD.md` en la raíz y crear el nuevo sistema vivo en `AGENTS.md` + `continuidad/` | Preserva documentación histórica del 17 de diciembre de 2026 sin perder contexto ni romper referencias existentes. |
| 2026-12-25 | DEC-003 | Incluir `redactPersonalData` (`GAP 23`) en la fase P0 | Solicitado explícitamente por el usuario dentro del alcance P0; se resuelve junto con los demás bloqueantes antes de pasar a P1. |
| 2026-12-25 | DEC-004 | Reconstruir pruebas de regresión permanentes en `server/qa/runtime-v27-p0-test.js` | Las pruebas temporales de la auditoría (`audit-runtime-gaps*`) no existen en el repositorio. Guardar las nuevas pruebas permanentemente garantiza reproducibilidad y evita regresiones. |
| 2026-12-25 | DEC-005 | No eliminar código conversacional legacy en P0 ni instalar dependencias innecesarias en el lockfile | El retiro del motor anterior corresponde a P3 tras completar P0–P2 y validación real. `node_modules` no se versiona y se mantendrá limpio el repo. |
| 2026-12-26 | DEC-006 | Unificar cobro de domicilio compartido en Runtime v27 (`chargeOrder` pasa `transfer → mixed` con `transferAmount = old` y `extraCash += fee`) y excluir `o.engine === 'runtime'` de `settleShared()` | Evita divergencia de dinero/pago entre `runtime-state.json` y `orders.json` y mantiene compatibilidad con `smart-orders.js:91` (`cashConfirmed`) y `read-model.js:11` (`mixedCashPending`). |
