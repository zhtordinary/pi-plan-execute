// Prefix with: const input = <JSON-serialized, preflight-checked task object>;
const planPath = input.taskDir + "/PLAN.md";
const resultPath = input.taskDir + "/result.md";
const taskContext = JSON.stringify({ request: input.request, cwd: input.cwd, context: input.context, revision: input.revision });
function quote(value) { return "'" + value.replace(/'/g, "'\"'\"'") + "'"; }
const checkCommand = "cd " + quote(input.cwd) + " && node " + quote(input.checkPlanPath) + " " + quote(input.taskDir);

const plan = await runs.run("planner", {
  agent: "custom-planner",
  agentScope: "user",
  cwd: input.cwd,
  task: "为本次任务交付唯一 canonical PLAN.md（not receipt、HANDOFF 或 runtime 状态；不是 receipt、HANDOFF 或 runtime 状态），并通过原生 output 保存到指定路径。先读取共享语义真源：设置 `PI_SYNC_ROOT` 时使用 `$PI_SYNC_ROOT/agent/PLAN-CONTRACT.md`，否则使用 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`；读取前对选定的共享根目录执行 `realpath`，从 canonical source tree 解析相对链接；若 source/runtime 两个视图都存在，核对 `samefile`/inode 和所读文件的 SHA-256，不一致就停止，不要把 `~/.pi/agent` 当作独立源码树或 contract 的推导起点。project_root 必须为当前 cwd 的 realpath；两个 host 均使用本机 Node os.hostname()（本工作流同机调查与执行）。frontmatter 必须是固定 JSON-literal 键序：type、schema、id、revision、status、tier、project_root、investigation_host、execution_host、execution_strategy、execution_driver、planned_child_count、stage_count；正文固定 Goal、Scope、Decisions、Constraints、Tasks、Acceptance、Risks、Open Questions。每个 Task/Stage 必须固定写 id、title、owner、responsibility、depends_on、actions、completion criterion、acceptance、expected evidence、stop/escalation。按 S/M/L/P 选择最轻档位；Pi 当前只支持 S/M，L/P 必须 status=blocked，不得伪装成可执行。ready 只允许八段存在、Tasks/Acceptance 非空、Open Questions 为空、Task labels 非空。Plan 不写 model/provider/thinking/fallback/runtime evidence；这些属于 adapter。只写 PLAN.md，不写新 receipt。\\n任务输入：" + taskContext,
  output: planPath,
  agentContract: { version: 1 },
  gate: checkCommand,
});
const gate = plan.results?.[0]?.acceptance?.verifyRuns?.find((run) => run.id === "gate");
let checked;
try { checked = JSON.parse(gate?.stdout ?? ""); } catch { /* Missing native verification evidence blocks handoff. */ }
if (plan.ok !== true || plan.outputReference !== planPath || gate?.status !== "passed"
    || plan.results?.[0]?.acceptance?.status !== "verified" || checked?.planPath !== plan.outputReference
    || checked?.ready !== true || checked?.status !== "ready" || !/^[a-f0-9]{64}$/.test(checked?.hash ?? "")) {
  return { status: "blocked", phase: "planner", plan, check: checked ?? null };
}
const execution = await runs.run("executor", {
  agent: "custom-executor",
  agentScope: "user",
  cwd: input.cwd,
  task: "先运行计划完整性检查（非零时停止实施）：" + checkCommand + " " + quote(checked.hash)
    + ". 读取 " + JSON.stringify(plan.outputReference) + " 中唯一 canonical PLAN.md，按其中每个 Task/Stage 的 responsibility、completion criterion、acceptance、expected evidence 和 stop/escalation 执行与自验。结果必须分别报告 execution-returned、acceptance: passed|failed|blocked、verification_status: objective_verified|review_completed|live_observation_pending|blocked，并提供 native checked evidence（manual-notes、validation-output、residual-risks）；native checked 不等于 parent acceptance 或 objective verification，未观察到所需 live/model/Web/reload 事件时保持 pending/blocked。receipt、HANDOFF、transport、runtime state 不是计划来源，也不得写回 PLAN.md。只按原生 output 交付 Markdown 结果和原生验收证据。\\n任务输入：" + taskContext,
  output: resultPath,
  agentContract: { version: 1 },
  acceptance: {
    level: "checked",
    evidence: ["manual-notes", "validation-output", "residual-risks"],
    review: { required: false },
  },
});
const savedResult = execution.results?.[0]?.outputReference;
return {
  status: execution.ok === true && execution.outputReference === resultPath
    && savedResult?.path === resultPath && savedResult.bytes > 0
    && execution.results?.[0]?.acceptance?.status === "checked" ? "execution-returned" : "blocked",
  phase: "executor",
  planReference: plan.outputReference,
  resultReference: execution.outputReference ?? null,
  check: checked,
  plan,
  execution,
};
