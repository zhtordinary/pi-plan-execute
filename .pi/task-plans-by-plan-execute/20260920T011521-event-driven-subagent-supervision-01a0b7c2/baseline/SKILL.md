---
name: plan-execute
description: "显式启用 plan→execute 两阶段任务流：规划 Agent 写 canonical PLAN.md，执行 Agent 读取同一计划实施和自验。用于 /skill:plan-execute 或用户明确要求先规划再执行。"
---

# 规划 → 执行

共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`。读取前先对选定的共享根目录执行 `realpath`，再从 canonical source tree 解析文件和相对链接；`~/.pi/agent` 只是 runtime alias，不是另一份源码，也不是 contract 的推导起点。若 source/runtime 两个视图都存在，先核对 `samefile`/inode 和所读文件的 SHA-256；不一致就停止，不从另一份视图继续。两入口使用同形 PLAN.md、S/M/L/P、Task labels 和 ready/blocked 语义；Pi 保留自己的 native runtime。

## 预检

父会话确认项目、执行主机、规则、授权、成功标准、源码真源、基线和 WIP。读取当前 `pi-subagents` Skill，确认用户级 `custom-planner`、`custom-executor` 可执行；模型、thinking、fallback 和上下文按原生 Agent 配置解析，不写入 Plan。

在项目内独占创建 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`，确认真实路径、空目录、Node 与 `check-plan.mjs` 可用。新任务唯一计划文件是 `PLAN.md`；不生成 `plan-receipt.json`。

## 规划与执行

读取 `workflow.js`，前置 `const input = <JSON-serialized task>;`，传入 `cwd`、`taskDir`、`checkPlanPath`、原始 request、规则/WIP/授权 context，修订时再传 `revision`。一次顶层 native workflow 内串行启动 planner → executor。

Planner 原生 output 直接写 `PLAN.md`。固定 JSON-literal frontmatter 和 Goal、Scope、Decisions、Constraints、Tasks、Acceptance、Risks、Open Questions；每个 Task/Stage 固定写 id/title/owner/responsibility/depends_on/actions/completion criterion/acceptance/expected evidence/stop/escalation。S/M 可执行；Pi 的 L/P 必须 `status: blocked`，不得伪装成阶段/并行支持。Plan 不写 model/provider/thinking/fallback/runtime evidence。

`check-plan.mjs` 在项目 cwd 运行，绑定 project_root 到 cwd realpath、两个 host 到本机 Node os.hostname()；workflow 自动进入 input.cwd 执行 gate 与同 hash 预检。它先读 `PLAN.md`，返回统一 `{ready,status,hash,planPath}`；只有 PLAN.md 缺失时才只读兼容旧 `plan-receipt.json`。两者并存 canonical 优先，canonical 失败不 fallback。ready 计划要求八段、Tasks/Acceptance 非空、Open Questions 为空和 Task labels 非空。executor 读取 PLAN.md，并用 planner gate 同 hash 预检；失败时不改业务文件、不启动执行。

## 产物、验收与恢复

receipt、HANDOFF、transport、runtime state 和 result 是适配器/证据，不是 Plan。结果分别报告 `execution-returned`、`acceptance: passed|failed|blocked`、`verification_status: objective_verified|review_completed|live_observation_pending|blocked`；native checked evidence 不等于父验收或 objective verification。缺少 live/model/Web/reload 观察时保持 pending/blocked。

历史 receipt 只在无 PLAN.md 时读取，不迁移、不改写。范围、权限、架构或冻结输入变化使用新 revision/package；历史文件只读。工作流不新增 checkpoint，不改全局 Agent/config、依赖、Reader、服务或共享脚本。
