// Prefix with: const input = <JSON-serialized, preflight-checked task object>;
const planPath = input.taskDir + "/PLAN.md";
const resultPath = input.taskDir + "/result.md";
const checkEvidencePath = input.taskDir + "/plan-check.json";
const taskContext = JSON.stringify({ request: input.request, cwd: input.cwd, context: input.context, revision: input.revision });
const MAX_PROVIDER_ABORT_RETRIES = 3;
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
    ? ` After writing PLAN.md, run this exact local integrity command and leave its plan-check.json evidence in place: ${postcondition}`
    : "";
  return `The ${phase} child ended with a transient provider/transport stream abort after useful progress. Continue this retained session; do not restart, switch models, or repeat completed tool work. Finish the original task and its required output.${check} This is bounded recovery pass ${attempt}/${MAX_PROVIDER_ABORT_RETRIES}.`;
}
function resumeProviderAbort(runs, key, phase, result, attempt, postcondition) {
  return runs.all([{
    key,
    resume: result.runId,
    phase: "provider-abort-retry",
    label: `Recover ${phase} after provider abort`,
    task: providerAbortRecoveryTask(phase, attempt, postcondition),
  }]).then((results) => results[0]);
}
const gateAssertScript = "const fs=require('node:fs');const evidence=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));if(evidence.ready!==true||evidence.status!=='ready'||evidence.planPath!==process.argv[2]||!/^[a-f0-9]{64}$/.test(evidence.hash||''))throw new Error('plan gate did not produce ready canonical evidence');";
const checkCommand = "cd " + quote(input.cwd) + " && node " + quote(input.checkPlanPath) + " " + quote(input.taskDir) + " > " + quote(checkEvidencePath) + " && node -e " + quote(gateAssertScript) + " " + quote(checkEvidencePath) + " " + quote(planPath);
const executorCheckScript = "const fs=require('node:fs');const cp=require('node:child_process');const evidence=JSON.parse(fs.readFileSync(process.argv[1],'utf8'));if(!/^[a-f0-9]{64}$/.test(evidence.hash||''))throw new Error('invalid frozen plan hash');const result=cp.spawnSync(process.execPath,[process.argv[2],process.argv[3],evidence.hash],{stdio:'inherit'});process.exit(result.status??1);";
const executorCheckCommand = "cd " + quote(input.cwd) + " && node -e " + quote(executorCheckScript) + " " + quote(checkEvidencePath) + " " + quote(input.checkPlanPath) + " " + quote(input.taskDir);

const plannerBatch = await runs.all([{
  key: "planner",
  label: "Draft canonical plan",
  agent: "custom-planner",
  agentScope: "user",
  control: {
    enabled: true,
    notifyOn: ["active_long_running", "needs_attention"],
    notifyChannels: ["event", "async"],
  },
  cwd: input.cwd,
  task: "为本次任务交付唯一 canonical PLAN.md（not receipt、HANDOFF 或 runtime 状态；不是 receipt、HANDOFF 或 runtime 状态），并通过原生 output 保存到指定路径。先读取共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`；读取前对选定的共享根目录执行 `realpath`，从 canonical source tree 解析相对链接；若 source/runtime 两个视图都存在，核对 `samefile`/inode 和所读文件的 SHA-256，不一致就停止，不要把 `~/.pi/agent` 当作独立源码树或 contract 的推导起点。project_root 必须为当前 cwd 的 realpath；两个 host 均使用本机 Node os.hostname()，只表示 planner/executor runtime，不限制任务目标位置。远程目标、transport、项目写入边界和停止条件必须按任务输入写入正文；Executor 可使用任务已授权且符合项目规则的本地工具、SSH、MCP、浏览器或项目 adapter。frontmatter 必须是固定 JSON-literal 键序：type、schema、id、revision、status、tier、project_root、investigation_host、execution_host、execution_strategy、execution_driver、planned_child_count、stage_count；正文固定 Goal、Scope、Decisions、Constraints、Tasks、Acceptance、Risks、Open Questions。每个 Task/Stage 必须固定写 id、title、owner、responsibility、depends_on、actions、completion criterion、acceptance、expected evidence、stop/escalation。按 S/M/L/P 选择最轻档位；Pi 当前只支持 S/M，L/P 必须 status=blocked，不得伪装成可执行。ready 只允许八段存在、Tasks/Acceptance 非空、Open Questions 为空、Task labels 非空。Plan 不写 model/provider/thinking/fallback/runtime evidence；这些属于 adapter。只写 PLAN.md，不写新 receipt。\\n任务输入：" + taskContext,
  output: planPath,
  agentContract: { version: 1 },
  acceptance: false,
  gate: checkCommand,
}]);
let plan = plannerBatch[0];
const plannerRecovery = { attempts: 0, runIds: plan?.runId ? [plan.runId] : [] };
for (let attempt = 1; attempt <= MAX_PROVIDER_ABORT_RETRIES && canResumeProviderAbort(plan); attempt++) {
  plan = await resumeProviderAbort(runs, `planner-retry-${attempt}`, "planner", plan, attempt, checkCommand);
  plannerRecovery.attempts = attempt;
  if (plan?.runId) plannerRecovery.runIds.push(plan.runId);
}
const gate = plan?.results?.[0]?.acceptance?.verifyRuns?.find((run) => run.id === "gate");
const plannerReady = plan?.ok === true && plan.outputReference === planPath
  && (plannerRecovery.attempts > 0
    ? true
    : gate?.status === "passed" && plan?.results?.[0]?.acceptance?.status === "verified");
if (!plannerReady) {
  return { status: "blocked", phase: "planner", plan, recovery: { planner: plannerRecovery }, checkReference: checkEvidencePath };
}
const executorBatch = await runs.all([{
  key: "executor",
  label: "Execute approved plan",
  agent: "custom-executor",
  agentScope: "user",
  control: {
    enabled: true,
    notifyOn: ["active_long_running", "needs_attention"],
    notifyChannels: ["event", "async"],
  },
  cwd: input.cwd,
  task: "先运行计划完整性检查（非零时停止实施）：" + executorCheckCommand
    + ". 该检查从 planner gate 写入的只读交接证据中读取冻结 hash，再对当前 PLAN.md 执行同 hash 校验；不要改写 plan-check.json。读取 " + JSON.stringify(plan.outputReference) + " 中唯一 canonical PLAN.md，按其中每个 Task/Stage 的 responsibility、completion criterion、acceptance、expected evidence 和 stop/escalation 执行与自验。目标在远程设备时，按计划、任务授权和目标项目规则使用 SSH、MCP 或项目 adapter；不得把 Agent runtime host 当作目标资源必须同机的限制。结果必须分别报告 execution-returned、acceptance: passed|failed|blocked、verification_status: objective_verified|review_completed|live_observation_pending|blocked，并提供 native checked evidence（manual-notes、validation-output、residual-risks）；native checked 不等于 parent acceptance 或 objective verification，未观察到所需 live/model/Web/reload 事件时保持 pending/blocked。receipt、HANDOFF、transport、runtime state 不是计划来源，也不得写回 PLAN.md。最终必须以单个 fenced JSON block `acceptance-report` 收尾；`criteriaSatisfied` 条目必须使用且仅使用 `id`、`status`、`evidence`，status 仅为 satisfied、not-satisfied、not-applicable；无父 criteria 时使用 `[]`，禁止使用 `criterion` 字段（不得替代或补充 `id`）。`commandsRun` 条目只能使用 `command`、`result`、`summary`，result 仅为 passed、failed、not-run；`manualNotes` 必须为非空字符串，`validationOutput` 和 `residualRisks` 必须为非空字符串数组，其他无适用项使用空数组。报告必须通过原生 acceptance parser/evaluator，不得依赖宽松自写 parser。只按原生 output 交付 Markdown 结果和原生验收证据。\\n任务输入：" + taskContext,
  output: resultPath,
  agentContract: { version: 1 },
  acceptance: {
    level: "checked",
    evidence: ["manual-notes", "validation-output", "residual-risks"],
    review: { required: false },
  },
}]);
let execution = executorBatch[0];
const executorRecovery = { attempts: 0, runIds: execution?.runId ? [execution.runId] : [] };
for (let attempt = 1; attempt <= MAX_PROVIDER_ABORT_RETRIES && canResumeProviderAbort(execution); attempt++) {
  execution = await resumeProviderAbort(runs, `executor-retry-${attempt}`, "executor", execution, attempt);
  executorRecovery.attempts = attempt;
  if (execution?.runId) executorRecovery.runIds.push(execution.runId);
}
const savedResult = execution?.results?.[0]?.outputReference;
const savedResultPath = savedResult?.path ?? execution?.results?.[0]?.savedOutputPath;
return {
  status: execution?.ok === true && execution.outputReference === resultPath
    && savedResultPath === resultPath
    && execution?.results?.[0]?.acceptance?.status === "checked" ? "execution-returned" : "blocked",
  phase: "executor",
  planReference: plan.outputReference,
  resultReference: execution.outputReference ?? null,
  checkReference: checkEvidencePath,
  recovery: { planner: plannerRecovery, executor: executorRecovery },
  plan,
  execution,
};
