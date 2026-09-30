# pi-plan-execute

两角色工作流：`custom-planner` 写唯一 canonical `PLAN.md`，`custom-executor` 读取同一计划实施和自验。使用 `/skill:plan-execute`，或明确要求先规划再执行。

共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`。读取前先对选定的共享根目录执行 `realpath`，再从 canonical source tree 解析 Package 文件和相对链接；`~/.pi/agent` 只是 runtime alias，不是另一份源码，也不是 contract 的推导起点。若 source/runtime 两个视图都存在，先核对 `samefile`/inode 和所读文件的 SHA-256；不一致就停止，不从另一份视图继续。Pi 与 ChatGPT 使用相同 frontmatter、八段正文、Task/Stage labels、admission 和 hash 语义；runtime 不合并。

## Canonical PLAN.md

新任务目录为 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`。Planner 原生 output 直接保存 `PLAN.md`，不再生成新 `plan-receipt.json`。PLAN.md 固定 JSON-literal frontmatter：

`type, schema, id, revision, status, tier, project_root, investigation_host, execution_host, execution_strategy, execution_driver, planned_child_count, stage_count`

正文固定 `Goal / Scope / Decisions / Constraints / Tasks / Acceptance / Risks / Open Questions`。每个 Task/Stage 固定 `id / title / owner / responsibility / depends_on / actions / completion criterion / acceptance / expected evidence / stop/escalation`。S 仍是同一短 PLAN.md，不强制 steps/checkpoint。

`S/M` 可在现有 Pi serial runtime 执行；`L/P` 必须 `status: blocked`，不能把串行 workflow 冒充阶段或并行支持。Plan 不写 model/provider/thinking/fallback/runtime evidence。

## Adapter gate

`check-plan.mjs` 在项目 cwd 运行，绑定 PLAN.project_root 到 cwd realpath、两个 host 到本机 Node os.hostname()；workflow 自动进入 input.cwd 后执行 gate 与同 hash 预检。`check-plan.mjs` 返回统一 `{ready,status,hash,planPath}`，先读 PLAN.md；仅在 PLAN.md 不存在时只读兼容旧 `plan-receipt.json`。canonical 与 receipt 并存时 canonical 优先，canonical 失败不回退。planner gate 与 executor 使用同一 hash；blocked、损坏或漂移时不启动 executor。

receipt、result、native run/acceptance 和父会话最终证据保持原有边界。结果分开报告 `execution-returned`、native checked evidence、`acceptance` 和 `verification_status`；检查通过不代表业务目标已验证。

## 配置归属

全局 Agent `custom-planner` / `custom-executor` 管理模型、thinking、fallback、工具和角色方法。workflow 只传本次 request、cwd、规则/WIP/授权和 output/gate，不覆盖 Agent 配置，不新增依赖、Extension、Reader、服务或 shared bin。

## Regression

```bash
node ~/Sync/pi-state/agent/packages/pi-plan-execute/test.mjs
```

测试使用已安装 Pi Skill loader 与 `pi-subagents`，模拟 planner/executor 文本，不调用模型、不启动 Agent、不改用户配置；覆盖 canonical 生成/读取、统一 signature、legacy fallback、canonical precedence、hash drift、adapter envelope 隔离和 Pi L/P blocked。
