---
name: plan-execute
description: "显式启用的「需求清单 → 执行手册 → 编排执行 → 独立验收」流程：规划 Agent 先交需求清单并停下等用户确认，再写自包含的执行手册，按依赖图分波次编排子 agent，最后由未参与执行的 agent 逐条验收。用于 /skill:plan-execute 或用户明确要求先规划再执行。"
---

# 计划并执行（Plan & Execute）操作指南

本流程对齐 Codex「计划模式并执行」的核心体验：**列一个清晰扎实的计划，用户看一眼确认，然后一气呵成去执行并自测交付**。
坚决反对繁文缛节与过度工程化，绝不让形式主义门禁把流程搞得臃肿复杂、来来回回出不去。
规范遵循共享契约 `PLAN-CONTRACT.md`（设置 `PI_SYNC_ROOT` 时位于 `$PI_SYNC_ROOT/agent/`，否则位于 `~/Sync/pi-state/agent/`）。

## 一、极简分流：拒绝过度工程

- **轻量通道（`--light`，绝大多数任务的首选）**：
  **默认一个实现者**。单一作者连续完成代码修改、自测与文档，确认需求后直接执行，省去单独写手册的二次刹车，最后由独立 QA 自动验收一次。像 Codex 一样干净利落！
- **完整编排通道（仅复杂大型战役）**：
  仅在存在多个独立写入边界需要跨 Agent 并行、或涉及复杂不可逆危险操作时，才让 Planner 编写多 Agent 执行手册 `PLAN.md` 并自动分波次执行。
- **无需本流程**：改动仅一两处的简单任务，直接让主 Agent 使用 `custom-executor` 加 `custom-qa` 完成。

## 二、运行前准备

1. **环境核验**：确认用户级 Agent `custom-planner`、`custom-executor`、`custom-qa` 可用；模型、thinking、fallback 和上下文按原生 Agent 配置解析，不写入计划。
2. **目标与工具**：不限制任务目标位置，不限制 PLAN.md 中声明的远程目标；Executor 可按任务授权使用本地工具、SSH、MCP、浏览器等。子会话 cwd 由 `input.json.worktreePath` 结构化绑定，不依赖任务 prompt 中的 `cd` 命令。
3. **初始化任务目录**：先创建或复用本任务的 Git worktree，再在项目根目录独占创建 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`，并在其中写入 `input.json`：
   ```json
   {
     "projectRoot": "/绝对路径/项目主 checkout",
     "worktreePath": "/绝对路径/本任务 worktree",
     "request": "用户原始需求与核心交付目标",
     "context": "项目规则、WIP状态与授权说明",
     "revision": null
   }
   ```
   `projectRoot` 用于计划门禁、项目身份和 gate；`worktreePath` 用于所有 Planner、Executor、Integrator、QA 子会话的 cwd。两者必须是现有目录；`worktreePath` 缺失时，`execute` 会拒绝启动，避免静默回退到主 checkout。
   > 注：以下命令均可从项目主 checkout 启动，任务目录请传入绝对路径 `<task-dir>`。启动前必须完成 worktree 创建，并把真实路径写入 `input.json`。

## 三、Codex 式极简三步法（推荐）

### 第一步：起草计划与确认（requirements）
1. **生成运行器并启动**：
   ```bash
   node <skill-dir>/launch.mjs requirements <task-dir>
   ```
   父会话发起原生异步调用：`subagent({ workflow: "<runner 路径>", async: true })`。
2. **呈现用户并等待确认**：
   - 门禁自动检查：`node <skill-dir>/check-plan.mjs requirements <task-dir>`
   - 向用户清晰呈现需求与验收标准、范围外约定与待确认问题，**停下等待用户确认**。
   - **无法取证项说明**：若检查结果的 `unverifiable` 中列出需求（即 Planner 在「假设」中以「无法取证：R#」标出的缺少外部权限项），逐条向用户说明，由用户决定是授权、修改验收还是声明免验。
   - 若用户提出修改，新建目录（`revision` 记录上一目录与反馈）重跑。`blocked` 状态必须先解答待确认问题。

### 第二步：用户确认落锁（confirm）
用户明确回复确认后，执行一行命令完成落锁：
```bash
node <skill-dir>/check-plan.mjs confirm <task-dir>
```
系统写入 `requirements-confirmation.json`，需求从此冻结并产生防篡改哈希锁。

### 第三步：一气呵成执行与自测（execute --light）
无需再次编写冗长手册，直接启动轻量执行通道：
```bash
node <skill-dir>/launch.mjs execute <task-dir> --light
```
- 实现者直接按冻结需求编写代码并运行本地测试；
- 完成后工作流自动派遣未参与编写的独立 QA 验收员，对照清单逐条核验生成 `verification.md`；
- 读取 `verification-check.json`，向用户汇报最终结果，全流程交付！

---

## 四、完整编排通道（可选：多作者复杂战役）

仅在确实需要多作者并行与依赖波次编排时使用：
1. 在完成第二步确认后，先起草手册：
   ```bash
   node <skill-dir>/launch.mjs plan <task-dir>
   ```
   Planner 输出自包含手册 `PLAN.md`，门禁生成 `plan-check.json`。
2. 启动波次执行：
   ```bash
   node <skill-dir>/launch.mjs execute <task-dir>
   ```
   系统自动按依赖图分波次并行调度子 Agent，遇不可逆操作暂停，完成后经独立验收交付。

---

## 五、异常诊断与断点续跑（拒绝卡壳）

执行返回 `blocked` 时，对症下药，绝不无谓重跑：

| 错误类别 (`cause`) | 特征与根因 | 应对决策 |
|---|---|---|
| `transient` 且 `retryable: true` | 网络断流、上游 API 502/503/504、连接超时 | **直接断点续跑**：核对工作树后，追加 `--completed <已完成列表>` 重新生成 runner 启动一次，无需打扰用户；若含不可逆任务则 `retryable` 为 `false`，需先核实并请示用户。 |
| `runner-startup` | 运行环境或依赖模块缺失（如 pi-subagents 启动失败） | 环境故障，停止重试，向用户报告并走环境维护。 |
| `halted` | 人工停止、全局硬超时或 Token 预算耗尽 | 不重试，记录断点并报告用户。 |
| `task` | 代码执行报错、门禁拒绝或用例未通过 | 代码逻辑问题，针对性修复缺陷即可，切勿盲目推倒重来。 |

> 注：若 workflow 进程意外退出而缺少 summary，可用 `subagent({ action: "status" })` 检查各子 Agent 状态，将已产生有效输出的 Agent 加入 `--completed` 重启。

## 六、运行监督与控制契约

- **长效运行**：启动原生异步 workflow 时不传 `timeoutMs` 或 `maxRuntimeMs`，由原生全局长硬上限兜底。
- **基于原生事件监督**：子 Agent 配置 `notifyOn: ["active_long_running", "needs_attention"]`。
  - 收到 `active_long_running` 表明正常运行中，继续等待；
  - 收到 `needs_attention` 时，先通过 `status` 和 `transcript` 查看最新上下文；若连续发生变更失败（`mutating-tool failures`），先用 `steer` 纠偏，必要时用 `interrupt` 暂停，确认后用 `resume` 恢复。
- **故障统计边界**：原生故障阈值仅统计连续 `mutating-tool failures`，普通只读查询工具的单次报错不计入失败。
- **遇到不可逆操作**：检测到不可逆任务（删除、覆盖未备份数据、发布等），编排返回 `awaiting-confirmation` 状态并主动暂停。向用户汇报并获得明确确认后，带 `--confirmed <确认的Agent>` 续跑。

## 七、需求事后修订（amend）

若在需求冻结后需要调整某条需求的验收标准或声明免验，在原目录且用户明确同意后运行：
```bash
# 声明某条需求在当前权限/环境下无法验证（text 填写原因）
node <skill-dir>/check-plan.mjs amend <task-dir> <R-id> unverifiable "<原因>"

# 调整某条需求的验收标准
node <skill-dir>/check-plan.mjs amend <task-dir> <R-id> acceptance "<新的验收标准>"
```
修订记录写入 `requirements-amendments.json`。后续启动时自动注入，验收员在 `verification.md` 中将对应需求标记为 `无法验证`，不计入阻断项，最终报告将单独列明。

## 八、产物全景速查

```
.pi/task-plans-by-plan-execute/<任务目录>/
├── input.json                     # [输入] 原始需求与授权
├── REQUIREMENTS.md                # [核心] 冻结的需求与验收标准
├── requirements-confirmation.json # [锁] 确认记录与 SHA-256 防篡改锁
├── requirements-amendments.json   # [修订] 用户事后批准的免验或标准微调（按需）
├── PLAN.md                        # [手册] 执行手册与波次编排（仅完整通道，轻量无）
├── result.<A#>.md                 # [产物] 执行者自测结果与证据
└── verification.md                # [终审] 独立 QA 逐条验收结论表
```
