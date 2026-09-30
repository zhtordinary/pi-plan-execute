---
type: "pi-plan"
schema: 1
id: "event-driven-subagent-supervision-01a0b7c2"
revision: 1
status: "ready"
tier: "M"
project_root: "/Users/zibuyu/Sync/pi-state/agent/packages/pi-plan-execute"
investigation_host: "zibuyudeMac-mini.local"
execution_host: "zibuyudeMac-mini.local"
execution_strategy: "single-agent"
execution_driver: "workflow"
planned_child_count: 1
stage_count: 1
---

## Goal

改进 pi-plan-execute 长任务监督：保留原生全局长硬上限，通过原生 control 事件唤醒父 Agent，由父 Agent 判断进展并 steer、interrupt、resume。禁止 workflow 另设 30/60 分钟等短执行期限。保持串行 planner → executor、冻结计划和现有验收边界。

## Scope

仅允许修改当前项目的 `skills/plan-execute/workflow.js`、`skills/plan-execute/SKILL.md`、`README.md`、`test.mjs`、`CHANGELOG.md`；不需要的文件不改。结果与本次基线快照放本 PLAN 所在 taskDir。一个 executor 单写者完成实现、文档和测试，不新增监督子代理。

不改共享 contract/checker、全局 Agent/config、依赖、Reader、服务、共享脚本或生产状态；不新增 checkpoint、sleep/polling 监控、调度器、事件总线或自动恢复循环。不发布，不启动额外真实 Agent/浏览器检查。

## Decisions

- 最轻可用 M：同一 owner 三项依赖任务；不是持久多阶段工作流。复用现有原生 control，不重新实现检测器。
- 两个 `runs.run` child 明确启用 control，订阅 `active_long_running`、`needs_attention`，通知渠道为 `event`、`async`。不在包内复制全局数值阈值；缺省值由原生配置解析。两 child 加简短、阶段明确的 verb + behavior label，保留 machine key `planner`、`executor`。可用一个共享常量，禁止新增配置接口或标签生成服务。
- 顶层调用和 child 均不传 `timeoutMs`、`maxRuntimeMs`；不设置 0/Infinity，不复制 8h 值。Skill 明确顶层异步启动不附加短期限；原生全局硬上限继续控制 child。原生异步 composite 无默认父期限，不能声称整个两阶段总计严格 8h。
- 父 Agent 是监督决策者，不把 needs_attention 等同卡死或失败。事件到达后单次读取目标 run 状态/近期 transcript；有有效进展则继续并 yield；漂移先 steer 并核对 acknowledgment；确认需要接管才显式 interrupt，确认 paused 后按原生恢复协议 resume。stop 不可恢复，不能当作 interrupt。
- 已读依据：`skills/plan-execute/workflow.js` 的两个 child launch 目前均无 timeout、control、label；README/SKILL 未规定外层禁止短期限和事件处置。`test.mjs` 已用已安装 Skill loader、native script validator、output/acceptance 模块，含 planner/executor 模拟执行和 gate/hash 漂移检查；扩展此测试，不另建测试框架。
- 已安装 pi-subagents 0.68.0：canonical 安装路径通过 `realpath(~/.pi/agent/npm/node_modules/pi-subagents)` 获取。`skills/pi-subagents/SKILL.md` 要求 workflow child label 和异步事件唤醒；`references/execution-controls.md` 定义 status/steer/interrupt/resume。`src/runs/foreground/subagent-executor.ts` 的 `prepareWorkflowLaunchParams` 合并 child control，并保留 label；`src/runs/shared/subagent-control.ts` 的 `resolveControlConfig` 保留未覆盖全局阈值。`src/extension/schemas.ts` 将失败阈值定义为连续 mutating-tool failures，不是任意工具失败；文档必须准确说明此原生边界。
- 基线 `node test.mjs` 为 PASS，25 canonical fixture cases。当前项目不是 Git 仓库。裸 `node --check skills/plan-execute/workflow.js` 基线失败：`SyntaxError: await is only valid in async functions and the top level bodies of modules`；文件本来就是含顶层 await/return 的 AsyncFunction body。父会话已批准保持源码形状，以包装后 Node syntax check + native validator 作为等价门槛，裸命令如实记为基线失败，不改 package 类型。

## Constraints

- canonical project_root 为本次 cwd realpath；两个 host 使用本机 Node os.hostname()。读取共享根前已 realpath；共享 contract 为 `/Users/zibuyu/Sync/pi-state/agent/PLAN-CONTRACT.md`，SHA-256 `a1a55a90e8f8caaf86fcbd8b29585ccf728f1467b044f081713c5f446eb23286`；未发现对应 runtime contract 文件。
- runtime package alias 与 canonical package 已核对 samefile/inode；五个允许修改文件逐一 SHA-256 一致。不得从 alias 推导另一份源码/contract。执行前复核当前文件，记录任务目录外既有变更，禁止覆盖他人 WIP。
- 不改变 planner gate、executor hash 预检、output 路径、checked evidence、blocked 分支或 canonical 计划语义。执行员不得重写本 PLAN。
- 无需长时间等待测试；使用原生纯函数和确定时间输入覆盖 control 语义。原生依赖源码只读，不改其实现以让包测试通过。
- 真实通知投递、真实 steer/interrupt/resume 未经现场观察不能声明通过；本次测试证明包接线、原生解析与受支持行为，不把模拟检查冒充端到端长任务成功。

## Tasks

### Task T01 — 接入原生 child control 和显示标签
- id: T01
- title: 接入原生 child control 和显示标签
- owner: custom-executor
- responsibility: 只改 workflow child 启动参数，不接管原生生命周期或冻结计划 gate。
- depends_on: []
- actions: 在 taskDir 保存五个允许修改文件的原始字节/哈希作为差异与恢复基线；确认 source/alias 一致。读取现有两个 launch 和已安装 prepareWorkflowLaunchParams/resolveControlConfig 的完整相关分支。为 planner/executor 添加明确 control enabled、两类 notifyOn、event/async notifyChannels，以及短阶段 label。阈值继续继承全局；不新增 timeout/maxRuntime、轮询、checkpoint 或第三个 child。
- completion criterion: 两个 launch 均可被原生 API 解析；原有输出、gate、hash、blocked/checked 条件不变。
- acceptance: native validateWorkflowScript 接受；模拟调用获取两个非空不同 label 和预期 control；两 launch 均不存在 timeoutMs/maxRuntimeMs。
- expected evidence: taskDir 基线、workflow 前后差异、参数断言与原生解析输出。
- stop/escalation: source/alias 分歧、WIP 冲突、API 不支持 control 或需改全局/依赖时停止并联系父会话；不得自建监控替代。

### Task T02 — 固化父会话事件监督契约
- id: T02
- title: 固化父会话事件监督契约
- owner: custom-executor
- responsibility: 同步 SKILL、README、CHANGELOG，约束顶层启动与人工判断，不添加控制系统。
- depends_on: [T01]
- actions: Skill 规定一次原生异步顶层 workflow，不传 timeoutMs/maxRuntimeMs，启动后 yield 等原生通知，不做 sleep/status 循环、不加 monitor/checkpoint。写出以实际 event/run id 定位 child 的 status/transcript、steer、interrupt、resume 示例及适用状态；说明 active_long_running 通常继续，有效进展继续，无进展或连续 mutating-tool failures 要检查原因而非自动终止。强调恢复保留既有 output/gate/计划完整性和单写者，不能重跑整个 workflow 造成重复执行。README 简述机制、全局硬上限与阈值归属；CHANGELOG 记录边界和回归覆盖。
- completion criterion: 文档与实际两个 child 参数一致；父 Agent 可据文档完成事件驱动处置，不误用 stop 或修改全局配置。
- acceptance: 文档明确顶层和 child 均不覆盖执行期限；示例符合已安装 API；不承诺所有工具错误均触发提醒，不把 activity state 当 lifecycle status。
- expected evidence: 三份文档差异、原生 API 对照路径、事件处置规则测试结果。
- stop/escalation: 若恢复要求新授权、不同协议或并发写入，停止交父会话判断；不得自行自动重启或换执行方式。

### Task T03 — 回归与最小写集验收
- id: T03
- title: 回归与最小写集验收
- owner: custom-executor
- responsibility: 只扩展现有 test.mjs 并运行离线检查，输出真实通过项与限制。
- depends_on: [T01, T02]
- actions: 在现有 exercise 调用断言中验证两个 child label/control 以及 timeoutMs/maxRuntimeMs 缺席；经已安装 native prepareWorkflowLaunchParams 和 resolveControlConfig 验证 control/label 传递与阈值继承。使用合成全局配置，不依赖用户配置固定值；至少验证无活动触发 needs_attention、有效活动不触发、notifyOn/channels 生效，时间以参数注入而非真实等待。保留全套 canonical/gate/hash/output 回归。增加针对 Skill 顶层无期限及事件处置约束的窄断言。运行 Acceptance 命令并审查最小写集；结果交付 taskDir/result.md，不写 receipt。
- completion criterion: 包回归、等价 syntax gate、差异空白检查全部通过；仅五个允许文件中的必要文件变化，未新增依赖/配置。
- acceptance: Acceptance 列表满足；已知裸 syntax 基线失败与未做现场投递测试分开报告，不伪装为完成业务验证。
- expected evidence: result.md 中命令、退出码、测试摘要、改动文件列表、差异审查与残余风险；保留 native checked 所需 manual-notes、validation-output、residual-risks。
- stop/escalation: 新失败先定位本次改动；若属于预存诊断/环境问题记录一次即可，禁止无限诊断循环；超范围修复或原生行为与假设冲突时联系父会话。

## Acceptance

1. `node test.mjs` 退出 0；包含原有全部 canonical/loader/workflow/acceptance 案例和新增监督接线案例。原生参数准备和控制解析必须实际执行，不只 grep 源码。无需启动模型或真实 child。
2. `node --check skills/plan-execute/workflow.js` 执行并记录；预计仍为已知 AsyncFunction 脚本体基线失败，不计成功，不为消除此失败扩大改动。
3. 执行等价语法检查：`node -e 'const fs=require("node:fs"),cp=require("node:child_process"); const s=fs.readFileSync("skills/plan-execute/workflow.js","utf8"); const r=cp.spawnSync(process.execPath,["--check"],{input:"(async function(input,runs){\n"+s+"\n});\n",encoding:"utf8"}); process.stdout.write(r.stdout||"");process.stderr.write(r.stderr||"");process.exit(r.status??1);'`。预期退出 0；同时 test.mjs 中 native validateWorkflowScript 为 true。
4. 依照 taskDir 基线，对每个改动文件运行 `git diff --no-index --check <baseline-file> <current-file>`；要求无 whitespace error。另审阅完整 no-index diff（内容不同退出 1 是正常，不等于检查失败），确认无无关重写。无需 git init。
5. 包启动参数中不出现 timeoutMs/maxRuntimeMs 覆盖；两 child control 与 label 可经 native 准备/解析接线，数值阈值保持继承。顶层启动契约禁止自行设置短期限、busy wait、monitor、checkpoint。
6. 比对基线文件清单与受保护配置/manifest 哈希：无新依赖、无全局配置修改、无共享脚本修改；只允许指定五文件及本 taskDir 产物。result.md 区分 execution-returned、父验收和 verification_status；未观察的真实事件投递与恢复明确 pending，不据模拟断言已现场验证。

## Risks

- 原生提醒反映观测到的活动，不证明逻辑进展；频繁重复失败可能仍有活动。父 Agent 必须看 transcript/变更/工具结果，不以心跳直接宣告健康。
- 原生失败阈值限定 mutating tools；查询/诊断循环不保证按三次失败触发，仍可由持续运行通知引导父会话检查。本次不扩展检测器。
- 外层调用者仍可能强加短期限；包内 child 无法撤销父期限。修复依赖 Skill 被遵守，文档和回归必须覆盖此入口。
- steer acknowledgment 不代表指令已被遵从；interrupt/resume 可能产生新 run id。先确认状态和原生返回，避免重复 writer；gate retained resume 限制按原生契约处理，不把 gate 当新参数重传。
- 回退只恢复本次修改文件的基线字节；若已出现其他写入，先人工合并，不整目录覆盖。保留 PLAN 和结果，不清理生产/全局状态。

## Open Questions

None
