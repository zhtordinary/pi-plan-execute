// Prefix with: const input = <JSON from launch.mjs>;
const dir = input.taskDir;
const requirementsPath = dir + "/REQUIREMENTS.md";
const planPath = dir + "/PLAN.md";
const verificationPath = dir + "/verification.md";
const amendments = input.amendments ?? [];
const taskContext = JSON.stringify({ request: input.request, projectRoot: input.projectRoot, worktreePath: input.worktreePath, context: input.context, revision: input.revision, ...(amendments.length ? { amendments } : {}) });
const MAX_RECOVERIES = 3;
const DRAFT_MIN_CHARS = 2000;
const DRAFT_MAX_CHARS = 60000;
const CONTROL = {
  enabled: true,
  notifyOn: ["active_long_running", "needs_attention"],
  notifyChannels: ["event", "async"],
};
// Failure classes: halted (stopped, timed out or out of budget), runner-startup (the environment needs repair),
// transient (provider/transport interruption), task (everything else). Only transient failures are retried.
const STARTUP_PATTERNS = [
  /exited with code \d+ before writing a result/i,
  /exited before startup state/i,
  /ERR_MODULE_NOT_FOUND/,
];
const TRANSIENT_PATTERNS = [
  /OpenAI Responses stream ended before a terminal response event/i,
  /stream ended before (?:message_stop|response\.completed|completion)/i,
  /stream disconnected before completion/i,
  /(?:connection|transport|socket|request) (?:closed|reset|terminated|aborted|ended) (?:before|without|unexpectedly)/i,
  /(?:ECONNRESET|ECONNABORTED|ETIMEDOUT|socket hang up)/i,
  /API error \((?:502|503|504)\)/i,
  /server_is_overloaded|upstream connect error|exceeded request buffer limit/i,
];
function quote(value) { return "'" + value.replace(/'/g, "'\"'\"'") + "'"; }
function childResult(result) {
  return Array.isArray(result?.results) && result.results.length === 1
    && result.results[0] && typeof result.results[0] === "object"
    ? result.results[0]
    : result;
}
function failureText(result) {
  const child = childResult(result);
  return [
    result?.error,
    result?.output,
    child?.error,
    child?.output,
    child?.execution?.error,
  ].filter((value) => typeof value === "string").join("\n");
}
function halted(result) {
  const child = childResult(result);
  const reason = result?.terminalOutcome?.reason ?? child?.terminalOutcome?.reason;
  return reason === "timeout" || reason === "budget_exhausted"
    || [result, child].some((item) => item && (item.stopped || item.interrupted || item.detached || item.timedOut || item.processSignal
      || item.toolBudgetBlocked || item.turnBudgetExceeded || item.usageBudgetExceeded));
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
function causeOf(result) {
  if (!result || result.ok === true) return "task";
  if (halted(result)) return "halted";
  const text = failureText(result);
  if (STARTUP_PATTERNS.some((pattern) => pattern.test(text))) return "runner-startup";
  return TRANSIENT_PATTERNS.some((pattern) => pattern.test(text)) ? "transient" : "task";
}
function interrupted(result) {
  return result?.state !== "running" && causeOf(result) === "transient";
}
function canResume(result) {
  if (!interrupted(result) || typeof result.runId !== "string" || !result.runId.trim() || result.resumability?.state === "not-resumable")
    return false;
  const messages = childResult(result)?.messages;
  return Array.isArray(messages) && messages.length > 0
    && !hasUnresolvedToolCall(messages)
    && hasUsefulProgress(messages);
}
function resumeTask(phase, attempt, postcondition) {
  const check = postcondition
    ? ` After writing the output, run this exact local integrity command and leave its evidence in place: ${postcondition}`
    : "";
  return `The ${phase} child ended with a transient provider/transport stream abort after useful progress. Continue this retained session; do not restart, switch models, or repeat completed tool work. Finish the original task and its required output.${check} This is bounded recovery pass ${attempt}/${MAX_RECOVERIES}.`;
}
// The longest text or tool-call argument the interrupted child produced: a lead for the restarted run, never a finished document.
function lastDraft(result) {
  const messages = childResult(result)?.messages;
  let best = "";
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message?.role !== "assistant" || !Array.isArray(message.content)) continue;
    for (const part of message.content) {
      const candidates = part?.type === "text" ? [part.text] : part?.type === "toolCall" ? Object.values(part.arguments ?? {}) : [];
      for (const text of candidates) if (typeof text === "string" && text.length > best.length) best = text;
    }
  }
  return best.length >= DRAFT_MIN_CHARS ? best.slice(0, DRAFT_MAX_CHARS) : "";
}
function restartAddendum(failed) {
  const draft = lastDraft(failed);
  return "\n\n# 续写\n上一次同角色运行被传输中断，保留会话无法继续。"
    + (draft
      ? "它留下的最长一段产出如下（只读线索，可能不完整、未经门禁；先核对其中事实仍然成立，再补全并保存完整文档）：\n<draft>\n" + draft + "\n</draft>"
      : "没有可用的草稿，请从头完成原任务。");
}
// Recovers one child after a transient interruption. A retained session is resumed up to MAX_RECOVERIES times; a read-only role
// (spec given) whose session cannot be resumed restarts once from its last draft. Writers are never restarted here: the parent relaunches them.
// The workflow sandbox forbids nested async functions, so helpers are plain functions returning promises.
function settle(key, phase, first, postcondition, spec, attempt = 1, recovery = { attempts: 0, fresh: 0, runIds: first?.runId ? [first.runId] : [] }) {
  const resume = attempt <= MAX_RECOVERIES && canResume(first);
  const restart = !resume && spec !== undefined && recovery.fresh === 0 && interrupted(first);
  if (!resume && !restart) return Promise.resolve({ result: first, recovery });
  const next = resume
    ? { key: `${key}-retry-${attempt}`, resume: first.runId, phase: "provider-abort-retry", label: `Recover ${phase} after provider abort`, task: resumeTask(phase, attempt, postcondition) }
    : { ...spec, key: `${key}-fresh`, task: spec.task + restartAddendum(first) };
  return runs.all([next]).then((batch) => {
    if (resume) recovery.attempts = attempt; else recovery.fresh = 1;
    if (batch[0]?.runId) recovery.runIds.push(batch[0].runId);
    return settle(key, phase, batch[0], postcondition, spec, resume ? attempt + 1 : attempt, recovery);
  });
}
function gateCommand(mode, evidencePath, expectedPath, pathField, assertion) {
  const script = "const fs=require('node:fs');const e=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));if(!(" + assertion + ")||e." + pathField + "!==process.argv[2]||!/^[a-f0-9]{64}$/.test(e.hash||''))throw new Error('" + mode + " gate did not produce canonical evidence');";
  return "cd " + quote(input.projectRoot) + " && node " + quote(input.checkPlanPath) + " " + mode + " " + quote(dir) + " > " + quote(evidencePath)
    + " && node -e " + quote(script) + " " + quote(evidencePath) + " " + quote(expectedPath);
}
const requirementsGate = gateCommand("requirements", dir + "/requirements-check.json", requirementsPath, "requirementsPath", "['ready','blocked'].includes(e.status)");
const planGate = gateCommand("plan", dir + "/plan-check.json", planPath, "planPath", "e.ready===true&&e.status==='ready'");
const verificationGate = gateCommand("verify", dir + "/verification-check.json", verificationPath, "verificationPath", "e.complete===true");

const CONTRACT_READING = "文档规范遵循共享契约 `PLAN-CONTRACT.md`（位于 `~/Sync/pi-state/agent/PLAN-CONTRACT.md` 或 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`）。";
const BINDING = "project_root 为固定的项目根目录绝对路径 " + input.projectRoot + "；worktree_path 为当前任务 worktree 绝对路径 " + input.worktreePath + "，所有子 Agent 的 cwd、文件修改和 Git 操作均使用 worktree_path；host 为当前主机名，执行环境不限制任务目标位置（不限制 PLAN.md 中声明的远程目标，Executor 可按授权使用本地工具、SSH、MCP、浏览器等）。";
const ROLE = "# 你的角色\n你是方案设计者，不负责写代码执行。你的产出会交给执行 Agent 作为操作手册。执行者看不到本次对话，因此内容必须自包含、清晰明确。\n";
const STANDARD = "# 编写标准\n让执行者无需二次确认即可直接开工；使用能清晰执行的最简计划，共同约束与安全规则集中写一次，避免冗余废话。计划正文不写 model、provider、thinking、fallback 等底层运行字段。\n";
const EVIDENCE_RULE = "验收标准必须客观可验证（如测试命令、静态检查、构建结果等）。若某项需求因依赖未获授权的外部操作（如真实扣费、生产发布、重启服务等）在当前环境无法取证，应在「假设」中以「无法取证：R#」明确指出，供用户在确认时决定授权、修改验收或免验。\n";
const AMENDMENT_NOTE = amendments.length
  ? "任务输入的 amendments 是用户已确认的需求修订，优先于需求清单原文：kind=acceptance 时以 text 作为该需求的验收标准；kind=unverifiable 时该需求按「无法验证」处理——不尝试取证、不声称通过，验收表如实写「无法验证」并给出 text 中的原因。\n"
  : "";
const REPORT_CONTRACT = "执行完成后，在最终回复末尾附带单个 fenced JSON block `acceptance-report` 提交检查报告：\n```acceptance-report\n{\"criteriaSatisfied\":[],\"manualNotes\":\"人工核查的对象与依据\",\"validationOutput\":[\"关键检查及其结果\"],\"residualRisks\":[\"残余风险；没有则写 无\"]}\n```\n说明：`criteriaSatisfied` 无父 criteria 时填 `[]`；有条目时每项只含 `id`、`status`、`evidence`，status 取 satisfied、not-satisfied、not-applicable，不使用 `criterion` 字段。`manualNotes` 为非空字符串，`validationOutput` 与 `residualRisks` 为非空字符串数组。`commandsRun` 可省略；若写入每项只含 `command`、`result`、`summary`，result 取 passed、failed、not-run。native checked 不等于 parent acceptance 或 objective verification。";
const CHECKED = { level: "checked", evidence: ["manual-notes", "validation-output", "residual-risks"], review: { required: false } };

function requirementsTask() {
  return ROLE
    + "【本次目标】：起草《需求清单》（REQUIREMENTS.md），写完即停下等待用户确认。不得编写执行手册，不得修改业务代码。\n"
    + "交付物仅为 REQUIREMENTS.md，通过原生 output 保存到指定路径。" + CONTRACT_READING + BINDING + "\n"
    + "1. frontmatter 为固定 JSON-literal 格式，键序固定：type、schema、id、revision、status、project_root（type=\"pi-requirements\"，schema=1）。\n"
    + "2. 正文固定包含四个二级标题，顺序不得颠倒：需求清单、范围外、假设、待确认问题。\n"
    + "3. 需求清单为表格，固定列名：编号 | 需求描述 | 优先级 | 验收标准。编号如 R1, R2...；优先级限定为 必须/应该/可选；验收标准必须客观、清晰。\n"
    + EVIDENCE_RULE
    + "4. 范围外明确列出本次不做的边界；假设记录必要推断；待确认问题记录阻碍方案制定的疑问（有疑问时 status 为 \"blocked\"；无未决问题时写 无 且 status 为 \"ready\"）。\n"
    + "若收到 revision，先阅读上一版 REQUIREMENTS.md 与用户反馈，只针对性修订受影响条目，并将 revision 加一。\n"
    + STANDARD + "任务输入：" + taskContext;
}
function planTask() {
  return ROLE
    + "用户已确认并冻结需求清单：" + requirementsPath + "。先仔细阅读它，不得改动任何需求；手册中的需求编号必须与清单严格对应。\n"
    + "【本次目标】：交付执行手册 PLAN.md，通过原生 output 保存到指定路径。" + CONTRACT_READING + BINDING + "\n"
    + "遵循「轻量规划」原则：默认一个实现者，修改、自测和文档由同一作者连续完成；仅在存在独立写入边界或并行收益时才拆分多作者。独立验收由 workflow 自动启动一次，手册只在「验证」节提供验收方法。\n"
    + "1. frontmatter 为固定 JSON-literal 格式，键序固定：type、schema、id、revision、status、requirements_hash、project_root、investigation_host、execution_host（type=\"pi-plan\"，schema=2，requirements_hash 为 REQUIREMENTS.md 的 SHA-256）。\n"
    + "2. 正文固定包含六个二级标题，顺序不得颠倒：总体架构与关键决策、任务分解、子 agent 编排、集成步骤、验证、风险与回退。\n"
    + "   - 总体架构与关键决策：列表行书写，必须包含 - 架构:、- 决策:、- 理由:、- 放弃的方案: 各至少一项（放弃的方案无实际备选写 无）。\n"
    + "   - 任务分解：以 ### T1 — 标题 形式组织，每个任务块必须包含：需求、依赖、执行者、动作、完成条件、检查、不可逆（依赖写前置任务编号如 T1，无则写 无；执行者写子 agent 编号如 A1；不可逆写 否 或 是：说明）。\n"
    + "   - 子 agent 编排：以 ### A1 — 名称 形式组织，每个块必须包含：拆分理由、目标、输入、输出格式、输出位置、接口约定、验收标准、禁止事项、需求（输出位置写路径列表，只读写 无；同一波次写入路径不得冲突重叠；需求必须与名下任务需求一致）。\n"
    + "   - 集成步骤：写合并与联合检查步骤；无额外工作写 无。\n"
    + "   - 验证：按需求集中列出检查命令、预期结果与核查方法。\n"
    + "   - 风险与回退：说明失败处理，标记不可逆操作需暂停人工确认。\n"
    + "每个 必须/应该 需求必须被至少一个任务覆盖。若缺少关键事实导致无法制定方案，将 status 设为 \"blocked\" 并说明最小待决问题。\n"
    + AMENDMENT_NOTE
    + "若收到 revision，阅读上一版计划与执行结果，复用已通过的工作与证据，只刷新受影响的步骤。\n"
    + STANDARD + "任务输入：" + taskContext;
}

function blockedInfo(result) {
  const cause = causeOf(result);
  return { cause, retryable: cause === "transient" };
}
function planningPhase(phase, label, task, output, gate, evidenceName, readyStatus) {
  const spec = { key: "planner", label, agent: "custom-planner", agentScope: "user", control: CONTROL, cwd: input.worktreePath, task, output, agentContract: { version: 1 }, acceptance: false, gate };
  return runs.all([spec]).then((batch) => settle("planner", "planner", batch[0], gate, spec)).then(({ result, recovery }) => {
    const verified = result?.results?.[0]?.acceptance?.verifyRuns?.find((run) => run.id === "gate");
    const ready = result?.ok === true && result.outputReference === output
      && (recovery.attempts > 0 ? true : verified?.status === "passed" && result?.results?.[0]?.acceptance?.status === "verified");
    return {
      status: ready ? readyStatus : "blocked",
      phase,
      reference: result?.outputReference ?? null,
      checkReference: dir + "/" + evidenceName,
      recovery,
      ...(ready ? {} : blockedInfo(result)),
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
  const ok = checkedOutput(result, path);
  return { ok, runId: result?.runId ?? null, outputReference: result?.outputReference ?? null, error: result?.error ?? null, cause: ok ? null : causeOf(result) };
}

if (input.phase === "requirements")
  return await planningPhase("requirements", "Draft requirements", requirementsTask(), requirementsPath, requirementsGate, "requirements-check.json", "requirements-drafted");
if (input.phase === "plan")
  return await planningPhase("plan", "Draft playbook", planTask(), planPath, planGate, "plan-check.json", "plan-ready");
if (input.phase !== "execute")
  return { status: "blocked", phase: String(input.phase), error: "input.phase must be requirements, plan or execute" };

const o = input.orchestration;
const light = o.lane === "light";
const integrity = input.integrityCommand
  ?? ("cd " + quote(input.projectRoot) + " && node " + quote(input.checkPlanPath) + (light ? " light " + quote(dir) + " " + quote(o.requirementsHash) : " plan " + quote(dir) + " " + quote(o.planHash)));
const done = new Set(input.completed ?? []);
const confirmed = new Set(input.confirmed ?? []);
const recovery = {};
const runRefs = {};
const resultPath = (id) => dir + "/result." + id + ".md";
const preflight = "先运行计划完整性检查（非零时停止，不改任何文件）：" + integrity + "\n";
const summary = (extra) => ({ phase: "execute", ...(light ? { lane: "light" } : {}), completed: [...done], waves: o.waves, verificationReference: verificationPath, checkReference: dir + "/verification-check.json", recovery, runs: runRefs, ...extra });
// A stop is retryable when every failed child was only interrupted in transit and none owns an irreversible task
// (its irreversible step may have run partly, so the user decides); the parent then relaunches once with --completed.
function stop(step, ids) {
  const causes = ids.map((id) => runRefs[id]?.cause ?? "task");
  const cause = ["runner-startup", "halted"].find((item) => causes.includes(item)) ?? (causes.every((item) => item === "transient") ? "transient" : "task");
  return summary({ status: "blocked", step, ...(step === "agents" ? { failed: ids } : {}), cause, retryable: cause === "transient" && !ids.some((id) => o.agents[id]?.gated) });
}

function agentSpec(id) {
  const agent = o.agents[id];
  const upstream = agent.upstream.map((from) => resultPath(from));
  const irreversible = agent.tasks.filter((task) => task.irreversible).map((task) => task.id);
  const opening = light
    ? "你是实现者 " + id + "（" + agent.title + "）。需求清单 " + requirementsPath + " 已由用户确认并冻结：请先仔细阅读其「范围外」与「假设」，然后完整实现并验证全部需求；没有执行手册，每条需求的验收标准就是完成条件。\n"
    : "你是子 agent " + id + "（" + agent.title + "）。请按以下简报与任务清单执行；先从 " + planPath + " 读取共同的「总体架构与关键决策」及「风险与回退」，其他作者任务仅供参考、保持只读。\n";
  const scope = light ? "严格只修改实现需求所必需的文件，切勿触碰「范围外」事项。" : "严格只写入简报「输出位置」范围内的路径，严禁触犯「禁止事项」。";
  return {
    key: id,
    label: "Execute " + id,
    agent: "custom-executor",
    agentScope: "user",
    control: CONTROL,
    cwd: input.worktreePath,
    task: opening + preflight
      + "## 任务简报\n" + agent.brief + "\n## 负责任务（按依赖顺序依次执行）\n" + agent.tasks.map((task) => task.block).join("\n\n")
      + "\n## 上游产出（只读输入）\n" + (upstream.length ? upstream.join("\n") : "无")
      + "\n## 执行守则\n" + scope + "若遇到关键事实缺失、需要越权操作或遇到计划外重大决策，请使用原生 supervisor 通道请示，切勿主观猜测。"
      + (irreversible.length
        ? "提示：任务 " + irreversible.join("、") + " 包含不可逆操作，启动前已获得用户确认；请严格执行手册中明确的操作步骤。"
        : "注意：本任务没有已知的不可逆操作；若在执行中遇到删除文件、覆盖未备份数据、生产发布、远程危险写入等不可逆行为，必须立即暂停并通过原生 supervisor 通道请求人工确认。")
      + "\n关于检查与证据：先核对已有上游或此前运行的检查命令与输出，输入未变时直接复用原始有效证据，仅补充缺失或因本次改动失效的检查。写入前仍须核对来源与分支状态。工作树中已有的改动和 " + resultPath(id) + " 可能来自被中断的前一次运行：先核实再继续，已完成的部分可直接引用。\n"
      + "交付要求：在全部检查完成后，一次性将结果写入 " + resultPath(id) + "，包含执行状态（completed/partial/blocked）、变更文件清单、各任务检查结果表（命令、退出码、简要结论；高风险或异常附原始日志）及残余风险。"
      + REPORT_CONTRACT + AMENDMENT_NOTE + "\n任务输入：" + taskContext,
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
    cwd: input.worktreePath,
    task: "你是集成者。" + preflight
      + "所有子 agent 执行已完成，报告路径如下：\n" + Object.keys(o.agents).map((id) => id + "（" + o.agents[id].title + "）：" + resultPath(id)).join("\n")
      + "\n## 集成步骤（来自执行手册，逐步执行）\n" + o.integration.text
      + "\n## 验证要求\n" + o.verification
      + "\n先核对各报告引用的原始检查、命令与输入；复用输入未变的有效结果，只补尚未完成的联合检查或因变更失效的检查。若发现代码缺陷应反馈回原模块，切勿越界接管其他作者的代码树。"
      + "\n冲突按手册约定解决；遇未预料的冲突请通过原生 supervisor 通道上报。不可逆操作未经人工确认严禁执行。\n交付要求：完成联合验证后将结果一次性写入 " + resultPath("integration") + "，包含状态、修改文件、检查结果表与残余风险。"
      + REPORT_CONTRACT + AMENDMENT_NOTE + "\n任务输入：" + taskContext,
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
    cwd: input.worktreePath,
    task: "你是独立验收员，未参与任何代码编写，全程保持只读，严禁修改任何业务文件。" + preflight
      + "请完整阅读需求清单 " + requirementsPath + "，严格对照清单逐条验收每一个需求。执行者的报告仅作为线索参考：必须核验其修改的真实文件、实际运行命令获取直接证据；缺证据、输入漂移或高风险项针对性复跑，不机械重跑全套。\n## 已有结果索引\n" + Object.keys(o.agents).map((id) => resultPath(id)).concat(o.integration.required ? [resultPath("integration")] : []).join("\n")
      + "\n## 验证方法（来自" + (light ? "需求清单的验收标准" : "执行手册") + "）\n" + o.verification
      + "\n## 输出格式\n通过原生 output 交付 verification.md。必须包含二级标题「逐条验收」，其下仅一张表格，列为：编号 | 结论 | 证据。每个需求对应一行；结论必须且只能为：通过、未通过、无法验证；证据一栏如实填写实际命令、检查路径和客观结果，不得留空。切勿用笼统总结替代逐条结论；其他补充说明可写在后续的二级标题下。\n"
      + AMENDMENT_NOTE + "任务输入：" + taskContext,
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
  if (failed.length) return stop("agents", failed);
}

if (o.integration.required && !done.has("integration")) {
  const batch = await runs.all([integrationSpec()]);
  const settled = await settle("integration", "integrator", batch[0]);
  recovery.integration = settled.recovery;
  runRefs.integration = runSummary(settled.result, resultPath("integration"));
  if (!runRefs.integration.ok) return stop("integration", ["integration"]);
  done.add("integration");
}

if (!done.has("verification")) {
  const spec = verificationSpec();
  const batch = await runs.all([spec]);
  const settled = await settle("verification", "verifier", batch[0], verificationGate, spec);
  recovery.verification = settled.recovery;
  const result = settled.result;
  const verified = result?.results?.[0]?.acceptance?.verifyRuns?.find((run) => run.id === "gate");
  const passed = result?.ok === true && result.outputReference === verificationPath
    && (settled.recovery.attempts > 0 ? true : verified?.status === "passed" && result?.results?.[0]?.acceptance?.status === "verified");
  runRefs.verification = { ok: passed, runId: result?.runId ?? null, outputReference: result?.outputReference ?? null, error: result?.error ?? null, cause: passed ? null : causeOf(result) };
  if (!passed) return stop("verification", ["verification"]);
  done.add("verification");
}
return summary({ status: "execution-returned" });
