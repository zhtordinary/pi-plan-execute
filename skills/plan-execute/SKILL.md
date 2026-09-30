---
name: plan-execute
description: "显式启用 plan→execute 两阶段任务流：规划 Agent 写 canonical PLAN.md，执行 Agent 读取同一计划实施和自验。用于 /skill:plan-execute 或用户明确要求先规划再执行。"
---

# 规划 → 执行

共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`。读取前先对选定的共享根目录执行 `realpath`，再从 canonical source tree 解析文件和相对链接；`~/.pi/agent` 只是 runtime alias，不是另一份源码，也不是 contract 的推导起点。若 source/runtime 两个视图都存在，先核对 `samefile`/inode 和所读文件的 SHA-256；不一致就停止，不从另一份视图继续。两入口使用同形 PLAN.md、S/M/L/P、Task labels 和 ready/blocked 语义；Pi 保留自己的 native runtime。

## 预检

父会话确认项目、workflow workspace、规则、授权、成功标准、源码真源、基线和 WIP。读取当前 `pi-subagents` Skill，确认用户级 `custom-planner`、`custom-executor` 可执行；模型、thinking、fallback 和上下文按原生 Agent 配置解析，不写入 Plan。

在 workflow workspace 内独占创建 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`，确认真实路径、空目录、Node 与 `check-plan.mjs` 可用。新任务唯一计划文件是 `PLAN.md`；不生成 `plan-receipt.json`。

## 工具与目标

`plan-execute` 只负责 planner → canonical PLAN.md → executor 的模型分工、计划完整性和验收，不规定目标资源必须位于 Agent runtime 主机。Executor 可按任务授权和项目规则使用本地工具、SSH、MCP、浏览器或项目 adapter；远程目标、transport、写入边界和停止条件写入 PLAN.md 正文。

`project_root` 是 workflow workspace 的 realpath；`investigation_host` 和 `execution_host` 记录 planner/executor runtime host，用于防止计划被另一个 runtime 意外接续，不表示目标源码、服务或设备位置。是否允许远程操作、使用何种工具及如何建立受管 worktree，由目标项目规则决定；Skill 不要求特定远程调度产品，也不因目标位于其他设备而阻塞。

## 规划与执行

读取 `workflow.js`，前置 `const input = <JSON-serialized task>;`，传入 `cwd`、`taskDir`、`checkPlanPath`、原始 request、规则/WIP/授权 context，修订时再传 `revision`。一次顶层 native workflow 内串行启动 planner → executor。

Planner 原生 output 直接写 `PLAN.md`。固定 JSON-literal frontmatter 和 Goal、Scope、Decisions、Constraints、Tasks、Acceptance、Risks、Open Questions；每个 Task/Stage 固定写 id/title/owner/responsibility/depends_on/actions/completion criterion/acceptance/expected evidence/stop/escalation。S/M 可执行；Pi 的 L/P 必须 `status: blocked`，不得伪装成阶段/并行支持。Plan 不写 model/provider/thinking/fallback/runtime evidence。

`check-plan.mjs` 在 workflow workspace 运行，绑定 project_root 到 cwd realpath、两个 host 到 Agent runtime 的 Node os.hostname()；这些字段只验证计划交接上下文，不限制 PLAN.md 中声明的远程目标或 Executor 使用的受权 transport。workflow 自动进入 input.cwd 执行 gate 与同 hash 预检。planner 显式设置 `acceptance: false`，只保留单一 gate，防止继承顶层 workflow acceptance 后产生 gate/acceptance 冲突。它先读 `PLAN.md`，返回统一 `{ready,status,hash,planPath}`，写入任务目录的 `plan-check.json`，并在 gate 命令中直接断言 ready、canonical 路径和 SHA-256；不得依赖 native `verifyRuns` 中不会保留的 stdout。只有 PLAN.md 缺失时才只读兼容旧 `plan-receipt.json`。两者并存 canonical 优先，canonical 失败不 fallback。ready 计划要求八段、Tasks/Acceptance 非空、Open Questions 为空和 Task labels 非空。executor 读取 `plan-check.json` 中冻结的 hash，再用它校验当前 PLAN.md；失败时不改业务文件、不继续执行。

## 原生事件监督

顶层只启动一次原生异步 workflow，不传 `timeoutMs` 或 `maxRuntimeMs`；继续使用原生全局长硬上限，不把 30/60 分钟等短期限写进 workflow。启动后让父会话由 `active_long_running` / `needs_attention` 原生通知唤醒；禁止 `sleep`、status 轮询循环、monitor 子 Agent 和新增 checkpoint。两 child 使用短阶段 label（`Draft canonical plan`、`Execute approved plan`），并显式传入同一组原生 control：

```js
control: {
  enabled: true,
  notifyOn: ["active_long_running", "needs_attention"],
  notifyChannels: ["event", "async"],
}
```

通知里的 `runId` 是定位依据，不要把 activity state 当作 lifecycle status。父会话先读取实际 child 状态和近期 transcript，再决定动作：

```js
subagent({ action: "status", id: event.runId })
subagent({ action: "status", id: event.runId, view: "transcript", index: event.index })
subagent({ action: "steer", id: event.runId, message: "继续当前最小步骤，并报告下一项证据。" })
subagent({ action: "interrupt", id: event.runId })
subagent({ action: "resume", id: event.runId, message: "已确认暂停；从保留的 output/gate/计划完整性继续。" })
```

`active_long_running` 通常表示仍在运行；看到有效工具结果、文件变更或 acknowledgement 就继续并 yield。`needs_attention` 不是自动失败或卡死：无进展或连续 mutating-tool failures 时检查 transcript、错误和 writer 状态，先 steer；只有确认需要接管才 interrupt，确认变为 `paused` 后按原生协议 resume。不要因任意查询工具错误宣告失败；原生失败阈值只统计连续 mutating-tool failures。`steer` acknowledgement 只证明输入已接收，不证明 child 遵从。不要用不可恢复的 `stop` 代替 interrupt。

恢复只针对实际 run，不重跑整个 workflow，避免重复 planner/executor、覆盖 output 或破坏 gate/hash；保留既有单写者边界。原生配置解析 `needsAttentionAfterMs`、`activeNoticeAfterMs` 和 `failedToolAttemptsBeforeAttention` 等全局阈值；包内不复制或覆盖这些数值。原生异步 composite 没有默认父期限，因此不能声称 planner + executor 总计严格等于某个小时数。

## 有界 provider/transport 恢复

Planner 与 Executor 的 workflow child 以 collected result 进入恢复判定。仅当错误匹配明确的 Responses/stream/transport 中断、保留 session 仍可用、transcript 有有效进展且没有未完成 tool call 时，才沿同一 retained session 继续；每个阶段最多恢复 3 次，保留原 Agent、模型、工具 contract、cwd 与 output contract，不选择 fallback model。

显式 stop/interrupt/detach、timeout、tool/usage budget、process signal、未完成 tool call、没有可证明进展，以及 gate/acceptance 本身的非传输失败均保持 blocked。Planner 的 retained resume 不重复提交 native gate，但会再次运行同一 canonical integrity command 写入 `plan-check.json`；Executor 的同 hash 计划预检仍是继续实施前的完整性边界。恢复尝试和最新 run id 随 workflow 结果返回。

## 产物与验收

receipt、HANDOFF、transport、runtime state 和 result 是适配器/证据，不是 Plan。结果分别报告 `execution-returned`、`acceptance: passed|failed|blocked`、`verification_status: objective_verified|review_completed|live_observation_pending|blocked`；native checked evidence 不等于父验收或 objective verification。缺少 live/model/Web/reload 观察时保持 pending/blocked。

Executor 必须用原生 acceptance-report schema 收尾：`criteriaSatisfied` 每个非空条目只含 `id`、`status`、`evidence`，status 只能是 `satisfied`、`not-satisfied` 或 `not-applicable`；无父 criteria 时使用 `[]`。禁止 `criterion` 字段，不得用宽松自写 parser 代替原生 parser/evaluator。`commandsRun` 只含 `command`、`result`、`summary`，并提供非空 `manualNotes`、`validationOutput`、`residualRisks`；无适用数组使用 `[]`。

历史 receipt 只在无 PLAN.md 时读取，不迁移、不改写。范围、权限、架构或冻结输入变化使用新 revision/package；历史文件只读。工作流不新增 checkpoint，不改全局 Agent/config、依赖、Reader、服务或共享脚本。
