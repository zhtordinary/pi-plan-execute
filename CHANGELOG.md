## 0.4.3 — 2026-12-12 — OIDC release

- Publish the verified package through the configured GitHub Actions Trusted Publisher and npm provenance after the initial public package bootstrap.

## 0.4.2 — 2026-12-12 — first public npm release

- Publish `pi-plan-execute` with a public-safe package allowlist, bundled contract reference, MIT license, repository metadata and GitHub Actions Trusted Publishing.
- Keep the local shared-contract fallback for Pi installations while allowing the offline regression suite to run from the package's own dependencies.

## Unreleased — structured project/worktree execution cwd

- `input.json` now carries `projectRoot` and `worktreePath` separately.
- Plan gates run from `projectRoot`; Planner, Executor, Integrator and QA child sessions run with `worktreePath` as their cwd.
- Execute refuses to start without an existing `worktreePath`, preventing silent fallback to the main checkout.

## 0.4.1 (codex-streamline) — 2026-10-18 — 对齐 Codex 极简计划执行与门禁去死锁

- **Codex 式极简心智重塑**：重塑 `skills/plan-execute/SKILL.md`，彻底确立「轻量通道（`--light`）优先」原则。一次性出具决策就绪的清晰计划，用户确认后单人一气呵成落地自测，杜绝“先需求后手册”的二次刹车与过度工程化。
- **校验门禁宽容降级（彻底去死锁）**：优化 `check-plan.mjs`，消除机械性字面量卡死；支持更丰富的人类自然表达（如 `NONE` 宽容匹配「暂无/无待确认问题/无问题」等），标签正则包容粗体/序号/冒号微调，标题清洗空格与标点，彻底终结模型在门禁中“来来回回出不去”的死锁问题。
- **文档与指引人话化重构**：全面重构 `README.md` 与 `skills/plan-execute/SKILL.md`，消除冗余晦涩的底层机器黑话（inode、samefile、canonical tree、adapter envelope 等）；新增异常诊断决策表与产物全景速查。
- **Workflow 提示词降噪**：精简 `workflow.js` 内嵌 Prompt，移除让模型核验 inode/SHA 等底层机器指令，用自然且严密的工程语言清晰约束各角色。
- **保持契约兼容**：底层核心逻辑与契约完全兼容，全部 132 个离线回归测试 100% 通过。

## 0.4.1 — 2026-10-09 — requirement amendments for the ChatGPT entry

- The ChatGPT entry's package inventory is closed: an unknown root entry fails every `handoff.py check`, so `check-plan.mjs amend` could not be used on a ChatGPT package, and a revision there costs two new Web conversations. `handoff.py` now registers `requirements-amendments.json` as parent-owned mutable evidence outside the frozen hashes, validates it with the shape and error texts of `check-plan.mjs`, embeds it in the workflow input at `prepare-launch`, and provides `handoff.py amend` as the writer. Both writers produce the same file and `verify` reads it for either entry.
- The shared contract states the file for both entries. The light lane stays Pi-only: the ChatGPT entry exists for the Web playbook turn.
- The ChatGPT recovery reference reconciles "no automatic replay" with the single `retryable` relaunch.
- No change to `check-plan.mjs`, `launch.mjs` or `workflow.js`; the SKILL.md amendment section points to the ChatGPT writer.

## 0.4.0 — 2026-10-09 — leaner executor evidence, requirement amendments, light lane, bounded failure recovery

Why: one request run through the 0.3.x flow (four revisions, six agents in five waves) took about 20 hours of wall time. Across 14 executor sessions about 41 % of the time (13–77 % per session) went to machine receipts, hashes, self-written checks against the native acceptance parser and repeated rewrites of `result.<id>.md`. 14 of 38 planner/executor child runs failed or were stopped, mostly provider/transport interruptions and a missing runner module, and each one needed a manual relaunch. Two of three revisions repeated the whole requirements → playbook cycle for a single-requirement decision, and the independent verification rejected 15 of 22 requirements because their acceptance demanded real-run evidence that the task authorization forbade. Planning itself was about 10 % of the run minutes.

- Executor evidence: the `acceptance-report` skeleton has four fields (`criteriaSatisfied: []`, `manualNotes`, `validationOutput`, `residualRisks`); `commandsRun` is optional because commands and exit codes live in the `result.<id>.md` check table. The wording that sent executors to write their own validators against the native parser is gone; the native evaluator checks the report after the child ends. The result file is written once, after all checks. Receipt tiers (machine receipts only for irreversible/remote writes, failed or blocked checks and identity checks; one table row for the rest) are part of the `custom-executor` role method, not of the workflow prompt.
- Verifiable acceptance: the requirements prompt, the shared contract and the ChatGPT requirements prompt require acceptance that can be evidenced inside the task authorization. Requirements that cannot are listed under 假设 as `无法取证：R#`; `check-plan.mjs requirements` returns them as `unverifiable` and the parent asks the user before confirming.
- Requirement amendments (Pi only): `check-plan.mjs amend <task-dir> <R-id> unverifiable|acceptance <text>` writes `requirements-amendments.json`, bound to the frozen requirements hash. `launch.mjs` embeds it in later runners; prompts carry the amended acceptance; `verify` treats a declared requirement with verdict 无法验证 as non-blocking and reports it in `declared` with status `required-passed-except-declared`. A single-requirement decision no longer needs a new task directory.
- Light lane (Pi only): `launch.mjs execute <task-dir> --light` runs one implementer straight from the confirmed `REQUIREMENTS.md`, then the same independent verifier. `check-plan.mjs light` admits it (confirmed, unchanged requirements; no `PLAN.md`). The default stays the full lane.
- Failure classes: workflow results carry `cause` (`transient`, `runner-startup`, `halted`, `task`) and `retryable`; only `transient` is retried. Provider overload (502/503/504, `server_is_overloaded`, upstream connect errors) joins the transport patterns eligible for retained-session resume; a result the runtime marks `not-resumable` is not resumed. A read-only role (planner, verifier) whose session cannot resume restarts once from the longest output the interrupted run left behind and still passes the same gate. Writers are relaunched by the parent with `--completed` when `retryable` is true; an agent that owns an irreversible task is never `retryable`, because that step may have run partly.
- Documents: README is an entry (files, contract pointer, regression command); SKILL.md owns the operating procedure; the contract gains the evidence rule, the amendments file, the `declared` result field and the Pi-only capabilities. The ChatGPT entry's requirements prompt and execution reference carry the same evidence rule and `retryable` handling.
- Compatibility: document schemas 1/2, the confirmation file, the fixture corpus and the `workflow.js` input consumed by `handoff.py prepare-launch` are unchanged; new input fields (`amendments`, `orchestration.lane`) are optional. Frozen task directories continue as they are.
- Offline regression grows to cover amendments, the light lane, failure classes, restarts and the prompt invariants. Live model dispatch, notification delivery and parallel-wave write isolation remain unobserved.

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
