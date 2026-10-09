// Prefix with: const input = <JSON from launch.mjs>;
const dir = input.taskDir;
const requirementsPath = dir + "/REQUIREMENTS.md";
const planPath = dir + "/PLAN.md";
const verificationPath = dir + "/verification.md";
const taskContext = JSON.stringify({ request: input.request, cwd: input.cwd, context: input.context, revision: input.revision });
const MAX_PROVIDER_ABORT_RETRIES = 3;
const CONTROL = {
  enabled: true,
  notifyOn: ["active_long_running", "needs_attention"],
  notifyChannels: ["event", "async"],
};
const PROVIDER_ABORT_PATTERNS = [
  /OpenAI Responses stream ended before a terminal response event/i,
  /stream ended before (?:message_stop|response\.completed|completion)/i,
  /stream disconnected before completion/i,
  /(?:connection|transport|socket|request) (?:closed|reset|terminated|aborted|ended) (?:before|without|unexpectedly)/i,
  /(?:ECONNRESET|ECONNABORTED|ETIMEDOUT|socket hang up)/i,
];
function quote(value) { return "'" + value.replace(/'/g, "'\"'\"'") + "'"; }
function childResult(result) {
  return Array.isArray(result?.results) && result.results.length === 1
    && result.results[0] && typeof result.results[0] === "object"
    ? result.results[0]
    : result;
}
function providerAbortText(result) {
  const child = childResult(result);
  return [
    result?.error,
    result?.output,
    child?.error,
    child?.output,
    child?.execution?.error,
  ].filter((value) => typeof value === "string").join("\n");
}
function hasProviderAbortError(result) {
  const text = providerAbortText(result);
  return PROVIDER_ABORT_PATTERNS.some((pattern) => pattern.test(text));
}
function hasUnresolvedToolCall(messages) {
  const pending = new Set();
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    if (message.role === "assistant" && Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part?.type === "toolCall" && typeof part.id === "string" && part.id)
          pending.add(part.id);
      }
    } else if (message.role === "toolResult" && typeof message.toolCallId === "string") {
      pending.delete(message.toolCallId);
    }
  }
  return pending.size > 0;
}
function hasUsefulProgress(messages) {
  let terminalIndex = messages.length;
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index]?.role === "assistant") {
      terminalIndex = index;
      break;
    }
  }
  for (let index = 0; index < terminalIndex; index++) {
    const message = messages[index];
    if (!message || typeof message !== "object") continue;
    if (message.role === "assistant" && Array.isArray(message.content) && message.content.length > 0)
      return true;
    if (message.role === "toolResult" && message.isError !== true)
      return true;
  }
  return false;
}
function canResumeProviderAbort(result) {
  if (!result || result.ok === true || result.state === "running" || typeof result.runId !== "string" || !result.runId.trim())
    return false;
  const child = childResult(result);
  if (!child || result.stopped || result.interrupted || result.detached || result.timedOut || result.processSignal
      || child.stopped || child.interrupted || child.detached || child.timedOut || child.processSignal
      || child.toolBudgetBlocked || child.turnBudgetExceeded || child.usageBudgetExceeded)
    return false;
  const terminalReason = result.terminalOutcome?.reason ?? child.terminalOutcome?.reason;
  if (terminalReason === "timeout" || terminalReason === "budget_exhausted") return false;
  if (!hasProviderAbortError(result)) return false;
  const messages = child.messages;
  return Array.isArray(messages) && messages.length > 0
    && !hasUnresolvedToolCall(messages)
    && hasUsefulProgress(messages);
}
function providerAbortRecoveryTask(phase, attempt, postcondition) {
  const check = postcondition
    ? ` After writing the output, run this exact local integrity command and leave its evidence in place: ${postcondition}`
    : "";
  return `The ${phase} child ended with a transient provider/transport stream abort after useful progress. Continue this retained session; do not restart, switch models, or repeat completed tool work. Finish the original task and its required output.${check} This is bounded recovery pass ${attempt}/${MAX_PROVIDER_ABORT_RETRIES}.`;
}
// Resume a retained child after a transient provider abort, at most MAX_PROVIDER_ABORT_RETRIES times.
// The workflow sandbox forbids nested async functions, so helpers are plain functions returning promises.
function settle(key, phase, first, postcondition, attempt = 1, recovery = { attempts: 0, runIds: first?.runId ? [first.runId] : [] }) {
  if (attempt > MAX_PROVIDER_ABORT_RETRIES || !canResumeProviderAbort(first))
    return Promise.resolve({ result: first, recovery });
  return runs.all([{
    key: `${key}-retry-${attempt}`,
    resume: first.runId,
    phase: "provider-abort-retry",
    label: `Recover ${phase} after provider abort`,
    task: providerAbortRecoveryTask(phase, attempt, postcondition),
  }]).then((resumed) => {
    recovery.attempts = attempt;
    if (resumed[0]?.runId) recovery.runIds.push(resumed[0].runId);
    return settle(key, phase, resumed[0], postcondition, attempt + 1, recovery);
  });
}
function gateCommand(mode, evidencePath, expectedPath, pathField, assertion) {
  const script = "const fs=require('node:fs');const e=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));if(!(" + assertion + ")||e." + pathField + "!==process.argv[2]||!/^[a-f0-9]{64}$/.test(e.hash||''))throw new Error('" + mode + " gate did not produce canonical evidence');";
  return "cd " + quote(input.cwd) + " && node " + quote(input.checkPlanPath) + " " + mode + " " + quote(dir) + " > " + quote(evidencePath)
    + " && node -e " + quote(script) + " " + quote(evidencePath) + " " + quote(expectedPath);
}
const requirementsGate = gateCommand("requirements", dir + "/requirements-check.json", requirementsPath, "requirementsPath", "['ready','blocked'].includes(e.status)");
const planGate = gateCommand("plan", dir + "/plan-check.json", planPath, "planPath", "e.ready===true&&e.status==='ready'");
const verificationGate = gateCommand("verify", dir + "/verification-check.json", verificationPath, "verificationPath", "e.complete===true");

const CONTRACT_READING = "先读取共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`；读取前对选定的共享根目录执行 `realpath`，从 canonical source tree 解析相对链接；若 source/runtime 两个视图都存在，核对 `samefile`/inode 和所读文件的 SHA-256，不一致就停止，不要把 `~/.pi/agent` 当作独立源码树或 contract 的推导起点。";
const BINDING = "project_root 必须为当前 cwd 的 realpath；两个 host 均使用本机 Node os.hostname()，只表示 planner/executor runtime，不限制任务目标位置。远程目标、transport、项目写入边界和停止条件必须按任务输入写入正文；Executor 可使用任务已授权且符合项目规则的本地工具、SSH、MCP、浏览器或项目 adapter。";
const ROLE = "# 你的角色\n你是方案设计者，不负责执行。你的产出会交给另一个 AI 作为执行手册。执行者看不到本次对话，手册必须自包含。\n";
const STANDARD = "# 标准\n执行者无需规划对话即可开工；用能执行的最短计划，范围与安全条件只在所属位置写一次，规则和历史用精确路径引用。计划不写 model/provider/thinking/fallback/runtime evidence；这些属于 adapter。\n";
const REPORT_CONTRACT = "最终必须以单个 fenced JSON block `acceptance-report` 收尾；`criteriaSatisfied` 条目必须使用且仅使用 `id`、`status`、`evidence`，status 仅为 satisfied、not-satisfied、not-applicable；无父 criteria 时使用 `[]`，禁止使用 `criterion` 字段（不得替代或补充 `id`）。`commandsRun` 条目只能使用 `command`、`result`、`summary`，result 仅为 passed、failed、not-run；`manualNotes` 必须为非空字符串，`validationOutput` 和 `residualRisks` 必须为非空字符串数组，其他无适用项使用空数组。报告必须通过原生 acceptance parser/evaluator，不得依赖宽松自写 parser。native checked 不等于 parent acceptance 或 objective verification。";
const CHECKED = { level: "checked", evidence: ["manual-notes", "validation-output", "residual-risks"], review: { required: false } };

function requirementsTask() {
  return ROLE
    + "本次只做第一步：需求清单。写完即停，等待用户确认；不得撰写执行手册，不得修改业务文件。\n"
    + "为本次任务交付唯一 REQUIREMENTS.md（不是执行手册、receipt 或 runtime 状态），并通过原生 output 保存到指定路径。" + CONTRACT_READING + BINDING + "\n"
    + "frontmatter 为固定 JSON-literal 键序：type、schema、id、revision、status、project_root（type=\"pi-requirements\"，schema=1）。正文固定四个二级标题，依次为：需求清单、范围外、假设、待确认问题。\n"
    + "需求清单是一张表，列固定为：编号 | 需求描述 | 优先级 | 验收标准。编号 R1、R2…；优先级只能是 必须/应该/可选；验收标准必须可客观检验。单元格内不得出现竖线。\n"
    + "范围外：明确不做的事。假设：你做出的推断。待确认问题：信息不足、会影响方案的地方，不要自行猜测。待确认问题非空时 status 必须为 \"blocked\"，为空时写 无 且 status 为 \"ready\"。\n"
    + "收到 revision 时先读取其中记录的上一份 REQUIREMENTS.md 与用户反馈，只修订受影响的条目，revision 加一。\n"
    + STANDARD + "任务输入：" + taskContext;
}
function planTask() {
  return ROLE
    + "需求清单已由用户确认并冻结：" + requirementsPath + "。先完整读取它，不得改写其中任何需求；手册中的每个需求编号必须来自该清单。\n"
    + "本次做第二步：交付唯一 PLAN.md（执行手册，不是 receipt、HANDOFF 或 runtime 状态），并通过原生 output 保存到指定路径。" + CONTRACT_READING + BINDING + "\n"
    + "采用共享契约「轻量规划」：默认一个实现者，来源/接口核对、实现、测试与文档在同一作者任务内连续完成；额外作者必须有真实独立写入边界和并行收益或项目要求的所有权隔离。父会话负责准入与协调。独立验收由 workflow 自动启动一次，只在验证节写方法。\n"
    + "frontmatter 为固定 JSON-literal 键序：type、schema、id、revision、status、requirements_hash、project_root、investigation_host、execution_host（type=\"pi-plan\"，schema=2，requirements_hash 为 REQUIREMENTS.md 的 SHA-256）。正文固定六个二级标题，依次为：总体架构与关键决策、任务分解、子 agent 编排、集成步骤、验证、风险与回退。\n"
    + "1. 总体架构与关键决策：用列表行 - 架构:、- 决策:、- 理由:、- 放弃的方案: 书写，每个标签至少一条；放弃的方案仅写实际考虑的取舍，没有则写 无。\n"
    + "2. 任务分解：每个任务写成 ### T1 — 标题，标签行为 需求、依赖、执行者、动作、完成条件、检查、不可逆。依赖写任务编号列表，无依赖写 无——依赖关系就是依赖图，决定哪些可并行、哪些必须串行。执行者写子 agent 编号（如 A1）。不可逆写 否，或 是：说明；不可逆操作必须标出。\n"
    + "3. 子 agent 编排：每个实现者写成 ### A1 — 名称，标签行为 拆分理由、目标、输入、输出格式、输出位置、接口约定、验收标准、禁止事项、需求。目标/验收标准引用本人的任务编号，其他标签只补边界信息；无额外内容写 无。输出位置写路径列表（只读写 无）；同一并行波次内不得相互包含；需求必须等于其任务需求的并集。\n"
    + "4. 集成步骤：只写需要额外集成者执行的合并/联合检查；已在作者任务完成或没有此类工作写 无。5. 验证：按需求集中列检查/预期结果、已有证据与受阻项；自动独立验收员核查每项，只针对缺证据、输入漂移或高风险项复跑。6. 风险与回退：失败处理；不可逆操作暂停等待人工确认。\n"
    + "每个 必须/应该 需求必须被至少一个任务覆盖。若缺少关键事实、授权或存在核心选择，把 status 写为 \"blocked\" 并在手册中说明最小待决问题；不要自行猜测。\n"
    + "收到 revision 时读取上一份计划、执行结果和失败证据，保留已完成工作，只刷新漂移输入和受影响步骤/检查；已有证据用路径索引引用。\n"
    + STANDARD + "任务输入：" + taskContext;
}

function planningPhase(phase, label, task, output, gate, evidenceName, readyStatus) {
  return runs.all([{
    key: "planner",
    label,
    agent: "custom-planner",
    agentScope: "user",
    control: CONTROL,
    cwd: input.cwd,
    task,
    output,
    agentContract: { version: 1 },
    acceptance: false,
    gate,
  }]).then((batch) => settle("planner", "planner", batch[0], gate)).then(({ result, recovery }) => {
    const verified = result?.results?.[0]?.acceptance?.verifyRuns?.find((run) => run.id === "gate");
    const ready = result?.ok === true && result.outputReference === output
      && (recovery.attempts > 0 ? true : verified?.status === "passed" && result?.results?.[0]?.acceptance?.status === "verified");
    return {
      status: ready ? readyStatus : "blocked",
      phase,
      reference: result?.outputReference ?? null,
      checkReference: dir + "/" + evidenceName,
      recovery,
      result,
    };
  });
}

function checkedOutput(result, path) {
  const child = result?.results?.[0];
  const saved = child?.outputReference?.path ?? child?.savedOutputPath;
  return result?.ok === true && result.outputReference === path && saved === path && child?.acceptance?.status === "checked";
}
function runSummary(result, path) {
  return { ok: checkedOutput(result, path), runId: result?.runId ?? null, outputReference: result?.outputReference ?? null, error: result?.error ?? null };
}

if (input.phase === "requirements")
  return await planningPhase("requirements", "Draft requirements", requirementsTask(), requirementsPath, requirementsGate, "requirements-check.json", "requirements-drafted");
if (input.phase === "plan")
  return await planningPhase("plan", "Draft playbook", planTask(), planPath, planGate, "plan-check.json", "plan-ready");
if (input.phase !== "execute")
  return { status: "blocked", phase: String(input.phase), error: "input.phase must be requirements, plan or execute" };

const o = input.orchestration;
const integrity = input.integrityCommand
  ?? ("cd " + quote(input.cwd) + " && node " + quote(input.checkPlanPath) + " plan " + quote(dir) + " " + quote(o.planHash));
const done = new Set(input.completed ?? []);
const confirmed = new Set(input.confirmed ?? []);
const recovery = {};
const runRefs = {};
const resultPath = (id) => dir + "/result." + id + ".md";
const preflight = "先运行计划完整性检查（非零时停止，不改任何文件）：" + integrity + "\n";
const summary = (extra) => ({ phase: "execute", completed: [...done], waves: o.waves, verificationReference: verificationPath, checkReference: dir + "/verification-check.json", recovery, runs: runRefs, ...extra });

function agentSpec(id) {
  const agent = o.agents[id];
  const upstream = agent.upstream.map((from) => resultPath(from));
  const irreversible = agent.tasks.filter((task) => task.irreversible).map((task) => task.id);
  return {
    key: id,
    label: "Execute " + id,
    agent: "custom-executor",
    agentScope: "user",
    control: CONTROL,
    cwd: input.cwd,
    task: "你是子 agent " + id + "（" + agent.title + "）。按下面的简报与任务执行；先从 " + planPath + " 读取共同「总体架构与关键决策」「风险与回退」，保持其他作者任务只读。\n" + preflight
      + "## 简报\n" + agent.brief + "\n## 你负责的任务（按依赖顺序执行）\n" + agent.tasks.map((task) => task.block).join("\n\n")
      + "\n## 上游产出（只读输入）\n" + (upstream.length ? upstream.join("\n") : "无")
      + "\n## 规则\n只写入简报「输出位置」之内的路径，不触碰「禁止事项」。缺少关键事实、需要越界或遇到未在手册中的决定时，使用原生 supervisor 通道提问，不要猜测。"
      + (irreversible.length
        ? "任务 " + irreversible.join("、") + " 含不可逆操作，父会话已在启动前取得人工确认；只执行手册写明的那一步。"
        : "手册中没有不可逆操作；遇到删除、覆盖不可恢复数据、发布、远程写入或服务变更，立即暂停并通过原生 supervisor 通道请求人工确认，等待答复后再继续。")
      + "\n已有上游或保留结果的检查证据：先核对命令、输入身份与结果；输入未变时引用原始证据，只补缺失或因本次变更失效的检查。来源、owner、WIP和冻结哈希仍须在写入前核对。\n交付：completed、partial 或 blocked、改动文件、每个任务「检查」的真实结果、残余风险。" + REPORT_CONTRACT + "\n任务输入：" + taskContext,
    output: resultPath(id),
    agentContract: { version: 1 },
    acceptance: CHECKED,
  };
}
// Runs one wave in parallel and returns the ids that did not finish with checked output.
function runAgents(ids) {
  return runs.all(ids.map((id) => agentSpec(id)))
    .then((batch) => Promise.all(batch.map((result, index) => settle(ids[index], "agent " + ids[index], result))))
    .then((settled) => {
      const failed = [];
      settled.forEach(({ result, recovery: attempts }, index) => {
        const id = ids[index];
        recovery[id] = attempts;
        runRefs[id] = runSummary(result, resultPath(id));
        if (runRefs[id].ok) done.add(id); else failed.push(id);
      });
      return failed;
    });
}
function integrationSpec() {
  return {
    key: "integration",
    label: "Integrate",
    agent: "custom-executor",
    agentScope: "user",
    control: CONTROL,
    cwd: input.cwd,
    task: "你是集成者。" + preflight
      + "各子 agent 已完成，报告路径：\n" + Object.keys(o.agents).map((id) => id + "（" + o.agents[id].title + "）：" + resultPath(id)).join("\n")
      + "\n## 集成步骤（来自执行手册，逐步执行）\n" + o.integration.text
      + "\n## 验证要求\n" + o.verification
      + "\n先核对报告引用的原始检查、命令与输入身份；复用输入未变的有效结果，只补尚未完成的联合检查或因变更失效的检查。修复交回原作者，不能接管作者树。"
      + "\n冲突按集成步骤的约定处理；无法按约定解决时使用原生 supervisor 通道交回，不要自行取舍。不可逆操作在未获人工确认前不得执行。\n交付：completed、partial 或 blocked、改动文件、各检查的真实结果、残余风险。" + REPORT_CONTRACT + "\n任务输入：" + taskContext,
    output: resultPath("integration"),
    agentContract: { version: 1 },
    acceptance: CHECKED,
  };
}
function verificationSpec() {
  return {
    key: "verification",
    label: "Verify independently",
    agent: "custom-qa",
    agentScope: "user",
    control: CONTROL,
    cwd: input.cwd,
    task: "你是独立验收员，没有参与执行，只读：不得修改任何业务文件。" + preflight
      + "读取需求清单 " + requirementsPath + "，对照它逐条验收每个需求。执行者的报告只是线索：核对其引用的真实文件、原始命令输出与输入身份；缺证据、输入漂移或高风险项针对性复跑，不机械重跑全套。\n## 已有结果索引\n" + Object.keys(o.agents).map((id) => resultPath(id)).concat(o.integration.required ? [resultPath("integration")] : []).join("\n")
      + "\n## 验证方法（来自执行手册）\n" + o.verification
      + "\n## 输出\n通过原生 output 交付 verification.md：一个二级标题「逐条验收」，其下仅一张表，列为 编号 | 结论 | 证据。每个需求恰好一行；结论只能是 通过、未通过、无法验证；证据写具体命令、路径和观察结果，不得为空。不要用整体结论代替逐条结论；其他说明放在另一个二级标题下。\n任务输入：" + taskContext,
    output: verificationPath,
    agentContract: { version: 1 },
    acceptance: false,
    gate: verificationGate,
  };
}

for (const wave of o.waves) {
  const pending = wave.filter((id) => !done.has(id));
  if (!pending.length) continue;
  const gated = pending.filter((id) => o.agents[id].gated && !confirmed.has(id));
  if (gated.length)
    return summary({ status: "awaiting-confirmation", confirm: gated.map((id) => ({ agent: id, title: o.agents[id].title, tasks: o.agents[id].tasks.filter((task) => task.irreversible).map((task) => task.block) })) });
  const failed = await runAgents(pending);
  if (failed.length) return summary({ status: "blocked", step: "agents", failed });
}

if (o.integration.required && !done.has("integration")) {
  const batch = await runs.all([integrationSpec()]);
  const settled = await settle("integration", "integrator", batch[0]);
  recovery.integration = settled.recovery;
  runRefs.integration = runSummary(settled.result, resultPath("integration"));
  if (!runRefs.integration.ok) return summary({ status: "blocked", step: "integration" });
  done.add("integration");
}

if (!done.has("verification")) {
  const batch = await runs.all([verificationSpec()]);
  const settled = await settle("verification", "verifier", batch[0], verificationGate);
  recovery.verification = settled.recovery;
  const result = settled.result;
  const verified = result?.results?.[0]?.acceptance?.verifyRuns?.find((run) => run.id === "gate");
  const passed = result?.ok === true && result.outputReference === verificationPath
    && (settled.recovery.attempts > 0 ? true : verified?.status === "passed" && result?.results?.[0]?.acceptance?.status === "verified");
  runRefs.verification = { ok: passed, runId: result?.runId ?? null, outputReference: result?.outputReference ?? null, error: result?.error ?? null };
  if (!passed) return summary({ status: "blocked", step: "verification" });
  done.add("verification");
}
return summary({ status: "execution-returned" });
