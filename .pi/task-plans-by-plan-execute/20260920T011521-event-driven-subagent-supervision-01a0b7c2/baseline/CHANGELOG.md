## Unreleased — canonical admission corrective pass

- Bind Pi canonical gates to actual project cwd/host, including executor hash preflight.
- Require literal integer schema 1 and align canonical empty-value admission with ChatGPT; preserve legacy parsing.
- Add CLI and workflow-context regressions; ChatGPT CLI corpus covers schema/empty values across both entrypoints.
- Shared contract requires L staged/workflow and P parallel-lanes/workflow; upstream migration instructions name PLAN.md.
- Local checks are not live Web/model/native dispatch/reload or three-device evidence.

## Unreleased — canonical PLAN.md

- Replaced new Pi planning output with one canonical `PLAN.md` shared with ChatGPT: fixed JSON-literal frontmatter, eight body sections and fixed Task/Stage labels.
- `check-plan.mjs` now reads PLAN.md first and returns `{ready,status,hash,planPath}`; old `plan-receipt.json` remains read-only fallback only when PLAN.md is absent. Canonical failures never fall back.
- Executor preflight rechecks the same PLAN.md hash. New Pi L/P plans are blocked because current native runtime is serial; S/M stay short and do not require steps/checkpoints.
- Added no-model fixtures for actual PLAN.md creation/read, cross-entry structural signature, legacy fallback, canonical precedence, hash drift and adapter-envelope isolation. No Agent models, dependencies, Reader, permissions, transport or shared bin changed.

## 0.2.1 — 2026-09-11

- Historical release notes retained. New canonical PLAN.md migration is source-compatible with old receipts through read-only fallback.
