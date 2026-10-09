---
name: plan-execute
description: "显式启用的「需求清单 → 执行手册 → 编排执行 → 独立验收」流程：规划 Agent 先交需求清单并停下等用户确认，再写自包含的执行手册，按依赖图分波次编排子 agent，最后由未参与执行的 agent 逐条验收。用于 /skill:plan-execute 或用户明确要求先规划再执行。"
---

# 需求 → 手册 → 执行 → 验收

共享语义真源 `PLAN-CONTRACT.md`：设置 `PI_SYNC_ROOT` 时位于 `$PI_SYNC_ROOT/agent/`，否则位于 `~/Sync/pi-state/agent/`。读取前对选定的共享根目录执行 `realpath`，从 canonical source tree 解析文件和相对链接；`~/.pi/agent` 只是 runtime alias。source/runtime 两个视图都存在时，先核对 `samefile`/inode 和所读文件的 SHA-256，不一致就停止。`<skill-dir>` 指本文件 `realpath` 后所在目录。Pi 与 ChatGPT 两个入口使用同一份契约、准入规则、编排派生和状态词汇；Pi 保留自己的 native runtime。

## 选择通道

- **完整通道**（默认）：存在多个写入边界、不可逆操作或跨 agent 接口设计，或需要冻结的执行手册。
- **轻量通道**（`--light`）：单一写入边界、没有已知的不可逆操作、验收可在授权内取证。需求清单确认后跳过手册，一个实现者按需求清单执行，再由独立验收员逐条验收。
- **不用本流程**：几处改动、验收一目了然的小任务，直接使用 `custom-executor` 加 `custom-qa`。

## 轻量默认值

先读共享契约「轻量规划」。默认一个实现者完成来源/接口核对、实现、测试和文档；只按独立写入边界及实际并行收益或项目所有权要求增加作者。父会话负责准入与协调，已有结果保留并按输入身份复用证据。简报通过任务编号引用目标/验收；共同安全边界留在架构/风险节。

只有尚需跨作者合并/联合检查时才写「集成步骤」，否则写 `无`。独立验收由 workflow 自动启动一次，只在「验证」节给方法；任务/Agent 清单只列实现工作。冻结哈希、WIP 保全、不可逆确认与逐条验收保持完整；已有冻结任务按原计划接续。

## 预检

父会话确认项目、workflow workspace、规则、授权、成功标准、源码真源、基线和 WIP。读取当前 `pi-subagents` Skill，确认用户级 `custom-planner`、`custom-executor`、`custom-qa` 可执行；模型、thinking、fallback 和上下文按原生 Agent 配置解析，不写入计划。

在 workflow workspace 内独占创建 `.pi/task-plans-by-plan-execute/<时间>-<任务名>-<唯一后缀>/`，确认真实路径、空目录与 Node 可用，并写入父会话拥有的 `input.json`：`{"request": 用户原话与成功标准, "context": 规则/WIP/授权, "revision": 可选 {"previous": 上一任务目录, "feedback": 用户反馈}}`。以下所有命令都在 workflow workspace（项目根）运行，任务目录用绝对路径。

## 启动

每次启动：`node <skill-dir>/launch.mjs <phase> <task-dir>` 写出自包含的 `runner.<phase>.js` 并打印路径；父会话据此发起**一次**原生异步 `subagent({ workflow: "<runner 路径>", async: true })`。

1. **需求清单**（`requirements`）：Planner 只交付 `REQUIREMENTS.md` 并停下。返回后运行 `node <skill-dir>/check-plan.mjs requirements <task-dir>`，把需求清单、范围外、假设和待确认问题完整交给用户，**停下等待**。
   - 检查结果的 `unverifiable` 列出 Planner 在「假设」以「无法取证：R#」标出的需求（授权内取不到验收证据）：逐条向用户说明缺少什么，请用户选择授权、修改验收标准或声明无法验证。
   - 用户有修改或回答问题：新建任务目录（`revision` 记录上一目录与反馈），重做本步。
   - 状态为 `blocked` 的需求清单不能确认，必须先回答待确认问题。
   - 用户明确确认后：`node <skill-dir>/check-plan.mjs confirm <task-dir>` 写入 `requirements-confirmation.json`，需求清单自此冻结。用户决定声明无法验证的需求，紧接着按「需求修订」执行 `amend`。
2. **执行手册**（`plan`，仅完整通道）：Planner 在冻结的需求下交付 `PLAN.md`，planner gate 把统一检查结果写入 `plan-check.json`。blocked、损坏或漂移时不进入执行；blocked 的待决问题回到第一步修订需求。
3. **编排执行**（`execute`）：完整通道运行 `node <skill-dir>/launch.mjs execute <task-dir>`，先由 `check-plan.mjs orchestrate` 从冻结的手册派生波次与简报；轻量通道运行 `node <skill-dir>/launch.mjs execute <task-dir> --light`（续跑时同样带 `--light`），由 `check-plan.mjs light` 校验需求已确认且没有 `PLAN.md`，以单个实现者承接全部需求。波次内的子 agent 并行，波次间串行；全部完成后按需集成，再启动一次独立验收。集成者与验收员核对原始检查及输入身份，只补缺失、漂移或高风险检查。
   - 返回 `awaiting-confirmation`：列出 `confirm` 中的不可逆任务，向用户取得明确确认，然后 `node <skill-dir>/launch.mjs execute <task-dir> --completed <已完成列表> --confirmed <确认的子 agent>` 续跑。未获确认不启动该波次。
   - 返回 `blocked`：`failed`/`step` 指出失败位置，已完成的子 agent 保留；`cause` 给出类别：
     - `transient` 且 `retryable: true`：传输或上游中断，workflow 内的恢复已用尽。父会话核对工作树和 `result.<id>.md` 后，直接以 `--completed <summary.completed 逗号连接>` 再启动一次，无需询问用户；第二次仍 blocked 则报告用户。失败的 agent 含不可逆任务时 `retryable` 为 `false`：不可逆步骤可能已部分执行，先核对现状并向用户确认。
     - `runner-startup`：运行环境需要修复（如 pi-subagents 启动模块缺失）。向用户报告并走维护流程；修复前不重试。
     - `halted`：被停止、超时或预算耗尽。不重试，报告用户。
     - `task`：任务本身失败或门禁拒绝。关键方案或权限变化交回规划，不自行扩大范围。
   - workflow 进程自身中断而没有 summary 时，用 `subagent({ action: "status" })` 逐个核对 child，把已通过 checked 输出的 agent 列入 `--completed` 重新生成 runner。
   - 返回 `execution-returned`：运行/读取 `verification-check.json`，据逐条验收结果做父会话最终判定。

规划阶段（`requirements`、`plan`）返回 `blocked` 时按同一组 `cause` 处理；`transient` 且 `retryable: true` 时重新运行同一条 `launch.mjs <phase> <task-dir>` 一次（上次没有写出输出文件时可行）。

## 需求修订

范围、权限、架构或冻结输入变化，使用新任务目录与 `revision`。只涉及单条需求的验收降级或无法验证声明时，在原任务目录用户明确同意后执行：

```bash
node <skill-dir>/check-plan.mjs amend <task-dir> <R-id> unverifiable "<原因>"
node <skill-dir>/check-plan.mjs amend <task-dir> <R-id> acceptance "<新的验收标准>"
```

修订写入 `requirements-amendments.json`，绑定需求哈希；同一需求再次修订覆盖前一条。`launch.mjs` 把它内嵌进之后生成的 runner，规划、执行和验收按修订口径工作：`acceptance` 以新验收标准为准；`unverifiable` 的需求在验收表写「无法验证」，不计入阻断，`verification-check.json` 的 `declared` 列出这些需求，`status` 为 `required-passed-except-declared`。最终报告单列这些需求，并写明它们没有被验证。已启动的 runner 不读取新修订，修订后重新运行 `launch.mjs`。ChatGPT 入口的包用 `handoff.py amend` 写同一格式的文件。

## 工具与目标

`plan-execute` 只负责 planner → 冻结文档 → 编排执行 → 独立验收的角色分工、完整性和验收，不规定目标资源必须位于 Agent runtime 主机。Executor 可按任务授权和项目规则使用本地工具、SSH、MCP、浏览器或项目 adapter；远程目标、transport、写入边界和停止条件写入 PLAN.md 正文。

`project_root` 是 workflow workspace 的 realpath；`investigation_host` 和 `execution_host` 记录 planner/executor runtime host，用于防止计划被另一个 runtime 意外接续，不表示目标源码、服务或设备位置。`check-plan.mjs` 绑定 project_root 到 cwd realpath、两个 host 到 Agent runtime 的 Node os.hostname()；这些字段只验证计划交接上下文，不限制 PLAN.md 中声明的远程目标或 Executor 使用的受权 transport。是否允许远程操作、使用何种工具及如何建立受管 worktree，由目标项目规则决定；Skill 不要求特定远程调度产品，也不因目标位于其他设备而阻塞。

## 门禁与完整性

`check-plan.mjs` 的模式：`requirements`、`confirm`、`amend`、`plan`、`light`、`orchestrate`、`verify`，每个都返回 JSON 并以退出码表达准入。`plan` 要求需求清单已确认且未漂移、手册 `requirements_hash` 与之一致、每个必须/应该需求被任务覆盖、依赖无环、同一波次的输出位置不重叠；ready 才能进入执行。`light` 要求需求清单已确认且未漂移、没有 `PLAN.md`。planner 与 verifier 显式设置 `acceptance: false`，只保留单一 gate；gate 把检查结果落到任务目录（`requirements-check.json`、`plan-check.json`、`verification-check.json`），并在 gate 命令内断言 canonical 路径和 SHA-256，不依赖 native `verifyRuns` 中不会保留的 stdout。每个子 agent、集成者和验收员先用冻结哈希重跑 `plan`（轻量通道为 `light`）完整性检查；非零即停止，不改业务文件。

## 原生事件监督

每次启动只发起一次原生异步 workflow，不传 `timeoutMs` 或 `maxRuntimeMs`；继续使用原生全局长硬上限，不把 30/60 分钟等短期限写进 workflow。启动后让父会话由 `active_long_running` / `needs_attention` 原生通知唤醒；监督只依赖这些事件，不使用 `sleep`、status 轮询循环、monitor 子 Agent 或新增 checkpoint。所有 child 使用短阶段 label（`Draft requirements`、`Draft playbook`、`Execute A1`、`Integrate`、`Verify independently`），并显式传入同一组原生 control：

```js
control: {
  enabled: true,
  notifyOn: ["active_long_running", "needs_attention"],
  notifyChannels: ["event", "async"],
}
```

通知里的 `runId` 是定位依据，activity state 与 lifecycle status 是两回事。父会话先读取实际 child 状态和近期 transcript，再决定动作：

```js
subagent({ action: "status", id: event.runId })
subagent({ action: "status", id: event.runId, view: "transcript", index: event.index })
subagent({ action: "steer", id: event.runId, message: "继续当前最小步骤，并报告下一项证据。" })
subagent({ action: "interrupt", id: event.runId })
subagent({ action: "resume", id: event.runId, message: "已确认暂停；从保留的 output/gate/计划完整性继续。" })
```

`active_long_running` 通常表示仍在运行；看到有效工具结果、文件变更或 acknowledgement 就继续并 yield。`needs_attention` 是检查信号：无进展或连续 mutating-tool failures 时检查 transcript、错误和 writer 状态，先 steer；只有确认需要接管才 interrupt，确认变为 `paused` 后按原生协议 resume。子 agent 通过原生 supervisor 通道提出的决定（含手册外的不可逆操作）由父会话向用户确认后答复。原生失败阈值只统计连续 mutating-tool failures，任意查询工具的错误不等于失败。`steer` acknowledgement 只证明输入已接收，child 是否遵从以后续 transcript 为准。需要暂停时用 interrupt，因为 `stop` 不可恢复。

恢复只针对实际 run，不重跑整个 workflow，避免重复写入和破坏冻结哈希；一个波次内输出位置须不重叠；受管 worktree/单写者等额外隔离遵循目标项目规则。原生配置解析 `needsAttentionAfterMs`、`activeNoticeAfterMs` 和 `failedToolAttemptsBeforeAttention` 等全局阈值，包内不复制或覆盖这些数值。原生异步 composite 没有默认父期限，因此不能声称总时长严格等于某个小时数。

## 失败与恢复

每个 workflow child 以 collected result 进入恢复判定，失败分四类：`transient`（流中断、上游 502/503/504、连接重置）、`runner-startup`（runner 启动失败、模块缺失，需要修复环境）、`halted`（被停止、超时或预算耗尽）、`task`（其余）。只有 `transient` 会被重试。

- 保留会话仍可用、transcript 有有效进展且没有未完成 tool call 时，沿同一 retained session 继续；每个 child 最多恢复 3 次，保留原 Agent、模型、工具 contract、cwd 与 output contract，不选择 fallback model。
- 只读角色（Planner 与验收员）的保留会话无法继续时（未完成 tool call、没有进展、原生标记 not-resumable），workflow 再启动一次同角色新运行：中断前最长的一段产出作为只读线索带入，仍走同一 gate。写入角色（实现者、集成者）由父会话在核对工作树后按 `retryable` 规则重启，避免重复写入。
- 显式 stop/interrupt/detach、timeout、tool/usage budget、process signal，以及 gate/acceptance 本身的非传输失败，直接 blocked。
- Planner 与验收员的 retained resume 不重复提交 native gate，但会再次运行同一 canonical gate 命令写入检查证据；子 agent 与集成者的同哈希计划预检仍是继续实施前的完整性边界。恢复尝试、`fresh` 重启次数和最新 run id 随 workflow 结果返回。

## 产物与验收

REQUIREMENTS.md、requirements-confirmation.json 和 PLAN.md 是冻结文档；`requirements-amendments.json` 是用户确认的需求修订；`input.json`、runner、`result.<子 agent>.md`、`verification.md` 和各 `*-check.json` 是适配器/执行证据，不是计划。结果分别报告 `execution-returned`、`acceptance: passed|failed|blocked`、`verification_status: objective_verified|review_completed|live_observation_pending|blocked`；native checked evidence 与 `verification-check.json` 只证明报告完整，不等于父验收或 objective verification。缺少 live/model/Web/reload 观察时保持 pending/blocked。

每个子 agent 与集成者以原生 acceptance-report 收尾，骨架在 workflow 提示词里：`criteriaSatisfied` 无父 criteria 时为 `[]`，`manualNotes`、`validationOutput`、`residualRisks` 非空，命令与退出码写在 `result.<id>.md` 的检查表。证据分级属于 `custom-executor` 的角色方法：不可逆或远程写入、失败或受阻、耗时较长的完整测试或构建、所有权/身份类高风险检查保存机器回执；其余检查在检查表占一行（命令、退出码、一句话结论）。

范围、权限、架构或冻结输入变化使用新任务目录与 revision；冻结文档只读，任务目录内的变化限于执行证据和 `requirements-amendments.json`。工作流不改全局 Agent/config、依赖、Reader、服务或共享脚本。
