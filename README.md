# pi-plan-execute

两角色工作流：`custom-planner` 写唯一 canonical `PLAN.md`，`custom-executor` 读取同一计划实施和自验。使用 `/skill:plan-execute`，或明确要求先规划再执行。

共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`。读取前先对选定的共享根目录执行 `realpath`，再从 canonical source tree 解析 Package 文件和相对链接；`~/.pi/agent` 只是 runtime alias，不是另一份源码，也不是 contract 的推导起点。若 source/runtime 两个视图都存在，先核对 `samefile`/inode 和所读文件的 SHA-256；不一致就停止，不从另一份视图继续。Pi 与 ChatGPT 使用相同 frontmatter、八段正文、Task/Stage labels、admission 和 hash 语义；runtime 不合并。

## 工具与目标

`plan-execute` 只编排 planner、canonical `PLAN.md`、executor 和验收，不规定目标资源的位置或远程工具。Executor 可按任务授权和项目规则使用本地工具、SSH、MCP、浏览器或项目 adapter；远程目标、transport、写入边界和停止条件写入 PLAN.md 正文。

`project_root`、`investigation_host`、`execution_host` 只绑定 workflow workspace 与 Agent runtime，防止计划被错误 workspace 或 runtime 接续；它们不要求目标源码或服务与 Agent 同机。目标项目仍负责 worktree、单写者、测试、发布和其他安全边界。

## Canonical PLAN.md

新任务目录为 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`。Planner 原生 output 直接保存 `PLAN.md`，不再生成新 `plan-receipt.json`。PLAN.md 固定 JSON-literal frontmatter：

`type, schema, id, revision, status, tier, project_root, investigation_host, execution_host, execution_strategy, execution_driver, planned_child_count, stage_count`

正文固定 `Goal / Scope / Decisions / Constraints / Tasks / Acceptance / Risks / Open Questions`。每个 Task/Stage 固定 `id / title / owner / responsibility / depends_on / actions / completion criterion / acceptance / expected evidence / stop/escalation`。S 仍是同一短 PLAN.md，不强制 steps/checkpoint。

`S/M` 可在现有 Pi serial runtime 执行；`L/P` 必须 `status: blocked`，不能把串行 workflow 冒充阶段或并行支持。Plan 不写 model/provider/thinking/fallback/runtime evidence。

## Adapter gate

`check-plan.mjs` 在 workflow workspace 运行，绑定 PLAN.project_root 到 cwd realpath、两个 host 到 Agent runtime 的 Node os.hostname()；workflow 自动进入 input.cwd 后执行 gate 与同 hash 预检。该 gate 不限制 PLAN.md 中的远程目标或 Executor 使用的受权 transport。`check-plan.mjs` 返回统一 `{ready,status,hash,planPath}`，先读 PLAN.md；仅在 PLAN.md 不存在时只读兼容旧 `plan-receipt.json`。canonical 与 receipt 并存时 canonical 优先，canonical 失败不回退。planner 显式禁用继承的 native acceptance，仅使用单一 `gate` 验证 PLAN.md，避免顶层 workflow acceptance 与 child gate 形成非法组合。gate 把统一检查结果落到任务目录的 `plan-check.json`，并在 gate 命令内断言 ready 状态、canonical 路径和 SHA-256；workflow 不依赖 native `verifyRuns` 未保留的 stdout。executor 从该冻结证据读取 hash 并再次校验当前 PLAN.md。blocked、损坏或漂移时不启动或不继续 executor。

receipt、result、native run/acceptance 和父会话最终证据保持原有边界。结果分开报告 `execution-returned`、native checked evidence、`acceptance` 和 `verification_status`；检查通过不代表业务目标已验证。

## 有界 provider/transport 恢复

Planner 与 Executor 的 workflow child 以 collected result 进入恢复判定。仅当错误匹配明确的 Responses/stream/transport 中断、保留 session 仍可用、transcript 有有效进展且没有未完成 tool call 时，才沿同一 retained session 继续；每个阶段最多恢复 3 次，保留原 Agent、模型、工具 contract、cwd 与 output contract，不选择 fallback model。

显式 stop/interrupt/detach、timeout、tool/usage budget、process signal、未完成 tool call、没有可证明进展，以及 gate/acceptance 本身的非传输失败均直接保持 blocked。Planner 的 retained resume 不重复提交 native gate，但会再次运行同一 canonical integrity command 写入 `plan-check.json`；Executor 的同 hash 计划预检仍是继续实施前的完整性边界。恢复尝试和最新 run id 会随 workflow 结果返回。

Executor acceptance-report 使用原生 schema：`criteriaSatisfied` 条目必须是 `{ id, status, evidence }`，status 只能为 `satisfied`、`not-satisfied`、`not-applicable`；没有父 criteria 时使用空数组。`criterion` 是非法字段，测试直接调用已安装 native parser/evaluator 覆盖合法报告通过与旧形状拒绝；不使用宽松自写校验。

## 长任务监督

workflow 保留原生全局长硬上限：顶层异步启动和 planner/executor child 都不传 `timeoutMs`、`maxRuntimeMs`，不复制全局 8h 数值，也不设置短期限。两个 child 使用明确 label（`Draft canonical plan`、`Execute approved plan`）和原生 control，订阅 `active_long_running`、`needs_attention`，通知渠道为 `event`、`async`。阈值归 `pi-subagents` 全局配置解析，包只声明启用和事件类型，不覆盖 `needsAttentionAfterMs`、`activeNoticeAfterMs` 或失败阈值。

父会话由原生事件唤醒后，以事件中的真实 `runId` 读取 `status`/`transcript`：有效进展继续运行；无进展或连续 mutating-tool failures 先 `steer`，确认需要接管才 `interrupt`，确认 `paused` 后再 `resume`。`active_long_running` 不是失败，activity state 也不是 lifecycle status；不做 sleep/status 轮询，不加 monitor 子 Agent、checkpoint 或自动重启。恢复单个 child，不重跑整个 workflow，避免重复写入和破坏 PLAN gate/hash。真实通知投递、steer/interrupt/resume 仍需现场观察，离线回归不替代 live 验证。

## 配置归属

全局 Agent `custom-planner` / `custom-executor` 管理模型、thinking、fallback、工具和角色方法。workflow 只传本次 request、cwd、规则/WIP/授权、output/gate 和原生 control，不覆盖 Agent 配置，不新增依赖、Extension、Reader、服务或 shared bin。

## Regression

```bash
node ~/Sync/pi-state/agent/packages/pi-plan-execute/test.mjs
```

测试使用已安装 Pi Skill loader 与 `pi-subagents`，模拟 planner/executor 文本，不调用模型、不启动 Agent、不改用户配置；覆盖 canonical 生成/读取、统一 signature、legacy fallback、canonical precedence、hash drift、symlink CLI alias、adapter envelope 隔离、Pi L/P blocked，以及 provider abort 的有界 retained-session 恢复和安全拒绝条件。
