# pi-plan-execute

「需求清单 → 执行手册 → 编排执行 → 独立验收」工作流。`custom-planner` 先交需求清单并停下等用户确认，再写自包含的执行手册；手册里的子 agent 简报由 `custom-executor` 按依赖图分波次执行，最后由未参与执行的 `custom-qa` 对照需求清单逐条验收。使用 `/skill:plan-execute`，或明确要求先规划再执行。

共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`。读取前先对选定的共享根目录执行 `realpath`，再从 canonical source tree 解析 Package 文件和相对链接；`~/.pi/agent` 只是 runtime alias，不是另一份源码，也不是 contract 的推导起点。若 source/runtime 两个视图都存在，先核对 `samefile`/inode 和所读文件的 SHA-256；不一致就停止，不从另一份视图继续。Pi 与 ChatGPT 使用相同的文档格式、准入规则、编排派生和状态词汇；runtime 不合并。

## 轻量默认值

共享契约的「轻量规划」适用于 Pi 与 ChatGPT。默认一个实现者，来源/接口核对、实现、测试和文档在同一作者任务内连续完成；仅在独立写入边界有并行收益或项目所有权要求时拆分。任务按真实依赖/交付/人工确认门划分，简报用任务编号引用目标与验收。共同边界写一次，规则/历史用精确路径引用。

作者已完成联合检查时「集成步骤」写 `无`；否则只给额外集成者尚需完成的工作。workflow 自动派遣一次独立 `custom-qa`，计划只在「验证」节写方法。集成/验收核对原始证据和输入身份，针对缺失、漂移或高风险项复跑。数据保全、冻结哈希、不可逆确认和逐项证据要求保持完整；schema 1/2 与既有冻结任务兼容。

## 组成

| 文件 | 职责 |
| --- | --- |
| `skills/plan-execute/SKILL.md` | 父会话操作流程：预检、三次启动、用户确认、不可逆确认与续跑、收尾 |
| `skills/plan-execute/check-plan.mjs` | 校验器与派生：`requirements`、`confirm`、`plan`、`orchestrate`、`verify`；返回 JSON，退出码表达准入 |
| `skills/plan-execute/launch.mjs` | 读取任务目录的 `input.json`，写出自包含的 `runner.<phase>.js` |
| `skills/plan-execute/workflow.js` | 三个阶段 `requirements`、`plan`、`execute` 的原生 workflow |

## 工具与目标

`plan-execute` 只编排 planner、冻结文档、子 agent、集成者和验收员，不规定目标资源的位置或远程工具。Executor 可按任务授权和项目规则使用本地工具、SSH、MCP、浏览器或项目 adapter；远程目标、transport、写入边界和停止条件写入 PLAN.md 正文。

`project_root`、`investigation_host`、`execution_host` 只绑定 workflow workspace 与 Agent runtime，防止计划被错误 workspace 或 runtime 接续；它们不要求目标源码或服务与 Agent 同机。目标项目仍负责 worktree、单写者、测试、发布和其他安全边界。

## 流程与文档

新任务目录为 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`，父会话先写入 `input.json`。

1. `launch.mjs requirements` → Planner 原生 output 保存 `REQUIREMENTS.md`（需求清单、范围外、假设、待确认问题）。父会话交给用户，用户确认后 `check-plan.mjs confirm` 写入 `requirements-confirmation.json`，需求冻结；有修改则用新的任务目录重做。
2. `launch.mjs plan` → Planner 在冻结的需求下保存 `PLAN.md`：总体架构与关键决策、任务分解（含依赖图）、子 agent 编排（每个子 agent 一份独立简报）、集成步骤、验证、风险与回退。planner gate 把结果写入 `plan-check.json`。
3. `launch.mjs execute` → 从冻结的手册派生波次，波次内并行；含不可逆任务的子 agent 在其波次启动前返回 `awaiting-confirmation`，用户确认后用 `--completed`/`--confirmed` 续跑。全部完成后按需由集成者合并，再由独立验收员写出 `verification.md`，`verification-check.json` 汇总逐条结论。

PLAN.md 的 frontmatter 只含 `type, schema, id, revision, status, requirements_hash, project_root, investigation_host, execution_host`。同一波次内子 agent 的输出位置不得重叠，受管 worktree/单写者等额外隔离由目标项目规则决定。计划不写 model/provider/thinking/fallback/runtime evidence。

## 门禁

`check-plan.mjs` 在 workflow workspace 运行，绑定 project_root 到 cwd realpath、两个 host 到 Agent runtime 的 Node os.hostname()；该 gate 不限制 PLAN.md 中的远程目标或 Executor 使用的受权 transport。`plan` 检查还要求：需求清单已确认且字节未变、`requirements_hash` 一致、每个必须/应该需求被任务覆盖、任务与子 agent 依赖无环、同一波次输出位置不重叠。planner 与 verifier 显式禁用继承的 native acceptance，仅使用单一 `gate`，避免顶层 workflow acceptance 与 child gate 形成非法组合；gate 把检查结果落到任务目录并在命令内断言 canonical 路径和 SHA-256，不依赖 native `verifyRuns` 未保留的 stdout。blocked、损坏或漂移时不启动或不继续执行。

结果分开报告 `execution-returned`、native checked evidence、`acceptance` 和 `verification_status`；检查通过不代表业务目标已验证，最终判定属于父会话。

## 有界 provider/transport 恢复

每个 workflow child 以 collected result 进入恢复判定。仅当错误匹配明确的 Responses/stream/transport 中断、保留 session 仍可用、transcript 有有效进展且没有未完成 tool call 时，才沿同一 retained session 继续；每个 child 最多恢复 3 次，保留原 Agent、模型、工具 contract、cwd 与 output contract，不选择 fallback model。

显式 stop/interrupt/detach、timeout、tool/usage budget、process signal、未完成 tool call、没有可证明进展，以及 gate/acceptance 本身的非传输失败均直接保持 blocked。Planner 与验收员的 retained resume 不重复提交 native gate，但会再次运行同一 canonical gate 命令；子 agent 与集成者的同哈希计划预检仍是继续实施前的完整性边界。恢复尝试和最新 run id 会随 workflow 结果返回。

子 agent 的 acceptance-report 使用原生 schema：`criteriaSatisfied` 条目必须是 `{ id, status, evidence }`，status 只能为 `satisfied`、`not-satisfied`、`not-applicable`；没有父 criteria 时使用空数组。`criterion` 是非法字段，测试直接调用已安装 native parser/evaluator 覆盖合法报告通过与旧形状拒绝；不使用宽松自写校验。

## 长任务监督

workflow 保留原生全局长硬上限：每次异步启动和所有 child 都不传 `timeoutMs`、`maxRuntimeMs`，不复制全局 8h 数值，也不设置短期限。child 使用明确 label（`Draft requirements`、`Draft playbook`、`Execute A1`、`Integrate`、`Verify independently`）和原生 control，订阅 `active_long_running`、`needs_attention`，通知渠道为 `event`、`async`。阈值归 `pi-subagents` 全局配置解析，包只声明启用和事件类型，不覆盖 `needsAttentionAfterMs`、`activeNoticeAfterMs` 或失败阈值。

父会话由原生事件唤醒后，以事件中的真实 `runId` 读取 `status`/`transcript`：有效进展继续运行；无进展或连续 mutating-tool failures 先 `steer`，确认需要接管才 `interrupt`，确认 `paused` 后再 `resume`。`active_long_running` 不是失败，activity state 也不是 lifecycle status；不做 sleep/status 轮询，不加 monitor 子 Agent、checkpoint 或自动重启。恢复单个 child，不重跑整个 workflow，避免重复写入和破坏冻结哈希。真实通知投递、steer/interrupt/resume、并行波次的真实写入隔离仍需现场观察，离线回归不替代 live 验证。

## 配置归属

全局 Agent `custom-planner` / `custom-executor` / `custom-qa` 管理模型、thinking、fallback、工具和角色方法。workflow 只传本次 request、cwd、规则/WIP/授权、output/gate 和原生 control，不覆盖 Agent 配置，不新增依赖、Extension、Reader、服务或 shared bin。

## Regression

```bash
node ~/Sync/pi-state/agent/packages/pi-plan-execute/test.mjs
```

测试使用已安装 Pi Skill loader 与 `pi-subagents`，模拟 planner/executor/验收员文本，不调用模型、不启动 Agent、不改用户配置；覆盖共享语料（`PLAN-CONTRACT.fixture.json`）、需求确认链、准入拒绝、编排波次与并行、不可逆暂停与续跑、独立验收表、launch runner，以及 provider abort 的有界 retained-session 恢复和安全拒绝条件。
