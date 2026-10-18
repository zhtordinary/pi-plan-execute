---
name: plan-execute
description: "显式启用的「需求清单 → 执行手册 → 编排执行 → 独立验收」流程：规划 Agent 先交需求清单并停下等用户确认，再写自包含的执行手册，按依赖图分波次编排子 agent，最后由未参与执行的 agent 逐条验收。用于 /skill:plan-execute 或用户明确要求先规划再执行。"
---

# 需求 ➔ 方案 ➔ 执行 ➔ 验收 操作指南

本流程为复杂任务提供「需求清单 ➔ 用户确认 ➔ 执行方案 ➔ 波次执行 ➔ 独立验收」的标准交付机制。
规范遵循共享契约 `PLAN-CONTRACT.md`（设置 `PI_SYNC_ROOT` 时位于 `$PI_SYNC_ROOT/agent/`，否则位于 `~/Sync/pi-state/agent/`）。

## 一、通道选择与适用场景

- **完整通道（默认）**：涉及多个模块、跨 Agent 协作、存在复杂依赖或不可逆操作的较大型任务。Planner 编写完整的执行手册并分波次编排。
- **轻量通道（`--light`）**：单一写入边界的任务。需求清单确认后直接跳过手册编写，由单一实现者连续完成开发与自测，最后经独立验收。
- **无需本流程**：修改仅有几处、改动一目了然的小任务，直接使用 `custom-executor` 加 `custom-qa` 即可。

> **轻量规划原则**：默认一个实现者完成代码核对、实现、自测与文档。仅在存在明确的独立写入边界且有实际并行收益时才拆分多作者；子 Agent 简报通过任务编号引用目标/验收，公共安全规则集中写一次，避免冗余。

## 二、准备工作（预检）

1. **环境与角色核验**：确认用户级 Agent `custom-planner`、`custom-executor`、`custom-qa` 可用；模型、thinking、fallback 和上下文按原生 Agent 配置解析，不写入计划。
2. **目标与工具**：不限制任务目标位置，不限制 PLAN.md 中声明的远程目标；Executor 可按任务授权使用本地工具、SSH、MCP、浏览器等。
3. **初始化任务目录**：在项目根目录独占创建 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`，并在其中写入 `input.json`：
   ```json
   {
     "request": "用户原始需求与验收目标",
     "context": "项目规则、WIP状态与授权说明",
     "revision": null
   }
   ```
   > 注：后续所有命令均在项目根目录（cwd）执行，任务目录请传入绝对路径 `<task-dir>`。

## 三、标准四步执行流程

### 第一步：起草需求清单（requirements）
1. **生成运行器并启动**：
   ```bash
   node <skill-dir>/launch.mjs requirements <task-dir>
   ```
   父会话据此发起原生异步调用：`subagent({ workflow: "<runner 路径>", async: true })`。
2. **检查与呈现用户**：
   - 运行检查门禁：`node <skill-dir>/check-plan.mjs requirements <task-dir>`
   - 提取并向用户完整展示《需求清单》、《范围外约定》以及《待确认问题》，**停下等待用户确认**。
   - **无法取证项说明**：若检查结果的 `unverifiable` 中列出需求（即 Planner 在「假设」中以「无法取证：R#」标出、在当前授权下无法取得客观证据的项目），逐条向用户说明缺失原因，由用户决定是补充授权、修改验收标准，还是声明为免验项。
   - 若用户提出修改或回答问题：创建新任务目录（`revision` 记录前一目录与反馈）重做本步。`blocked` 状态的需求清单不可确认，必须先回答并解决待确认问题。

### 第二步：用户确认与冻结（confirm）
用户明确确认无误后，执行确认命令落锁：
```bash
node <skill-dir>/check-plan.mjs confirm <task-dir>
```
系统将写入 `requirements-confirmation.json`，需求清单从此冻结并产生防篡改哈希锁。若用户同意声明某些需求免验，紧接着执行「需求修订（amend）」。

### 第三步：起草执行手册（plan，仅完整通道）
轻量通道（`--light`）跳过此步直接进入第四步。完整通道执行：
1. **生成运行器并启动**：
   ```bash
   node <skill-dir>/launch.mjs plan <task-dir>
   ```
   启动异步子 Agent。Planner 在冻结需求下产出自包含执行手册 `PLAN.md`。
2. **门禁校验**：门禁自动核验需求覆盖、无环依赖与输出无重叠，将结果写入 `plan-check.json`。若有待决问题导致 `blocked`，需返回第一步修订。

### 第四步：编排执行与独立验收（execute）
1. **启动执行**：
   - 完整通道：`node <skill-dir>/launch.mjs execute <task-dir>`（由 `check-plan.mjs orchestrate` 自动从手册推导波次与简报）
   - 轻量通道：`node <skill-dir>/launch.mjs execute <task-dir> --light`
   系统按波次并行调度子 Agent，波次内并行、波次间串行；全部完成后自动派遣独立验收员。
2. **执行中交互与状态处理**：
   - **等待确认（`awaiting-confirmation`）**：检测到不可逆任务（删除、覆盖未备份数据、发布等），编排主动暂停。向用户汇报并获得明确确认后，带参数续跑：
     ```bash
     node <skill-dir>/launch.mjs execute <task-dir> --completed <已完成列表> --confirmed <确认的Agent>
     ```
   - **执行返回（`execution-returned`）**：读取 `verification-check.json`，独立验收员已对照需求清单完成逐条核验并生成 `verification.md`，父会话据此做最终判定。

## 四、异常诊断与断点续跑决策

执行返回 `blocked` 时，根据 `cause` 与 `step` 定位处理：

| 错误类别 (`cause`) | 特征与根因 | 应对决策 |
|---|---|---|
| `transient` 且 `retryable: true` | 网络断流、上游 API 502/503/504、连接超时 | **直接断点续跑**：父会话核对工作树后，直接追加 `--completed <已完成列表>` 重新生成 runner 启动一次，无需打扰用户；若含不可逆任务则 `retryable` 为 `false`，需先核实并请示用户。 |
| `runner-startup` | 运行环境或依赖模块缺失（如 pi-subagents 启动失败） | 环境故障，停止重试，向用户报告并走环境维护流程。 |
| `halted` | 人工停止、全局硬超时或 Token 预算耗尽 | 不重试，记录断点并报告用户。 |
| `task` | 代码执行报错、门禁拒绝或用例未通过 | 任务本身缺陷。如果是关键方案偏差，交回规划阶段调整，切勿盲目自行扩权。 |

> 注：若 workflow 进程意外退出而缺少 summary，可用 `subagent({ action: "status" })` 检查各子 Agent 状态，将已产生有效输出的 Agent 加入 `--completed` 重启。

## 五、运行监督与控制契约

- **不设置短期限**：启动原生异步 workflow 时不传 `timeoutMs` 或 `maxRuntimeMs`，由原生全局长硬上限兜底。
- **基于原生事件监督**：子 Agent 配置 `notifyOn: ["active_long_running", "needs_attention"]`。
  - 收到 `active_long_running` 表明正常运行中，继续等待；
  - 收到 `needs_attention` 时，先通过 `status` 和 `transcript` 查看最新上下文；若连续发生变更失败（`mutating-tool failures`），先用 `steer` 纠偏，必要时用 `interrupt` 暂停，确认后用 `resume` 恢复。
- **故障统计边界**：原生故障阈值仅统计连续 `mutating-tool failures`，普通只读查询工具的单次报错不计入失败。

## 六、需求修订（amend）

若在需求冻结后需要调整某条需求的验收标准或声明免验，在原目录且用户明确同意后运行：
```bash
# 声明某条需求在当前权限/环境下无法验证（text 填写原因）
node <skill-dir>/check-plan.mjs amend <task-dir> <R-id> unverifiable "<原因>"

# 调整某条需求的验收标准
node <skill-dir>/check-plan.mjs amend <task-dir> <R-id> acceptance "<新的验收标准>"
```
修订记录写入 `requirements-amendments.json`。后续启动时自动注入，验收员在 `verification.md` 中将对应需求标记为 `无法验证`，不计入阻断项（`verification-check.json` 的状态标记为 `required-passed-except-declared`），最终报告将单独列明。若发生核心架构或范围重大变动，则应新建任务目录通过 `revision` 迭代。

## 七、产物结构全景图

```
.pi/task-plans-by-plan-execute/<任务目录>/
├── input.json                     # [输入] 原始需求、项目背景与授权说明
├── runner.<phase>.js              # [运行] 自包含的工作流执行脚本
├── REQUIREMENTS.md                # [核心] 冻结的需求清单（用户确认的真源）
├── requirements-confirmation.json # [锁] 需求清单确认记录与 SHA-256 防篡改锁
├── requirements-check.json        # [门禁] 需求格式与可验证性检查结果
├── requirements-amendments.json   # [修订] 用户事后批准的需求免验或标准微调
├── PLAN.md                        # [方案] 执行手册（任务分解与波次编排，轻量通道无）
├── plan-check.json                # [门禁] 执行方案的依赖图、路径隔离与波次检查
├── result.<A#>.md                 # [产物] 各子 Agent 执行结果与自测证据表
├── result.integration.md          # [产物] 集成者联合验证报告（可选）
├── verification.md                # [终审] 独立 QA 逐条验收结论表（通过/未通过/无法验证）
└── verification-check.json        # [门禁] 验收报告完整性与阻断项判定
```
