---
type: "pi-plan"
schema: 1
id: "acceptance-report-schema-01a0b7c2"
revision: 2
status: "ready"
tier: "S"
project_root: "/Users/zibuyu/Sync/pi-state/agent/packages/pi-plan-execute"
investigation_host: "zibuyudeMac-mini.local"
execution_host: "zibuyudeMac-mini.local"
execution_strategy: "single-agent"
execution_driver: "workflow"
planned_child_count: 1
stage_count: 1
---

## Goal

Revision 2：修复 executor 生成非原生 acceptance-report 字段导致 native acceptance rejected、工作流 blocked 的问题。明确条目使用 `id`、`status`、`evidence`，禁止生成 `criterion`；以已安装原生 parser/evaluator 的离线回归证明合法报告通过、旧形状被拒绝。保留上一轮正确完成的监督接线，不重复实现。

## Scope

唯一业务写集：`skills/plan-execute/workflow.js`、`skills/plan-execute/SKILL.md`、`README.md`、`test.mjs`、`CHANGELOG.md`。只改本次 schema 提示、对应最小回归与文档。一个 executor 单写者，不新增子代理。

历史目录 `/Users/zibuyu/Sync/pi-state/agent/packages/pi-plan-execute/.pi/task-plans-by-plan-execute/20260920T011521-event-driven-subagent-supervision-01a0b7c2` 全部只读，包括 PLAN.md、result.md、baseline。当前 PLAN 冻结，executor 不改写；交付结果使用本次原生 output，不生成 receipt。非目标：修改原生包、checker、共享 contract、全局 Agent/config、依赖、Reader、服务、生产状态；真实 dispatch、浏览器检查、发布及 live smoke 均不授权。

## Decisions

- 选 S：一个有界责任，schema 接线、回归和说明由同一 owner 完成；沿用现有 workflow 驱动，不增加阶段或框架。
- 已读历史 PLAN/result 与当前五个允许文件。历史 result 的结构化报告使用 `criteriaSatisfied[].criterion`，其自写宽松校验仅证明 JSON/枚举合法，不能代表原生验收。用户提供的 native status 错误指出该字段 unsupported，伴随所需材料缺失；历史 result 的自报 passed 不覆盖 native rejection。
- 当前 `skills/plan-execute/workflow.js` executor task 只要求原生验收材料，未明确条目字段；其 `acceptance` 已要求 checked 及 manual-notes、validation-output、residual-risks。补明确报告契约，不降低等级、不绕过 checked、不修改最终 blocked 判断。
- 当前 `test.mjs:140–150` 已经通过已安装 jiti 加载原生 `src/runs/shared/acceptance.ts`；`test.mjs:601–629` 的模拟报告仅含 manualNotes、validationOutput、residualRisks，未覆盖 criteriaSatisfied，故漏检旧形状。复用此加载器和模拟流程，禁止另写宽松 parser。
- 已安装 pi-subagents 0.68.0 的 `src/runs/shared/acceptance.ts`：`formatAcceptancePrompt` 给出原生形状；`normalizeCriterionReport` 拒绝未知字段；`parseAcceptanceReport` 返回 malformed/error；`validateAcceptanceReport` 要求非空条目证明文本；`evaluateAcceptance` 将非法报告记为 rejected。以这些真实接口为测试真源，不复制实现。安装路径从 `realpath(~/.pi/agent/npm/node_modules/pi-subagents)` 解析，只读使用。
- executor 明确以单个 fenced `acceptance-report` JSON 收尾。非空条目规范为 `{ "id": "T01", "status": "satisfied", "evidence": "具体检查及结果" }`，id 对应所报告 Task/验收项；若 native 明确声明 criterion id，遵循其 id。无适用条目用 `[]`，不杜撰结果。status 仅使用 satisfied、not-satisfied、not-applicable；commandsRun 条目使用 command/result/summary，result 仅 passed、failed、not-run。所需 manualNotes 非空字符串、validationOutput/residualRisks 非空字符串数组。不得用 `criterion` 代替或补充 id。
- 保留两 child 原生 control、阶段 label、全局长硬上限与阈值继承、单写者、planner gate、executor 同 hash 预检及 output 边界。未做真实事件投递/恢复观察，结果仍可为 live_observation_pending；不把该非目标伪装成本次必达条件，也不宣称现场验证。

## Constraints

- 共享根已先 realpath 为 `/Users/zibuyu/Sync/pi-state`，再读取 canonical `agent/PLAN-CONTRACT.md`；对应 `~/.pi/agent/PLAN-CONTRACT.md` 不存在。共享 contract SHA-256 为 `a1a55a90e8f8caaf86fcbd8b29585ccf728f1467b044f081713c5f446eb23286`。五个允许文件在 source/package alias 视图逐一 samefile/inode 与 SHA-256 一致；执行前复核，分歧立即停止。
- project_root 使用 cwd realpath，两个 host 均使用本机 Node os.hostname()。项目无 Git 仓库，不要求 git init；执行前保留当前文件字节/哈希作为本次恢复基线，不使用 revision 1 基线回退已完成改动。
- 不新增期限、轮询、monitor、checkpoint 或第三个 child；不重跑历史 workflow。不通过删除报告、删验收材料要求、关闭验证或把 criterion 兼容转换成 id 掩盖故障。
- 测试仅使用本机纯函数、现有模拟器和临时目录；不启动真实 child。原生源码只读。具体测试变量名、样例文本和断言分组由 executor 决定；原生 API 不可用、授权范围变化或需放宽 schema 则必须停止交父会话决策。

## Tasks

### Task T01 — 修正原生报告契约并补最小回归

- id: T01
- title: 修正原生报告契约并补最小回归
- owner: custom-executor
- responsibility: 仅在五文件写集修复 executor schema 提示、真实原生回归及文档；保留既有监督实现与所有冻结边界。
- depends_on: []
- actions: 按顺序完成：①执行同 hash 计划预检，复核 source/alias、当前写集与历史目录只读约束，保留本次允许文件基线；②在 workflow executor task 明确 Decisions 中 fenced JSON、字段与枚举约束、必需材料及禁止 criterion，保持 launch/control/gate/acceptance 配置与最终返回逻辑不变；③扩展现有 test.mjs 模拟 executor 报告，加入非空合法 criteriaSatisfied，实际调用原生 parseAcceptanceReport 和 evaluateAcceptance，复用 args.acceptance 解析后的 checked policy；加入仅将 id 换成 criterion 的旧形状负例，并保持其余材料齐全以隔离根因；另加删除条目 evidence 的最小负例；验证最终工作流在 native rejected 时仍 blocked；④SKILL 说明报告契约和禁止宽松自验，README 简述原生 schema/离线覆盖，CHANGELOG 记录 revision 2 修复且保留上一轮记录；⑤运行 Acceptance 检查，审查最小差异，交付真实结果与符合该 schema 的报告。
- completion criterion: executor 提示明确生成合法原生条目；合法报告 parser 成功且 evaluator checked，旧 criterion 与缺少条目证明的报告被原生拒绝；既有监督和计划回归保持通过，五文件外无业务变更。
- acceptance: 本文 A1–A5 全部满足；测试直接执行已安装原生函数，不能仅 JSON.parse、正则或手写校验；结果内保持 native checked、父验收和现场观察状态分离。
- expected evidence: 原生 parser/evaluator 断言、完整测试退出码、包装语法检查、五文件差异及保护边界复核；本次原生 output 的结果报告包含 manualNotes、validationOutput、residualRisks 和合法 criteriaSatisfied。
- stop/escalation: 同 hash 预检失败、source/alias 不一致、并发 WIP、原生接口行为不符、测试需真实 dispatch 或需修改范围外文件时停止并联系父会话；不得修改历史结果或降低原生验收要求。

## Acceptance

- A1：在 project_root 运行 `node test.mjs`，退出 0，原有 25 canonical fixture cases 及 child control/labels、全局阈值继承、无期限、gate/hash/output 检查全部保留。新增真实 parser/evaluator 正负例：合法非空 criteriaSatisfied 无解析错误且 ledger.status 为 checked；其余字段相同、仅 id 改为 criterion 时 parser.malformed 为 true，错误定位 criterion unsupported，ledger.status 为 rejected；删除条目 evidence 时也被拒绝。验证 rejected 不可能返回 execution-returned。负例放测试 fixture，不进入正常生成报告。
- A2：测试获取实际 executor task 字符串，断言明确要求 acceptance-report、id/status/evidence、禁止 criterion，以及必需材料和枚举；正常模拟报告字段与提示保持一致。不得仅增加测试样例而漏改 executor 接线。
- A3：`node --check test.mjs` 退出 0；workflow 使用既有 AsyncFunction 形状，执行 `node -e 'const fs=require("node:fs"),cp=require("node:child_process");const s=fs.readFileSync("skills/plan-execute/workflow.js","utf8");const r=cp.spawnSync(process.execPath,["--check"],{input:"(async function(input,runs){\n"+s+"\n});\n",encoding:"utf8"});process.stdout.write(r.stdout||"");process.stderr.write(r.stderr||"");process.exit(r.status??1);'`，退出 0；现有原生 validateWorkflowScript 断言继续通过。不改变模块类型去消除裸 node --check 已知不适用问题。
- A4：对本次基线与当前五文件审阅完整差异，并运行 `git diff --no-index --check <baseline-file> <current-file>`，要求无 whitespace error；区别内容差异退出码与错误。历史目录、本 PLAN、package.json、全局配置和原生安装源码不变；README/SKILL/CHANGELOG 与代码契约一致，无重写上一轮成果。
- A5：本次结果中的完整 fenced 报告须实际交给同一原生 parseAcceptanceReport/evaluateAcceptance 检查，不以宽松自写 parser 代替；checked 材料完整，未执行的现场检查如实注明，不编造 passed。离线通过足以验收本次 schema 修复；真实通知投递、steer/interrupt/resume 的现场观察仍单独 pending。

## Risks

- 原生内部模块路径随版本变化；只读使用当前已安装版本，缺失即停止，不加依赖、不复制 parser。
- malformed 报告会使其余合法材料无法被原生读取；因此不能只检查必需字段存在，必须测试整个 fenced 报告和 evaluator 的 rejected 分支。
- 提示和模拟测试不能保证未来每次生成都遵从 schema；继续依赖原生严格拒绝作为安全边界，不添加自动修补或弱化 acceptance。
- 无 Git 仓库；恢复仅撤销本次五文件差异，基于 revision 2 开始时字节，保留上一轮 control/labels/no-timeout 成果。发现他人新写入时先人工合并，不覆盖目录、不回滚历史任务。

## Open Questions

None
