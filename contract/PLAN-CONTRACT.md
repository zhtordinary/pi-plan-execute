# 需求清单与执行手册契约

Pi `plan-execute` 与 ChatGPT `chatgpt-plan-execute` 共用本契约。两份冻结文档——`REQUIREMENTS.md`（需求清单）和 `PLAN.md`（执行手册）——是唯一的规划来源；receipt、HANDOFF、transport、runner、workflow 文件只是适配器信封，不是计划。`PLAN-CONTRACT.fixture.json` 是两个入口的校验器共同通过的无模型语料。

读取本文件前，对选定的共享根目录（设置了 `PI_SYNC_ROOT` 时为 `$PI_SYNC_ROOT`，否则为 `~/Sync/pi-state`）执行 `realpath`，从 canonical source tree 解析文件和相对链接；`~/.pi/agent` 只是 runtime alias，不是另一份源码。source/runtime 两个视图都存在时，核对 `samefile`/inode 与 SHA-256，不一致就停止。

## 流程

1. **需求清单**：Planner 只交付 `REQUIREMENTS.md`，然后停下。
2. **用户确认**：父会话把需求清单交给用户。用户有修改或回答待确认问题时，用新的任务目录（`revision` 加一）重做第一步；用户确认后，父会话写入 `requirements-confirmation.json`，需求清单从此冻结。
3. **执行手册**：Planner 在冻结的需求下交付 `PLAN.md`。手册自包含：执行者看不到规划对话，无需提问即可开工。
4. **执行**：默认一个实现者完成修改、测试与文档；有独立写入边界时按依赖图并行。只有跨作者合并或联合验证需要额外工作时，才按「集成步骤」派遣集成者。
5. **独立验收**：一个未参与执行的 agent 对照需求清单逐条验收，写出 `verification.md`。

归属：Planner 拥有 `REQUIREMENTS.md` 与 `PLAN.md`；父会话拥有适配器信封、`requirements-confirmation.json` 和最终验收；Executor 只读计划、写自己的结果，不改计划；验收员只写 `verification.md`。

## 轻量规划

- **默认一个实现者**：同一组件的来源核对、接口复核、实现、测试和文档由同一作者连续完成。任务块只在真实依赖、交付边界或人工确认门不同的时候拆开；需求数量不是阶段或 Agent 数量。
- **按边界拆分**：额外作者必须有独立输出、可用的接口输入，以及并行收益或项目要求的所有权隔离。父会话负责准入与协调；只有需要独立调查产物、跨作者接口设计或集成工作时，才增加相应角色。
- **一次写清**：需求表描述行为与验收，不放执行日志；共同范围/路径/授权在架构节写一次，任务给动作与检查，Agent 简报用任务编号引用目标与验收，只补输入、输出和接口边界。固定标签可写「无」；没有实际备选方案时「放弃的方案」写「无」。自包含意味着无需规划对话，不是复制已能定位的规则、历史清单和原始回执。
- **证据按需刷新**：冻结哈希与写入前来源/owner/WIP 检查保留。修订读取已有结果，只刷新漂移输入及其受影响检查；通过且输入未变的检查复用原始证据。环境阻塞在验证节集中列明，按需求区分本项受阻和全局安全阻塞。
- **集成按需**：实现者完成自己的测试和文档；单作者或最后一位作者已完成联合检查时，「集成步骤」写「无」。需要额外集成时只写尚未完成的合并/联合检查，修复交回原作者；来源变化后重跑受影响检查。
- **独立验收一次**：workflow 在实现及必要集成后自动派遣未参与执行的 `custom-qa`。计划的任务/Agent 清单只包含实现工作；「验证」节给验收方法，不另建验收 Agent 或第二份验收报告。验收员逐项核查真实证据，缺证据、输入漂移或高风险项针对性复跑，不机械重跑全套。
- **长度随决策增长**：用能执行的最短计划，不用固定字数或角色数限额。权限上限、不可逆确认、数据保全和客观验收完整保留。

## REQUIREMENTS.md

frontmatter 为 JSON-literal：每行一个键，键序固定，不得有额外键。

```markdown
---
type: "pi-requirements"
schema: 1
id: "task-slug"
revision: 1
status: "ready"
project_root: "/canonical/project"
---
## 需求清单
| 编号 | 需求描述 | 优先级 | 验收标准 |
|---|---|---|---|
| R1 | 新增导出接口 | 必须 | `curl /export` 返回 200 且含 id 字段 |
## 范围外
- 明确不做的事
## 假设
- 你做出的推断
## 待确认问题
无
```

- `status` 为 `ready` 或 `blocked`；`schema` 必须是整数字面量 `1`，`"1"`、`1.0`、`1e0` 均被拒绝。
- 正文恰有这四个二级标题，顺序固定。`需求清单` 只含一张表，列固定；编号形如 `R1`、`R2`，唯一；优先级只能是 `必须`、`应该`、`可选`；描述与验收标准非空，验收标准必须可客观检验；单元格内不得出现竖线。
- `范围外` 与 `假设` 非空（没有内容时写 `无`）。
- 验收标准在任务授权内可取证。依赖授权外操作（真实模型请求、重启、发布、远程写入等）才能取证的行为，把验收写成授权内的替代证据，并在 `假设` 写明替代原因；确无替代证据的需求，在 `假设` 以 `无法取证：R#` 开头逐条列出缺少的授权或环境，由父会话在确认时请用户决定：授权、修改验收，或声明无法验证（见 `requirements-amendments.json`）。校验器不判断证据可得性，Pi 的 `requirements` 检查结果把这些编号列在 `unverifiable`。
- `待确认问题` 记录信息不足、会影响方案、不得自行猜测的地方：`ready` 要求它为空（`无`），`blocked` 要求它非空。`blocked` 的需求清单不能被确认。

## requirements-confirmation.json

```json
{"schema": 1, "requirements_hash": "<REQUIREMENTS.md 的 SHA-256>", "confirmed_at": "<ISO 时间>"}
```

只由父会话在用户明确确认后写入，独占创建，之后只读。需求清单字节变化后，哈希不再匹配，`PLAN.md` 准入失败。

## requirements-amendments.json

用户在需求冻结之后批准的逐条需求修订，由父会话在用户明确同意后写入：

```json
{"schema": 1, "requirements_hash": "<REQUIREMENTS.md 的 SHA-256>", "items": [{"id": "R19", "kind": "unverifiable", "text": "<原因>", "confirmed_at": "<ISO 时间>"}]}
```

- `kind` 为 `unverifiable`（该需求在当前授权和环境下无法验证，`text` 写原因）或 `acceptance`（`text` 是替代的验收标准）。同一需求只保留最近一条。
- 修订绑定需求哈希：需求清单字节变化后文件失效，`verify` 拒绝。修订不改变 `REQUIREMENTS.md`、任务覆盖或波次派生。
- 规划、执行和验收按修订口径工作：`acceptance` 以新验收标准为准；`unverifiable` 的需求在验收表写 `无法验证`，不计入阻断。
- 两个入口各自写入：Pi 用 `check-plan.mjs amend`，ChatGPT 用 `handoff.py amend`；文件格式与校验相同。ChatGPT 包把它登记为父会话拥有的可变证据，不进入冻结哈希，其余未知根条目仍被拒绝。

## PLAN.md

```markdown
---
type: "pi-plan"
schema: 2
id: "task-slug"
revision: 1
status: "ready"
requirements_hash: "<REQUIREMENTS.md 的 SHA-256>"
project_root: "/canonical/project"
investigation_host: "host-that-investigated"
execution_host: "host-that-executes"
---
## 总体架构与关键决策
## 任务分解
## 子 agent 编排
## 集成步骤
## 验证
## 风险与回退
```

`schema` 必须是整数字面量 `2`。`status` 为 `ready` 或 `blocked`；`blocked` 保留同样的 frontmatter 与六个标题，内容可不完整，但不得启动任何 Executor。正文恰有这六个二级标题，顺序固定，`ready` 时每节非空。不得出现名为 `model`、`provider`、`thinking`、`fallback`、`runtime`、`runtime evidence`、`evidence` 的字段：这些属于适配器。

**总体架构与关键决策**用列表行书写，下列四个标签各至少出现一次且非空：`- 架构:`、`- 决策:`、`- 理由:`、`- 放弃的方案:`。

**任务分解**由若干 `### T1 — 标题` 块组成，每块恰有下列标签各一次且非空：

| 标签 | 含义 |
|---|---|
| `需求` | 对应的需求编号列表，如 `R1, R2` |
| `依赖` | 依赖的任务编号列表；无依赖写 `无`。依赖关系就是依赖图 |
| `执行者` | 恰好一个子 agent 编号，如 `A1` |
| `动作` | 有界动作 |
| `完成条件` | 可观察的完成条件 |
| `检查` | 该阶段的检查方法 |
| `不可逆` | `否`，或以 `是` 开头并说明（如 `是：覆盖旧表且无法恢复`） |

**子 agent 编排**默认一个 `### A1 — 名称` 块；额外作者须符合「轻量规划」的边界条件，并说明拆分理由。每块恰有下列标签各一次且非空：`拆分理由`、`目标`、`输入`、`输出格式`、`输出位置`、`接口约定`、`验收标准`、`禁止事项`、`需求`。`输出位置` 是路径列表（只读写 `无`），`需求` 必须等于该子 agent 全部任务 `需求` 的并集。

**集成步骤**仅写需要额外集成者执行的合并、冲突处理与联合检查；已由实现者完成或没有此类工作时写 `无`。**验证**按需求集中写检查命令、预期结果、已有证据与受阻项，以及 workflow 的独立验收员如何核查。**风险与回退**写可能失败的点和出错后的处理；不可逆操作必须由任务的 `不可逆` 标签标出，并要求执行者暂停等待人工确认。

### 准入规则

`ready` 的 `PLAN.md` 同时满足：

- `requirements_hash` 等于冻结的 `REQUIREMENTS.md` 的 SHA-256，且与 `requirements-confirmation.json` 一致；
- 任务编号、子 agent 编号各自唯一；任务引用的需求编号都存在，依赖的任务都存在、不依赖自身、无环；`执行者` 必须是已声明的子 agent；
- 每个 `必须`、`应该` 需求至少被一个任务覆盖；
- 每个子 agent 至少有一个任务；
- 子 agent 之间的依赖（某任务依赖另一子 agent 的任务）无环。无环保证可分波次；出现环时拆分或重新分配任务。

### 编排派生

校验器从上述字段派生编排，计划里不重复写：

- **波次**：子 agent 的层级 = 其上游子 agent 层级的最大值加一（无上游为 0）；同层构成一个波次，波次内并行，波次间串行。
- **输出位置不重叠**：同一波次内任意两个子 agent 的输出位置，既不相等，也不互为路径前缀。并行写者只靠此约束隔离。
- **人工确认门**：含任何 `不可逆` 任务的子 agent 为受控 agent。编排在启动含受控 agent 的波次之前停止，返回 `awaiting-confirmation`；用户确认后，以已完成列表与确认列表续跑。
- **集成者**：「集成步骤」非空且不是 `无` 时，全部子 agent 完成后派遣一个集成者执行；检查未变输入的已有证据，只运行尚缺或因变更失效的检查。
- **独立验收员**：实现及必要集成后自动启动一次，不需要在任务/Agent 清单重复声明。

文档格式仍为 schema 1/2；既有冻结计划按其原任务与确认门接续，不自动压缩、重写或改变 owner。

## verification.md

独立验收员的输出：一个二级标题 `逐条验收`，其下仅一张表，列为 `编号 | 结论 | 证据`。每个需求恰好一行；`结论` 只能是 `通过`、`未通过`、`无法验证`；`证据` 写具体命令、路径与观察结果，非空。其他说明写在另一个二级标题下。

检查结果为 `{complete, status, failed, blocking, declared}`：`failed` 是结论不是 `通过` 的需求；`declared` 是优先级为 `必须` 或 `应该`、被 `unverifiable` 修订声明且结论为 `无法验证` 的需求；`blocking` 是 `failed` 中优先级为 `必须` 或 `应该`、且不在 `declared` 内的需求。`blocking` 非空时 `status` 为 `has-failures`；`blocking` 为空时，`declared` 为空则 `status` 为 `all-required-passed`，否则为 `required-passed-except-declared`。检查只证明报告完整，不证明业务目标已达成；`required-passed-except-declared` 时最终报告单列 `declared` 的需求，写明它们没有被验证。

## 状态与证据

分别报告，不得合并：

- `execution-returned`：原生 output/evidence 接口已返回；
- native checked evidence：必需的报告字段存在；
- `acceptance: passed|failed|blocked`：父会话对照需求清单与 `verification.md` 做出的决定；
- `verification_status: objective_verified|review_completed|live_observation_pending|blocked`：客观证明状态。

缺少 live/model/Web/reload 观察时保持 pending 或 blocked。计划正文不记录运行时证据；result、`verification.md` 与父会话最终报告承载实际证据。编排停在 `awaiting-confirmation` 不是失败，也不是完成。

## 适配器边界

两个入口使用相同的两份文档、准入规则、编排派生和状态词汇，各自保留运行时：Pi 由 `pi-plan-execute` 的 `check-plan.mjs` 校验并直接编排；ChatGPT 由 `handoff.py` 的 Python 校验器校验，Web 规划后用同一个原生 workflow 执行。两个校验器必须同时通过 `PLAN-CONTRACT.fixture.json` 并产生相同的编排结果。Pi 另有轻量通道（`launch.mjs execute --light`）：需求清单确认后不写 `PLAN.md`，一个实现者按需求清单执行，再经同一个独立验收；ChatGPT 入口的价值在 Web 规划手册这一轮，不提供该通道。哈希是漂移证据，不是锁、权限或语义证明。
