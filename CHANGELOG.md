## 0.3.1 — 2026-10-09 — lightweight planning defaults

- Both planning entrypoints use the shared lightweight guidance: one implementer by default, extra authors only for real write boundaries, useful parallelism or required ownership isolation; preflight/interface checks, implementation, tests and docs stay with the component owner. Briefs reference task criteria instead of restating them.
- Integration is optional; its prompt now uses the validation section and original results instead of ordering every author check again. Verification receives the existing result index, checks source evidence and reruns missing, changed-input or high-risk checks. The workflow owns one independent verifier; new plans describe it only in the validation section.
- Frozen requirements, schema 1/2, coverage, hash drift checks, irreversible confirmation, native acceptance and existing task continuation remain intact. Shared single-owner and parallel-owner fixtures exercise both entrypoints without models or Web requests.

## 0.3.0 — 2026-10-07 — requirements-first playbook contract

- `plan-execute` now runs requirements → user confirmation → playbook → orchestrated execution → independent verification. `custom-planner` first writes `REQUIREMENTS.md` (numbered requirement table with priority and objectively checkable acceptance, 范围外, 假设, 待确认问题) and stops; the parent hands it to the user and, after explicit confirmation, `check-plan.mjs confirm` freezes it in `requirements-confirmation.json`.
- `PLAN.md` is the self-contained playbook (schema 2): 总体架构与关键决策 (with rationale and rejected alternatives), 任务分解 (dependency graph), 子 agent 编排 (one standalone brief per agent, each split justified), 集成步骤, 验证, 风险与回退. Frontmatter is `type, schema, id, revision, status, requirements_hash, project_root, investigation_host, execution_host`.
- `check-plan.mjs` gained `requirements`, `confirm`, `plan`, `orchestrate`, `verify` modes. The plan gate additionally requires the confirmed requirements hash, coverage of every 必须/应该 requirement by a task, acyclic task and agent dependencies, and non-overlapping output paths inside a parallel wave. `launch.mjs` builds one self-contained runner per phase from the task directory's `input.json`.
- `workflow.js` has three phases. `execute` derives waves from the frozen playbook, runs each wave's sub-agents in parallel, pauses with `awaiting-confirmation` before a wave containing an irreversible task (resume with `--completed`/`--confirmed`), runs an integrator, then a `custom-qa` verifier that writes the per-requirement `verification.md`.
- Removed: S/M/L/P tiers, the eight-section/ten-label format, `execution_strategy/driver/planned_child_count/stage_count`, and the `plan-receipt.json` read fallback. Finished task directories under `.pi/task-plans-by-plan-execute/` stay as read-only history.
- Kept: hash freezing, project/host binding, bounded provider/transport recovery (now per child), native event supervision, the native acceptance-report schema.
- The shared contract moved to `PLAN-CONTRACT.md` (rewritten) and `PLAN-CONTRACT.fixture.json` (corpus both entrypoints' validators must pass); `chatgpt-plan-execute` migrated to the same documents, and its execute phase launches this package's workflow.
- Offline regression: 99 cases (`test.mjs`). Live model dispatch, notification delivery and parallel-wave write isolation remain unobserved.

## Unreleased — bounded provider/transport recovery and symlink CLI entry

- Workflow child launches now collect planner/executor failures so the adapter can inspect explicit Responses/stream/transport abort evidence without changing the Agent model contract.
- A retained planner or executor session may continue at most three times per phase, only when useful transcript progress is present and no stop/interrupt/detach, timeout, budget exhaustion, process signal or unresolved tool call is present. The latest retained run ids and attempt counts are returned as workflow evidence.
- Recovery keeps the retained Agent, model, tools, cwd and output contract; it does not restore `fallbackModels` or select another model. A recovered planner reruns the canonical integrity command to recreate `plan-check.json`, and output still enters Executor through the existing hash preflight.
- `check-plan.mjs` now resolves its own CLI entry through `realpath`, so the runtime symlink view emits the same canonical JSON as the source path.
- Regression coverage includes transient abort recovery, the three-retry ceiling, safety refusals and symlink alias execution.

## Unreleased — pi-subagents 0.70.x source-layout compatibility

- Regression harness now resolves `pi-subagents` internals extensionless instead of pinning `.ts`. `pi-subagents@0.70.1` publishes compiled `.js` + `.d.ts` only and no longer ships TypeScript sources, so pinned `.ts` paths fail to resolve (`Cannot find module`).
- This harness is part of the pre-mutation smoke gate, so an unresolved pinned path would block every `pi-plugin-maintenance.sh apply` before any write. Reproduced directly on `0.70.1` by comparing both forms (`.ts` fails, extensionless resolves).
- Keeping the loader extensionless lets the same harness cover both the old source layout and the compiled-only layout; no behavior change in the Package itself.
- Evidence: `node ~/Sync/pi-state/agent/packages/pi-plan-execute/test.mjs` and `bash ~/Sync/pi-state/bin/pi-plugin-maintenance.sh smoke` pass with `pi-subagents@0.70.1` installed.

## 0.2.4 — 2026-09-21

- Planner gate now writes canonical validation evidence to `plan-check.json` and verifies readiness in the gate command itself, instead of depending on `verifyRuns[].stdout`, which native `pi-subagents` does not retain.
- Executor rechecks the current `PLAN.md` against the frozen hash from that evidence file before implementation; blocked plans and hash drift still stop execution.
- Regression fixtures now mirror the native no-stdout gate result shape.

## 0.2.3 — 2026-09-21

- Planner child now explicitly disables inherited native acceptance and uses only its PLAN.md gate, preventing `gate cannot be combined with acceptance` when the parent workflow requests checked acceptance.
- Added regression coverage for the planner launch contract.

## 0.2.2 — 2026-09-21

- Removed the same-device target restriction and Herdr-only remote admission added by the earlier execution-host preflight; those constraints confused Agent runtime identity with target resource location.
- Kept PLAN workspace/hash/runtime identity checks while allowing Executor to use any task-authorized, project-compliant transport such as SSH, MCP, browser automation or a project adapter.
- Added regression coverage that keeps canonical Skill, README and workflow transport-neutral.

## Unreleased — native acceptance-report schema

- Revision 2: fixed executor guidance to require native `criteriaSatisfied[].id/status/evidence` entries and reject legacy `criterion` fields.
- Fixed workflow completion to accept the native child result's `savedOutputPath` when the nested result omits `outputReference`; added regression coverage for that result shape.
- Added offline regression using installed `pi-subagents` parser/evaluator for valid, legacy-field and missing-evidence reports; live dispatch remains unobserved.

## Unreleased — event-driven child supervision

- Added native `control` and stage labels to planner/executor child launches; `active_long_running` and `needs_attention` use `event`/`async` notifications.
- Kept timeout ownership in pi-subagents global configuration: workflow adds no `timeoutMs`/`maxRuntimeMs`, short deadline, polling loop, monitor child or checkpoint.
- Documented parent status/transcript inspection, steer → confirmed interrupt → paused resume handling, mutating-tool failure boundary and live-observation limitation.
- Regression coverage exercises native launch preparation, global control-threshold inheritance, activity-state behavior, labels, notifications and no-deadline wiring.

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
