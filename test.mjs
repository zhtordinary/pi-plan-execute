import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  AGENT_LABELS,
  ARCHITECTURE_LABELS,
  checkPlan,
  checkRequirements,
  lightOrchestration,
  loadAmendments,
  PLAN_HEADINGS,
  PLAN_KEYS,
  REQUIREMENTS_HEADINGS,
  REQUIREMENTS_KEYS,
  REQUIREMENT_COLUMNS,
  TASK_LABELS,
  validatePlan,
  validateRequirements,
  validateVerification,
  VERIFICATION_COLUMNS,
} from "./skills/plan-execute/check-plan.mjs";
import { buildRunner } from "./skills/plan-execute/launch.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const sourcePackageRoot = realpathSync(root);
const configuredSyncRoot = process.env.PI_SYNC_ROOT || join(homedir(), "Sync/pi-state");
const sharedAgentRoot = join(configuredSyncRoot, "agent");
const bundledContractRoot = join(root, "contract");
const canonicalAgentRoot = existsSync(join(sharedAgentRoot, "PLAN-CONTRACT.md"))
  ? realpathSync(sharedAgentRoot)
  : bundledContractRoot;
if (canonicalAgentRoot === bundledContractRoot)
  assert(existsSync(join(bundledContractRoot, "PLAN-CONTRACT.fixture.json")), "bundled contract fixture is missing");
else
  assert.equal(realpathSync(join(sourcePackageRoot, "../..")), canonicalAgentRoot);
const contract = readFileSync(join(canonicalAgentRoot, "PLAN-CONTRACT.md"), "utf8");
const corpus = JSON.parse(readFileSync(join(canonicalAgentRoot, "PLAN-CONTRACT.fixture.json"), "utf8"));
const checker = join(root, "skills/plan-execute/check-plan.mjs");
const workflowSource = readFileSync(join(root, "skills/plan-execute/workflow.js"), "utf8");
const skill = readFileSync(join(root, "skills/plan-execute/SKILL.md"), "utf8");
const readme = readFileSync(join(root, "README.md"), "utf8");
const packageManifest = JSON.parse(readFileSync(join(root, "package.json")));
assert.equal(packageManifest.version, "0.4.3");
assert.equal(packageManifest.private, undefined);
assert.deepEqual(packageManifest.pi, { skills: ["./skills"] });

// The contract text names every fixed key, heading, column and label that the checker enforces.
for (const term of [...REQUIREMENTS_KEYS, ...PLAN_KEYS, ...REQUIREMENTS_HEADINGS, ...PLAN_HEADINGS, ...REQUIREMENT_COLUMNS, ...VERIFICATION_COLUMNS, ...ARCHITECTURE_LABELS, ...TASK_LABELS, ...AGENT_LABELS, "必须", "应该", "可选", "通过", "未通过", "无法验证"])
  assert(contract.includes(term), `contract does not name ${term}`);
for (const term of ["PI_SYNC_ROOT", "realpath", "requirements-confirmation.json", "verification.md", "execution-returned", "objective_verified", "awaiting-confirmation", "requirements-amendments.json", "handoff.py amend", "无法取证", "declared", "required-passed-except-declared"])
  assert(contract.includes(term), `contract does not mention ${term}`);
// Planner/executor prompts carry the same fixed vocabulary and never configure Agents.
for (const term of [...REQUIREMENTS_KEYS, ...PLAN_KEYS, ...REQUIREMENTS_HEADINGS, ...PLAN_HEADINGS, ...REQUIREMENT_COLUMNS, ...ARCHITECTURE_LABELS, ...TASK_LABELS, ...AGENT_LABELS, ...VERIFICATION_COLUMNS, "PLAN-CONTRACT.md", "不可逆", "supervisor"])
  assert(workflowSource.includes(term), `workflow does not mention ${term}`);
for (const text of [contract, skill, workflowSource]) assert.match(text, /默认一个实现者/);
assert.match(workflowSource, /独立验收由 workflow 自动启动一次/);
assert.match(workflowSource, /无法取证：R#/);
assert.match(workflowSource, /`commandsRun` 可省略/);
assert.doesNotMatch(workflowSource, /不得依赖宽松自写 parser|必须通过原生 acceptance parser/);
assert.doesNotMatch(workflowSource, /各阶段检查（逐项运行并记录真实结果）/);
assert.match(workflowSource, /已有结果索引/);
assert.match(workflowSource, /只补尚未完成的联合检查或因变更失效的检查/);
assert.match(workflowSource, /"Draft requirements"/);
assert.match(workflowSource, /"Draft playbook"/);
assert.match(workflowSource, /label: "Execute " \+ id/);
assert.match(workflowSource, /label: "Verify independently"/);
assert.match(workflowSource, /notifyOn: \["active_long_running", "needs_attention"\]/);
assert.match(workflowSource, /notifyChannels: \["event", "async"\]/);
assert.doesNotMatch(workflowSource, /(?:timeoutMs|maxRuntimeMs)\s*:/);
assert.doesNotMatch(workflowSource, /plan-receipt|gate\?\.stdout/);
for (const text of [skill, workflowSource]) assert.match(text, /SSH/);
for (const text of [skill, workflowSource, readme]) assert.doesNotMatch(text, /Herdr|herdr machine|目标源码在另一台设备时|源码在 Debian 时/);
assert.match(skill + workflowSource, /不限制任务目标|不限制 PLAN\.md 中声明的远程目标/);
for (const term of ["timeoutMs", "maxRuntimeMs", "active_long_running", "needs_attention", "status", "transcript", "steer", "interrupt", "resume", "mutating-tool failures", "launch.mjs", "confirm", "awaiting-confirmation", "verification-check.json", "--light", "amend", "requirements-amendments.json", "retryable", "runner-startup", "halted", "无法取证"])
  assert(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i").test(skill), `skill does not mention ${term}`);
// README is an entry: it points to the operating, contract and history documents instead of repeating them.
assert(readme.trim().split("\n").length <= 30, "README stays an entry document");
for (const term of ["SKILL.md", "PLAN-CONTRACT.md", "CHANGELOG.md", "test.mjs", "--light"]) assert(readme.includes(term), `README does not name ${term}`);

const dependencyRoot = process.env.PI_AGENT_NPM_ROOT
  ? realpathSync(process.env.PI_AGENT_NPM_ROOT)
  : existsSync(join(root, "node_modules/@earendil-works/pi-coding-agent"))
    ? join(root, "node_modules")
    : realpathSync(join(homedir(), ".pi/agent/npm/node_modules"));
const sdkSkills = await import(pathToFileURL(realpathSync(join(dependencyRoot, "@earendil-works/pi-coding-agent/dist/core/skills.js"))).href);
const discovered = sdkSkills.loadSkillsFromDir({ dir: join(root, "skills"), source: "test" });
assert.deepEqual(discovered.diagnostics, []);
assert.deepEqual(discovered.skills.map((s) => s.name), ["plan-execute"]);

const nativeRoot = realpathSync(join(dependencyRoot, "pi-subagents"));
const requireNative = createRequire(join(nativeRoot, "package.json"));
const jiti = requireNative("jiti").createJiti(import.meta.url, { moduleCache: false });
// pi-subagents >= 0.70.1 publishes compiled .js only, so resolve extensionless.
const native = (path) => jiti.import(join(nativeRoot, path));
const outputs = await native("src/runs/shared/single-output");
const acceptance = await native("src/runs/shared/acceptance");
const scripts = await native("src/workflows/scripted-workflow");
const workflowExecutor = await native("src/runs/foreground/subagent-executor");
const controlRuntime = await native("src/runs/shared/subagent-control");
assert.equal(scripts.validateWorkflowScript("const input = {};\n" + workflowSource).ok, true);

const runWorkflow = new (Object.getPrototypeOf(async function () {}).constructor)("input", "runs", workflowSource);
const temp = realpathSync(mkdtempSync(join(tmpdir(), "pi-playbook-")));
const runtimePackageRoot = join(temp, "runtime/.pi/agent/packages/pi-plan-execute");
mkdirSync(dirname(runtimePackageRoot), { recursive: true });
symlinkSync(sourcePackageRoot, runtimePackageRoot, "dir");
const cwd = join(temp, "project 'quoted'");
const worktreePath = join(temp, "worktree 'quoted'");
mkdirSync(cwd);
mkdirSync(worktreePath);
const host = hostname();
const previousCwd = process.cwd();
process.chdir(cwd);
let cases = 0;
let counter = 0;
const sha = (text) => createHash("sha256").update(text).digest("hex");
const substitute = (text, vars) => Object.entries(vars).reduce((acc, [key, value]) => acc.replaceAll(`{{${key}}}`, value), text);
const requirementsText = substitute(corpus.requirements, { PROJECT: cwd });
const requirementsHash = sha(requirementsText);
const vars = { PROJECT: cwd, HOST: host, REQUIREMENTS_HASH: requirementsHash };
const planText = substitute(corpus.plan, vars);
const applyCase = (template, replace) => replace.reduce((acc, [from, to]) => { assert(acc.includes(from), `corpus target missing: ${from}`); return acc.replaceAll(from, to); }, template);
const parsedRequirements = validateRequirements(requirementsText).requirements;

function cli(args, { expected = 0, checkerPath = checker, dir = cwd } = {}) {
  const result = spawnSync(process.execPath, [checkerPath, ...args], { encoding: "utf8", cwd: dir });
  assert.equal(result.status, expected, `${args.join(" ")}: ${result.stdout}${result.stderr}`);
  return expected === 0 ? JSON.parse(result.stdout) : result.stderr;
}
function makeTask(label, { confirm = true, plan = planText, requirements = requirementsText } = {}) {
  const taskDir = join(temp, `task-${label}-${counter++}`);
  mkdirSync(taskDir);
  writeFileSync(join(taskDir, "input.json"), JSON.stringify({ projectRoot: cwd, worktreePath, request: "Implement the export feature", context: "No model/Web/native dispatch; approved scope only" }));
  if (requirements !== null) writeFileSync(join(taskDir, "REQUIREMENTS.md"), requirements);
  if (confirm) cli(["confirm", taskDir]);
  if (plan !== null) writeFileSync(join(taskDir, "PLAN.md"), plan);
  return taskDir;
}
function freeze(taskDir) {
  const frozen = cli(["plan", taskDir]);
  writeFileSync(join(taskDir, "plan-check.json"), JSON.stringify(frozen));
  return frozen;
}

try {
  // Shared corpus: the same cases the ChatGPT adapter's Python validator must satisfy.
  for (const item of corpus.requirementCases) {
    const text = substitute(applyCase(corpus.requirements, item.replace), { PROJECT: cwd });
    if (item.error) assert.throws(() => validateRequirements(text), (error) => error.message.includes(item.error), item.name);
    else validateRequirements(text);
    cases++;
  }
  for (const item of corpus.planCases) {
    const text = substitute(applyCase(corpus.plan, item.replace), vars);
    if (item.error) assert.throws(() => validatePlan(text, parsedRequirements, requirementsHash), (error) => error.message.includes(item.error), item.name);
    else {
      const result = validatePlan(text, parsedRequirements, requirementsHash);
      if (item.name === "baseline") assert.deepEqual(result.orchestration, corpus.orchestration);
    }
    cases++;
  }
  assert.deepEqual(corpus.orchestration.waves, [["A1"], ["A2", "A3"], ["A4"]]);
  assert.equal(corpus.orchestration.agents.A4.gated, true);
  assert.equal(corpus.orchestration.agents.A1.gated, false);

  // Requirements → confirmation → plan chain through the real CLI.
  const chain = makeTask("chain", { confirm: false, plan: null });
  const drafted = cli(["requirements", chain]);
  assert.deepEqual(Object.keys(drafted), ["ready", "status", "hash", "requirementsPath", "unverifiable"]);
  assert.equal(drafted.ready, true);
  assert.equal(drafted.hash, requirementsHash);
  assert.match(cli(["plan", chain, "0".repeat(64)], { expected: 1 }), /requirements-confirmation\.json is missing|PLAN\.md is missing/);
  const confirmed = cli(["confirm", chain]);
  assert.equal(confirmed.hash, requirementsHash);
  assert.match(cli(["confirm", chain], { expected: 1 }), /EEXIST|file already exists/);
  writeFileSync(join(chain, "PLAN.md"), planText);
  const checked = cli(["plan", chain]);
  assert.deepEqual(Object.keys(checked), ["ready", "status", "hash", "planPath"]);
  assert.equal(checked.ready, true);
  assert.equal(checked.hash, sha(planText));
  assert.equal(checkPlan(chain).result.planPath, join(chain, "PLAN.md"));
  assert.equal(cli(["plan", chain], { checkerPath: join(runtimePackageRoot, "skills/plan-execute/check-plan.mjs") }).planPath, checked.planPath);
  assert.equal(cli(["plan", chain, checked.hash]).ready, true);
  cases += 5;

  // Blocked requirements are valid documents but cannot be confirmed or planned.
  const blockedRequirements = substitute(applyCase(corpus.requirements, corpus.requirementCases.find((item) => item.name === "blocked-with-question").replace), { PROJECT: cwd });
  const blockedDir = makeTask("blocked-requirements", { confirm: false, plan: null, requirements: blockedRequirements });
  const blockedCheck = cli(["requirements", blockedDir]);
  assert.equal(blockedCheck.ready, false);
  assert.equal(blockedCheck.status, "blocked");
  assert.match(cli(["requirements", blockedDir, blockedCheck.hash], { expected: 1 }), /blocked/);
  assert.match(cli(["confirm", blockedDir], { expected: 1 }), /blocked/);
  assert.throws(() => checkRequirements(blockedDir, blockedCheck.hash), /blocked/);
  cases += 4;

  // Confirmation binds the exact requirements bytes; drift and wrong context are rejected.
  const drift = makeTask("requirements-drift");
  writeFileSync(join(drift, "REQUIREMENTS.md"), requirementsText.replace("新增导出接口", "新增导出接口（已改）"));
  assert.match(cli(["plan", drift], { expected: 1 }), /Requirements changed after confirmation/);
  const planDrift = makeTask("plan-drift");
  const frozen = cli(["plan", planDrift]);
  writeFileSync(join(planDrift, "PLAN.md"), planText.replace("解耦后可并行实现", "已被篡改"));
  assert.match(cli(["plan", planDrift, frozen.hash], { expected: 1 }), /changed after verification/);
  assert.match(cli(["requirements", chain, "0".repeat(64)], { expected: 1 }), /changed after verification/);
  for (const [label, requirements, plan, message] of [
    ["requirements-project", requirementsText.replace(cwd, temp), planText, /REQUIREMENTS\.md project_root does not match/],
    ["plan-project", requirementsText, planText.replace(`project_root: ${JSON.stringify(cwd)}`, `project_root: ${JSON.stringify(temp)}`), /PLAN\.md project_root does not match/],
    ["plan-investigation-host", requirementsText, planText.replace(`investigation_host: ${JSON.stringify(host)}`, 'investigation_host: "wrong-host"'), /investigation_host does not match/],
    ["plan-execution-host", requirementsText, planText.replace(`execution_host: ${JSON.stringify(host)}`, 'execution_host: "wrong-host"'), /execution_host does not match/],
  ]) {
    const dir = makeTask(label, { requirements, plan, confirm: label !== "requirements-project" });
    assert.match(cli(label === "requirements-project" ? ["requirements", dir] : ["plan", dir], { expected: 1 }), message);
  }
  const wrongCwd = makeTask("wrong-cwd");
  assert.match(cli(["plan", wrongCwd], { expected: 1, dir: temp }), /does not match/);
  assert.match(cli(["frobnicate", wrongCwd], { expected: 1 }), /Usage/);
  cases += 9;

  // Orchestration is derived from the frozen plan only.
  const orch = makeTask("orchestrate");
  assert.match(cli(["orchestrate", orch], { expected: 1 }), /plan-check\.json is missing/);
  const frozenPlan = freeze(orch);
  const orchestration = cli(["orchestrate", orch]);
  assert.equal(orchestration.planHash, frozenPlan.hash);
  assert.equal(orchestration.requirementsHash, requirementsHash);
  assert.deepEqual(orchestration.waves, corpus.orchestration.waves);
  assert.deepEqual(orchestration.agents, corpus.orchestration.agents);
  writeFileSync(join(orch, "PLAN.md"), planText.replace("解耦后可并行实现", "已被篡改"));
  assert.match(cli(["orchestrate", orch], { expected: 1 }), /changed after verification/);
  cases += 2;

  // Both lightweight shapes use the same frozen schema, not a parallel plan format.
  for (const item of corpus.lightPlans) {
    const text = substitute(item.plan, vars);
    const o = validatePlan(text, parsedRequirements, requirementsHash).orchestration;
    assert.deepEqual(o.waves, item.waves);
    assert.equal(o.integration.required, item.integration);
    assert.equal(Object.keys(o.agents).length, item.waves.flat().length);
    for (const agent of Object.values(o.agents)) {
      assert.match(agent.brief, /验收标准: T[0-9]+ 的完成条件与检查/);
      assert.equal(agent.tasks.length, 1);
    }
    cases++;
  }

  // Independent verification table.
  const verification = (rows) => `# 验收报告\n## 逐条验收\n| 编号 | 结论 | 证据 |\n|---|---|---|\n${rows.map((row) => `| ${row.join(" | ")} |`).join("\n")}\n## 备注\n其他说明可以写在这里。\n`;
  const allPass = [["R1", "通过", "curl 返回 200"], ["R2", "通过", "csv 行数一致"], ["R3", "通过", "进度显示"], ["R4", "通过", "行数一致"]];
  assert.deepEqual(validateVerification(verification(allPass), parsedRequirements), { complete: true, status: "all-required-passed", failed: [], blocking: [], declared: [] });
  assert.deepEqual(validateVerification(verification(allPass.map((row) => (row[0] === "R3" ? ["R3", "无法验证", "无界面环境"] : row))), parsedRequirements), { complete: true, status: "all-required-passed", failed: ["R3"], blocking: [], declared: [] });
  assert.deepEqual(validateVerification(verification(allPass.map((row) => (row[0] === "R4" ? ["R4", "未通过", "行数少一行"] : row))), parsedRequirements), { complete: true, status: "has-failures", failed: ["R4"], blocking: ["R4"], declared: [] });
  for (const [rows, message] of [
    [allPass.slice(1), /missing requirement R1/],
    [[...allPass, ["R1", "通过", "重复"]], /Duplicate verification row/],
    [[...allPass, ["R9", "通过", "未知"]], /unknown requirement R9/],
    [allPass.map((row) => (row[0] === "R2" ? ["R2", "基本通过", "x"] : row)), /invalid 结论/],
    [allPass.map((row) => (row[0] === "R2" ? ["R2", "通过", ""] : row)), /empty 证据/],
  ]) assert.throws(() => validateVerification(verification(rows), parsedRequirements), message);
  assert.throws(() => validateVerification("# 报告\n整体通过", parsedRequirements), /needs a 逐条验收 section/);
  assert.throws(() => validateVerification("## 逐条验收\n整体通过\n", parsedRequirements), /only a table/);
  const verifyDir = makeTask("verify");
  assert.match(cli(["verify", verifyDir], { expected: 1 }), /verification\.md is missing/);
  writeFileSync(join(verifyDir, "verification.md"), verification(allPass));
  const verified = cli(["verify", verifyDir]);
  assert.equal(verified.status, "all-required-passed");
  assert.equal(verified.verificationPath, join(verifyDir, "verification.md"));
  cases += 10;

  // Requirements the planner could not evidence inside the authorization are surfaced; amendments bind to the frozen requirements.
  {
    const proposalText = requirementsText.replace("- 现有数据库可写", "- 现有数据库可写\n- 无法取证：R4 缺少生产库访问授权\n- 无法取证：R4 重复行只计一次\n- 无法取证：R2缺少导出权限\n- 无法取证：R3a 不是编号\n- 无法取证：R9 不存在的编号");
    assert.notEqual(proposalText, requirementsText);
    const dir = makeTask("amend", { confirm: false, plan: null, requirements: proposalText });
    assert.deepEqual(cli(["requirements", dir]).unverifiable, ["R2", "R4"]);
    assert.deepEqual(cli(["requirements", chain]).unverifiable, []);
    assert.match(cli(["amend", dir, "R4", "unverifiable", "无生产库访问授权"], { expected: 1 }), /requirements-confirmation\.json is missing/);
    cli(["confirm", dir]);
    for (const [args, message] of [
      [["R9", "unverifiable", "x"], /Unknown requirement R9/],
      [["R4", "waive", "x"], /kind must be unverifiable or acceptance/],
      [["R4", "unverifiable", "  "], /text must not be empty/],
    ]) assert.match(cli(["amend", dir, ...args], { expected: 1 }), message);
    assert.match(cli(["amend", dir, "R4"], { expected: 1 }), /Usage/);
    assert.equal(cli(["amend", dir, "R4", "unverifiable", "无生产库访问授权"]).count, 1);
    assert.equal(cli(["amend", dir, "R2", "acceptance", "reports/export.csv 存在即可"]).count, 2);
    assert.equal(cli(["amend", dir, "R4", "unverifiable", "仍无授权"]).count, 2);
    const amendmentsFile = join(dir, "requirements-amendments.json");
    const stored = JSON.parse(readFileSync(amendmentsFile, "utf8"));
    assert.deepEqual(Object.keys(stored), ["schema", "requirements_hash", "items"]);
    assert.equal(stored.requirements_hash, sha(proposalText));
    assert.deepEqual(stored.items.map(({ id, kind, text }) => [id, kind, text]), [["R2", "acceptance", "reports/export.csv 存在即可"], ["R4", "unverifiable", "仍无授权"]]);
    assert.deepEqual(loadAmendments(dir), stored.items);

    // A declared requirement stays non-blocking only while its verdict is 无法验证.
    const rowsWith = (row) => allPass.map((item) => (item[0] === row[0] ? row : item));
    writeFileSync(join(dir, "verification.md"), verification(rowsWith(["R4", "无法验证", "无生产库"])));
    const declared = cli(["verify", dir]);
    assert.deepEqual([declared.status, declared.failed, declared.blocking, declared.declared], ["required-passed-except-declared", ["R4"], [], ["R4"]]);
    writeFileSync(join(dir, "verification.md"), verification(rowsWith(["R4", "未通过", "行数不一致"])));
    const failing = cli(["verify", dir]);
    assert.deepEqual([failing.status, failing.blocking, failing.declared], ["has-failures", ["R4"], []]);
    const timestamp = new Date().toISOString();
    const amended = [{ id: "R3", kind: "unverifiable", text: "x", confirmed_at: timestamp }, { id: "R4", kind: "acceptance", text: "y", confirmed_at: timestamp }];
    assert.deepEqual(validateVerification(verification(allPass.map((row) => (row[0] === "R3" || row[0] === "R4" ? [row[0], "无法验证", "无"] : row))), parsedRequirements, amended), { complete: true, status: "has-failures", failed: ["R3", "R4"], blocking: ["R4"], declared: [] });

    // Amendments that drift from the frozen requirements or the canonical shape are rejected.
    const tampered = (mutate) => {
      const copy = JSON.parse(JSON.stringify(stored));
      mutate(copy);
      writeFileSync(amendmentsFile, JSON.stringify(copy));
      return cli(["verify", dir], { expected: 1 });
    };
    assert.match(tampered((value) => { value.requirements_hash = "0".repeat(64); }), /Requirements changed after amendment/);
    assert.match(tampered((value) => { value.items[0].id = "R9"; }), /unknown requirement R9/);
    assert.match(tampered((value) => { value.items[0].extra = 1; }), /fields are not canonical/);
    assert.match(tampered((value) => { value.items.push({ ...value.items[0] }); }), /Duplicate amendment/);
    assert.match(tampered((value) => { value.items[0].kind = "waive"; }), /invalid kind/);
    assert.match(tampered((value) => { value.schema = 2; }), /Unsupported requirements-amendments\.json schema/);
    writeFileSync(amendmentsFile, JSON.stringify(stored, null, 2) + "\n");

    // launch.mjs embeds the amendments in later runners and leaves runners without amendments untouched.
    const amendedRunner = readFileSync(buildRunner("plan", dir).workflowPath, "utf8");
    assert.equal(scripts.validateWorkflowScript(amendedRunner).ok, true);
    assert.match(amendedRunner, /"amendments":\[\{"id":"R2","kind":"acceptance"/);
    assert.doesNotMatch(readFileSync(buildRunner("plan", makeTask("no-amendments", { plan: null })).workflowPath, "utf8"), /"amendments"/);
    const frozenExec = makeTask("amend-exec");
    freeze(frozenExec);
    cli(["amend", frozenExec, "R4", "unverifiable", "无生产库访问授权"]);
    const execRunner = readFileSync(buildRunner("execute", frozenExec, { completed: ["A1"], confirmed: ["A4"] }).workflowPath, "utf8");
    assert.equal(scripts.validateWorkflowScript(execRunner).ok, true);
    assert.match(execRunner, /"amendments":\[\{"id":"R4","kind":"unverifiable"[^\n]*"completed":\["A1"\],"confirmed":\["A4"\]/);
    cases += 5;
  }

  // Light lane: confirmed requirements are the work order for one implementer; no playbook exists.
  {
    const dir = makeTask("light", { plan: null });
    const admitted = cli(["light", dir]);
    assert.deepEqual(Object.keys(admitted), ["ready", "status", "hash", "requirementsPath"]);
    assert.equal(admitted.hash, requirementsHash);
    assert.match(cli(["light", dir, "0".repeat(64)], { expected: 1 }), /changed after verification/);
    assert.match(cli(["light", makeTask("light-unconfirmed", { confirm: false, plan: null })], { expected: 1 }), /requirements-confirmation\.json is missing/);
    assert.match(cli(["light", makeTask("light-blocked", { confirm: false, plan: null, requirements: blockedRequirements })], { expected: 1 }), /blocked/);
    assert.throws(() => buildRunner("plan", dir, { light: true }), /--light applies to the execute phase only/);
    assert.throws(() => buildRunner("execute", dir), /PLAN\.md is missing|plan-check\.json is missing/);
    const orchestration = lightOrchestration(dir);
    assert.deepEqual([orchestration.lane, orchestration.waves, orchestration.integration.required, orchestration.requirementsHash], ["light", [["A1"]], false, requirementsHash]);
    assert.deepEqual(Object.keys(orchestration.agents), ["A1"]);
    for (const { id } of parsedRequirements) assert(orchestration.agents.A1.brief.includes(id), `light brief lacks ${id}`);
    const runner = buildRunner("execute", dir, { light: true, completed: ["A1"] });
    assert.equal(runner.lane, "light");
    const source = readFileSync(runner.workflowPath, "utf8");
    assert.equal(scripts.validateWorkflowScript(source).ok, true);
    assert.match(source, /"lane":"light"/);
    const launcher = join(root, "skills/plan-execute/launch.mjs");
    const spawned = spawnSync(process.execPath, [launcher, "execute", dir, "--light", "--completed", "A1"], { cwd, encoding: "utf8" });
    assert.equal(spawned.status, 0, spawned.stderr);
    assert.equal(JSON.parse(spawned.stdout).lane, "light");
    assert.match(spawnSync(process.execPath, [launcher, "execute", dir, "--bogus"], { cwd, encoding: "utf8" }).stderr, /Usage/);
    writeFileSync(join(dir, "PLAN.md"), planText);
    assert.throws(() => buildRunner("execute", dir, { light: true }), /PLAN\.md exists; use the full lane/);
    assert.match(cli(["light", dir], { expected: 1 }), /PLAN\.md exists/);
    cases += 4;
  }

  // launch.mjs builds one self-contained runner per phase and refuses unsafe states.
  const missingWorktreeDir = join(temp, `task-missing-worktree-${counter++}`);
  mkdirSync(missingWorktreeDir);
  writeFileSync(join(missingWorktreeDir, "input.json"), JSON.stringify({ projectRoot: cwd, request: "Implement the export feature", context: "No model/Web/native dispatch" }));
  assert.throws(() => buildRunner("execute", missingWorktreeDir), /worktreePath before execute/);

  const launchDir = makeTask("launch", { confirm: false, plan: null, requirements: null });
  const requirementsRunner = buildRunner("requirements", launchDir);
  assert.equal(requirementsRunner.workflowPath, join(launchDir, "runner.requirements.js"));
  const runnerSource = readFileSync(requirementsRunner.workflowPath, "utf8");
  assert.equal(sha(runnerSource), requirementsRunner.sha256);
  assert.equal(scripts.validateWorkflowScript(runnerSource).ok, true);
  assert.match(runnerSource, new RegExp(`^const input = {"phase":"requirements","projectRoot":${JSON.stringify(cwd).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},"worktreePath":${JSON.stringify(worktreePath).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  writeFileSync(join(launchDir, "REQUIREMENTS.md"), requirementsText);
  assert.throws(() => buildRunner("requirements", launchDir), /already exists/);
  assert.throws(() => buildRunner("plan", launchDir), /requirements-confirmation\.json is missing/);
  cli(["confirm", launchDir]);
  const planRunner = buildRunner("plan", launchDir);
  assert.equal(scripts.validateWorkflowScript(readFileSync(planRunner.workflowPath, "utf8")).ok, true);
  assert.throws(() => buildRunner("execute", launchDir), /PLAN\.md is missing|plan-check\.json is missing/);
  writeFileSync(join(launchDir, "PLAN.md"), planText);
  assert.throws(() => buildRunner("plan", launchDir), /already exists/);
  freeze(launchDir);
  const executeRunner = buildRunner("execute", launchDir, { completed: ["A1"], confirmed: ["A4"] });
  const executeSource = readFileSync(executeRunner.workflowPath, "utf8");
  assert.equal(scripts.validateWorkflowScript(executeSource).ok, true);
  assert.match(executeSource, /"completed":\["A1"\],"confirmed":\["A4"\]/);
  assert.throws(() => buildRunner("deploy", launchDir), /phase must be/);
  const spawnedLaunch = spawnSync(process.execPath, [join(root, "skills/plan-execute/launch.mjs"), "execute", launchDir, "--completed", "A1,A2"], { cwd, encoding: "utf8" });
  assert.equal(spawnedLaunch.status, 0, spawnedLaunch.stderr);
  assert.equal(JSON.parse(spawnedLaunch.stdout).phase, "execute");
  cases += 4;

  // ---- Native workflow fixtures: planner/executor/verifier launches are simulated; no model runs. ----
  const providerAbortError = "OpenAI Responses stream ended before a terminal response event";
  const abortMessages = ({ progress = true, unresolved = false } = {}) => {
    const messages = [];
    if (progress) {
      const content = [{ type: "text", text: "useful progress" }];
      if (unresolved) content.push({ type: "toolCall", id: "pending-tool", name: "read", arguments: {} });
      messages.push({ role: "assistant", content, stopReason: "toolUse" });
      if (!unresolved) messages.push({ role: "toolResult", toolCallId: "pending-tool", isError: false, content: [{ type: "text", text: "read result" }] });
    }
    messages.push({ role: "assistant", content: [], stopReason: "error", errorMessage: providerAbortError });
    return messages;
  };
  const abortResult = (runId, options = {}) => ({
    ok: false, runId, error: providerAbortError, output: providerAbortError, ...(options.result ?? {}),
    results: [{ error: providerAbortError, messages: abortMessages(options), usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 1 }, ...(options.child ?? {}) }],
  });
  const reportText = (report) => "execution-returned\nacceptance: passed\nverification_status: live_observation_pending\n```acceptance-report\n" + JSON.stringify(report) + "\n```";
  const goodReport = { criteriaSatisfied: [], manualNotes: "fixture", validationOutput: ["checked"], residualRisks: ["no live observation"] };
  const overloadError = "CPA GPT API error (503): {\"message\":\"auth_unavailable: no auth available (providers=codex; last upstream error: server_is_overloaded)\"}";
  const startupError = "Async runner process 4242 exited with code 1 before writing a result. Marked run failed by stale-run reconciliation. Runner stderr tail: Error [ERR_MODULE_NOT_FOUND]: Cannot find module 'runner-peer-preload.mjs'";
  const failedChild = (runId, error, messages = [], extra = {}) => ({ ok: false, runId, error, output: error, ...extra, results: [{ error, messages }] });
  const progressMessages = [{ role: "assistant", content: [{ type: "text", text: "progress" }], stopReason: "toolUse" }, { role: "toolResult", toolCallId: "done", isError: false, content: [] }, { role: "assistant", content: [], stopReason: "error" }];
  const savedReport = (path, runId) => { writeFileSync(path, reportText(goodReport)); return { ok: true, runId, outputReference: path, results: [{ outputReference: { path }, acceptance: { status: "checked" } }] }; };

  function assertNativeLaunch(key, args, label) {
    assert.equal(args.agentScope, "user");
    for (const field of ["model", "provider", "thinking", "fallbackModels", "systemPrompt", "tools", "skill", "context", "outputSchema", "timeoutMs", "maxRuntimeMs", "worktree"])
      assert.equal(field in args, false, `${field} must stay in Agent/router/global runtime config`);
    assert.equal(args.label, label);
    assert.deepEqual(args.control, { enabled: true, notifyOn: ["active_long_running", "needs_attention"], notifyChannels: ["event", "async"] });
    assert.equal(args.cwd, worktreePath);
    assert.match(args.task, /projectRoot/);
    assert.match(args.task, /worktreePath/);
    const prepared = workflowExecutor.prepareWorkflowLaunchParams({}, args, "fixture-workflow", key);
    assert.equal(prepared.label, args.label);
    assert.deepEqual(prepared.control, args.control);
    assert.equal(prepared.timeoutMs, undefined);
    assert.equal(prepared.maxRuntimeMs, undefined);
    const globalControl = { enabled: true, needsAttentionAfterMs: 1200, activeNoticeAfterMs: 2400, failedToolAttemptsBeforeAttention: 5, notifyOn: ["needs_attention"], notifyChannels: ["async"] };
    const resolved = controlRuntime.resolveControlConfig(globalControl, prepared.control);
    assert.equal(resolved.needsAttentionAfterMs, 1200);
    assert.equal(resolved.activeNoticeAfterMs, 2400);
    assert.equal(resolved.failedToolAttemptsBeforeAttention, 5);
    assert.deepEqual(resolved.notifyOn, ["active_long_running", "needs_attention"]);
    assert.deepEqual(resolved.notifyChannels, ["event", "async"]);
    assert.equal(controlRuntime.deriveActivityState({ config: resolved, startedAt: 1000, lastActivityAt: 1000, turnCount: 1, now: 2201 }), "needs_attention");
    assert.equal(controlRuntime.deriveActivityState({ config: resolved, startedAt: 1000, lastActivityAt: 2200, turnCount: 1, now: 2201 }), undefined);
    for (const type of ["active_long_running", "needs_attention"])
      assert.equal(controlRuntime.shouldNotifyControlEvent(resolved, controlRuntime.buildControlEvent({ type, to: type, runId: `fixture-${key}`, agent: key })), true);
  }

  // Simulates the native seam for one child: writes its saved output, runs the planner/verifier gate or the native acceptance evaluator.
  async function simulateChild(taskDir, key, args, behaviour) {
    const output = args.output;
    if (args.gate !== undefined) {
      assert.equal(args.acceptance, false);
      writeFileSync(output, behaviour.content(key, args));
      const gate = spawnSync("/bin/sh", ["-c", args.gate], { cwd: temp, encoding: "utf8" });
      const passed = gate.status === 0;
      return { ok: passed, runId: `run-${key}`, outputReference: output, results: [{ outputReference: output, acceptance: { status: passed ? "verified" : "rejected", verifyRuns: [{ id: "gate", status: passed ? "passed" : "failed", stderr: gate.stderr }] } }], gateStderr: gate.stderr };
    }
    assert.equal(args.acceptance.level, "checked");
    const preflight = args.task.match(/先运行计划完整性检查（非零时停止，不改任何文件）：(.+)\n/)?.[1];
    assert(preflight, `${key} must run the integrity check first`);
    const integrity = spawnSync("/bin/sh", ["-c", preflight], { cwd: temp, encoding: "utf8" });
    assert.equal(integrity.status, 0, integrity.stderr);
    for (const term of ["acceptance-report", "criteriaSatisfied", "`id`、`status`、`evidence`", "不使用 `criterion` 字段", "manualNotes", "validationOutput", "residualRisks", "passed、failed、not-run"]) assert(args.task.includes(term), `${key} task lacks ${term}`);
    const text = reportText(goodReport);
    const policy = acceptance.resolveEffectiveAcceptance({ explicit: args.acceptance, agentName: args.agent, acceptanceRole: "writer", task: args.task, async: true, agentContract: args.agentContract });
    const ledger = await acceptance.evaluateAcceptance({ acceptance: policy, output: text, cwd: args.cwd ?? cwd, reportOptional: true, artifactsDir: taskDir, runId: `fixture-${key}` });
    const saved = outputs.resolveSingleOutput(output, text, outputs.captureSingleOutputSnapshot(output));
    const final = outputs.finalizeSingleOutput({ fullOutput: saved.fullOutput, outputPath: output, exitCode: 0, savedPath: saved.savedPath, saveError: saved.saveError });
    assert.equal(ledger.status, "checked");
    return { ok: true, runId: `run-${key}`, outputReference: final.savedPath, results: [{ acceptance: ledger, outputReference: final.outputReference }] };
  }

  const labelFor = (key) => (key === "planner" ? undefined : key === "integration" ? "Integrate" : key === "verification" ? "Verify independently" : "Execute " + key);
  // `script` maps a child key to a replacement result for fixtures that need failures or aborts.
  async function exercise(taskDir, inputExtra, behaviour = {}) {
    const calls = [];
    const input = { projectRoot: cwd, worktreePath, taskDir, checkPlanPath: checker, request: "Implement the export feature", context: "No model/Web/native dispatch", ...inputExtra };
    const verifierRows = behaviour.verifierRows ?? ((id) => `| ${id} | 通过 | 观察到预期结果 |`);
    const defaults = {
      content: (key, _args) => {
        if (key === "planner") return input.phase === "requirements" ? (behaviour.requirementsText ?? requirementsText) : (behaviour.planText ?? planText);
        return `## 逐条验收\n| 编号 | 结论 | 证据 |\n|---|---|---|\n${parsedRequirements.map(({ id }) => verifierRows(id)).join("\n")}\n`;
      },
    };
    const result = await runWorkflow(input, {
      all: async (items) => {
        calls.push(items.map((item) => item.key));
        return Promise.all(items.map(async ({ key, ...args }) => {
          if (args.resume !== undefined) {
            assert.equal(args.agent, undefined);
            assert.equal(args.agentScope, undefined);
            assert.equal(args.phase, "provider-abort-retry");
            assert.match(args.task, /retained session/);
            assert.match(args.label, /after provider abort/);
            if (behaviour.retried) behaviour.retried(key, args);
            return behaviour.script?.[key] ? behaviour.script[key](args) : simulateChild(taskDir, key.replace(/-retry-\d+$/, ""), { ...args, output: args.output, acceptance: { level: "checked" } }, { ...defaults, ...behaviour });
          }
          const base = key.replace(/-fresh$/, "");
          if (base !== key) assert(["planner", "verification"].includes(base), "only read-only roles restart");
          behaviour.launched?.(key, args);
          if (base === "planner") {
            assert.equal(args.agent, "custom-planner");
            if (input.phase === "plan") assert.match(args.task, /默认一个实现者/);
            if (input.phase === "requirements") assert.match(args.task, /无法取证：R#/);
          } else if (base === "verification") {
            assert.equal(args.agent, "custom-qa");
            assert.match(args.task, /已有结果索引/);
            assert.match(args.task, /缺证据、输入漂移或高风险项针对性复跑/);
          }
          else assert.equal(args.agent, "custom-executor");
          const label = base === "planner" ? (input.phase === "requirements" ? "Draft requirements" : "Draft playbook") : labelFor(base);
          assertNativeLaunch(base, args, label);
          if (behaviour.script?.[key]) return behaviour.script[key](args);
          return simulateChild(taskDir, base, args, { ...defaults, ...behaviour });
        }));
      },
    });
    return { result, calls };
  }
  const readState = (taskDir, name) => JSON.parse(readFileSync(join(taskDir, name), "utf8"));

  // Requirements phase: planner drafts, gate writes evidence, workflow stops for the user.
  {
    const dir = makeTask("wf-requirements", { confirm: false, plan: null, requirements: null });
    const { result, calls } = await exercise(dir, { phase: "requirements" });
    assert.deepEqual(calls, [["planner"]]);
    assert.equal(result.status, "requirements-drafted");
    assert.equal(readState(dir, "requirements-check.json").status, "ready");
    assert.equal(existsSync(join(dir, "PLAN.md")), false);
    const blockedText = substitute(applyCase(corpus.requirements, corpus.requirementCases.find((item) => item.name === "blocked-with-question").replace), { PROJECT: cwd });
    const dir2 = makeTask("wf-requirements-blocked", { confirm: false, plan: null, requirements: null });
    const blocked = await exercise(dir2, { phase: "requirements" }, { requirementsText: blockedText });
    assert.equal(blocked.result.status, "requirements-drafted");
    assert.equal(readState(dir2, "requirements-check.json").status, "blocked");
    const dir3 = makeTask("wf-requirements-invalid", { confirm: false, plan: null, requirements: null });
    const invalid = await exercise(dir3, { phase: "requirements" }, { requirementsText: requirementsText.replace("| 编号 | 需求描述 |", "| 编号 | 描述 |") });
    assert.equal(invalid.result.status, "blocked");
    cases += 3;
  }
  // Plan phase: requires the frozen confirmed requirements and a ready, bound playbook.
  {
    const dir = makeTask("wf-plan", { plan: null });
    const { result, calls } = await exercise(dir, { phase: "plan" });
    assert.deepEqual(calls, [["planner"]]);
    assert.equal(result.status, "plan-ready");
    assert.equal(readState(dir, "plan-check.json").hash, sha(planText));
    const wrongHost = await exercise(makeTask("wf-plan-host", { plan: null }), { phase: "plan" }, { planText: planText.replace(`execution_host: ${JSON.stringify(host)}`, 'execution_host: "wrong-host"') });
    assert.equal(wrongHost.result.status, "blocked");
    assert.match(wrongHost.result.result.gateStderr, /does not match/);
    assert.deepEqual(wrongHost.calls, [["planner"]]);
    assert.deepEqual([wrongHost.result.cause, wrongHost.result.retryable], ["task", false]);
    const blockedPlan = await exercise(makeTask("wf-plan-blocked", { plan: null }), { phase: "plan" }, { planText: planText.replace('status: "ready"', 'status: "blocked"') });
    assert.equal(blockedPlan.result.status, "blocked");
    const unbound = await exercise(makeTask("wf-plan-hash", { plan: null }), { phase: "plan" }, { planText: planText.replace(requirementsHash, "0".repeat(64)) });
    assert.equal(unbound.result.status, "blocked");
    assert.equal((await exercise(makeTask("wf-bad-phase", { plan: null }), { phase: "nonsense" })).result.status, "blocked");
    cases += 5;
  }

  // Execute phase: waves run in dependency order, parallel inside a wave, pause before irreversible work.
  {
    const dir = makeTask("wf-execute");
    freeze(dir);
    const o = cli(["orchestrate", dir]);
    const first = await exercise(dir, { phase: "execute", orchestration: o, completed: [], confirmed: [] });
    assert.deepEqual(first.calls, [["A1"], ["A2", "A3"]]);
    assert.equal(first.result.status, "awaiting-confirmation");
    assert.deepEqual(first.result.completed, ["A1", "A2", "A3"]);
    assert.equal(first.result.confirm.length, 1);
    assert.equal(first.result.confirm[0].agent, "A4");
    assert.match(first.result.confirm[0].tasks[0], /覆盖旧表且无法恢复/);
    for (const id of ["A1", "A2", "A3"]) assert.equal(existsSync(join(dir, `result.${id}.md`)), true);
    assert.equal(existsSync(join(dir, "result.A4.md")), false);
    assert.equal(existsSync(join(dir, "verification.md")), false);
    const second = await exercise(dir, { phase: "execute", orchestration: o, completed: first.result.completed, confirmed: ["A4"] });
    assert.deepEqual(second.calls, [["A4"], ["integration"], ["verification"]]);
    assert.equal(second.result.status, "execution-returned");
    assert.deepEqual(second.result.completed, ["A1", "A2", "A3", "A4", "integration", "verification"]);
    assert.equal(readState(dir, "verification-check.json").status, "all-required-passed");
    assert.equal(second.result.verificationReference, join(dir, "verification.md"));
    assert.equal(second.result.checkReference, join(dir, "verification-check.json"));
    cases += 2;

    // A failed agent stops later waves; completed siblings are kept for the relaunch.
    const failDir = makeTask("wf-execute-fail");
    freeze(failDir);
    const failing = await exercise(failDir, { phase: "execute", orchestration: cli(["orchestrate", failDir]), completed: [], confirmed: ["A4"] }, { script: { A2: async () => ({ ok: false, runId: "run-A2", error: "agent failed", results: [{ error: "agent failed" }] }) } });
    assert.deepEqual(failing.calls, [["A1"], ["A2", "A3"]]);
    assert.equal(failing.result.status, "blocked");
    assert.equal(failing.result.step, "agents");
    assert.deepEqual(failing.result.failed, ["A2"]);
    assert.deepEqual(failing.result.completed, ["A1", "A3"]);
    assert.deepEqual([failing.result.cause, failing.result.retryable], ["task", false]);

    // Bounded provider-abort recovery for a parallel agent keeps the retained session.
    const abortDir = makeTask("wf-execute-abort");
    freeze(abortDir);
    let attempts = 0;
    const recovered = await exercise(abortDir, { phase: "execute", orchestration: cli(["orchestrate", abortDir]), completed: ["A1"], confirmed: ["A4"] }, {
      script: { A2: async () => abortResult("run-A2"), "A2-retry-1": async (_args) => { attempts++; return abortResult("run-A2-retry-1"); }, "A2-retry-2": async () => {
        const output = join(abortDir, "result.A2.md");
        writeFileSync(output, reportText(goodReport));
        return { ok: true, runId: "run-A2-retry-2", outputReference: output, results: [{ outputReference: { path: output }, acceptance: { status: "checked" } }] };
      } },
    });
    assert.deepEqual(recovered.calls.slice(0, 4), [["A2", "A3"], ["A2-retry-1"], ["A2-retry-2"], ["A4"]]);
    assert.equal(recovered.result.recovery.A2.attempts, 2);
    assert.deepEqual(recovered.result.recovery.A2.runIds, ["run-A2", "run-A2-retry-1", "run-A2-retry-2"]);
    assert.equal(recovered.result.status, "execution-returned");
    cases += 3;

    // No safe retry for stop/timeout/budget/unresolved tool call/no progress, and a ceiling of three.
    for (const [label, options] of [
      ["stopped", { result: { stopped: true }, child: { stopped: true } }],
      ["timeout", { result: { timedOut: true }, child: { timedOut: true } }],
      ["budget", { result: { terminalOutcome: { state: "partial", reason: "budget_exhausted" } }, child: { toolBudgetBlocked: true } }],
    ]) {
      const refusal = await exercise(makeTask(`wf-refuse-${label}`, { plan: null }), { phase: "plan" }, { script: { planner: async () => abortResult(`planner-${label}`, options) } });
      assert.equal(refusal.result.status, "blocked");
      assert.deepEqual(refusal.calls, [["planner"]]);
      assert.deepEqual([refusal.result.cause, refusal.result.retryable], ["halted", false]);
      cases++;
    }
    // Without a resumable session a planner restarts once with a fresh run, then the same gate decides.
    for (const [label, options] of [["unresolved-tool", { unresolved: true }], ["no-progress", { progress: false }]]) {
      const restarted = await exercise(makeTask(`wf-restart-${label}`, { plan: null }), { phase: "plan" }, { script: { planner: async () => abortResult(`planner-${label}`, options) } });
      assert.deepEqual(restarted.calls, [["planner"], ["planner-fresh"]]);
      assert.equal(restarted.result.status, "plan-ready");
      assert.deepEqual([restarted.result.recovery.attempts, restarted.result.recovery.fresh], [0, 1]);
      cases++;
    }
    const exhausted = await exercise(makeTask("wf-exhausted", { plan: null }), { phase: "plan" }, { script: { planner: async () => abortResult("p0"), "planner-retry-1": async () => abortResult("p1"), "planner-retry-2": async () => abortResult("p2"), "planner-retry-3": async () => abortResult("p3"), "planner-fresh": async () => abortResult("p4", { unresolved: true }) } });
    assert.equal(exhausted.result.status, "blocked");
    assert.deepEqual(exhausted.calls, [["planner"], ["planner-retry-1"], ["planner-retry-2"], ["planner-retry-3"], ["planner-fresh"]]);
    assert.deepEqual([exhausted.result.recovery.attempts, exhausted.result.recovery.fresh], [3, 1]);
    assert.deepEqual([exhausted.result.cause, exhausted.result.retryable], ["transient", true]);
    cases++;

    // A recovered planner reruns the canonical gate command before continuing.
    const recoveredPlanner = await exercise(makeTask("wf-recovered-planner", { plan: null }), { phase: "plan" }, {
      script: { planner: async () => abortResult("p0"), "planner-retry-1": async (args) => {
        assert.match(args.task, /plan-check\.json/);
        return { ok: true, runId: "p1", outputReference: join(dirOf(args), "PLAN.md"), results: [{ outputReference: join(dirOf(args), "PLAN.md") }] };
      } },
      retried: () => {},
    });
    assert.equal(recoveredPlanner.result.status, "plan-ready");
    cases++;
  }
  function dirOf() { return join(temp, `task-wf-recovered-planner-${counter - 1}`); }

  // Lightweight execution dispatches only component authors plus one automatic verifier.
  for (const item of corpus.lightPlans) {
    const dir = makeTask(item.name, { plan: substitute(item.plan, vars) });
    freeze(dir);
    const run = await exercise(dir, { phase: "execute", orchestration: cli(["orchestrate", dir]), completed: [], confirmed: [] });
    assert.deepEqual(run.calls, [...item.waves, ["verification"]]);
    assert.equal(run.result.status, "execution-returned");
    assert.equal(existsSync(join(dir, "result.integration.md")), false);
    assert.equal(readState(dir, "verification-check.json").status, "all-required-passed");
    cases++;
  }

  // Integration is skipped when the playbook needs none; verification failure blocks the run.
  {
    const noIntegration = substitute(applyCase(corpus.plan, corpus.planCases.find((item) => item.name === "no-integration-needed").replace), vars);
    const dir = makeTask("wf-no-integration", { plan: noIntegration });
    freeze(dir);
    const o = cli(["orchestrate", dir]);
    assert.equal(o.integration.required, false);
    const run = await exercise(dir, { phase: "execute", orchestration: o, completed: [], confirmed: ["A4"] });
    assert.deepEqual(run.calls, [["A1"], ["A2", "A3"], ["A4"], ["verification"]]);
    assert.equal(run.result.status, "execution-returned");
    const incompleteDir = makeTask("wf-verify-incomplete");
    freeze(incompleteDir);
    const incomplete = await exercise(incompleteDir, { phase: "execute", orchestration: cli(["orchestrate", incompleteDir]), completed: ["A1", "A2", "A3", "A4", "integration"], confirmed: [] }, { verifierRows: (id) => (id === "R3" ? "" : `| ${id} | 通过 | 证据 |`) });
    assert.equal(incomplete.result.status, "blocked");
    assert.equal(incomplete.result.step, "verification");
    assert.match(incomplete.result.runs.verification.error ?? "", /^$|.*/);
    const failingVerdict = makeTask("wf-verify-failing");
    freeze(failingVerdict);
    const verdict = await exercise(failingVerdict, { phase: "execute", orchestration: cli(["orchestrate", failingVerdict]), completed: ["A1", "A2", "A3", "A4", "integration"], confirmed: [] }, { verifierRows: (id) => (id === "R4" ? "| R4 | 未通过 | 行数少一行 |" : `| ${id} | 通过 | 证据 |`) });
    assert.equal(verdict.result.status, "execution-returned");
    assert.equal(readState(failingVerdict, "verification-check.json").status, "has-failures");
    assert.deepEqual(readState(failingVerdict, "verification-check.json").blocking, ["R4"]);
    cases += 3;
  }

  // Light lane: one implementer straight from the requirements, then the independent verifier.
  {
    const dir = makeTask("wf-light", { plan: null });
    const tasks = {};
    const run = await exercise(dir, { phase: "execute", orchestration: lightOrchestration(dir), completed: [], confirmed: [] }, { launched: (key, args) => { tasks[key] = args.task; } });
    assert.deepEqual(run.calls, [["A1"], ["verification"]]);
    assert.equal(run.result.status, "execution-returned");
    assert.equal(run.result.lane, "light");
    assert.match(tasks.A1, /check-plan\.mjs' light /);
    assert.doesNotMatch(tasks.A1, /PLAN\.md/);
    assert.match(tasks.A1, /每条需求的验收标准就是完成条件/);
    assert.match(tasks.verification, /需求清单的验收标准/);
    for (const text of Object.values(tasks)) assert.doesNotMatch(text, /amendments/);
    assert.equal(existsSync(join(dir, "result.integration.md")), false);
    assert.equal(readState(dir, "verification-check.json").status, "all-required-passed");
    cases += 2;

    // Amendments reach the planner, implementers and verifier with their reading rule.
    const amendedDir = makeTask("wf-amended", { plan: null });
    cli(["amend", amendedDir, "R4", "unverifiable", "无生产库访问授权"]);
    const seen = {};
    const amendedRun = await exercise(amendedDir, { phase: "execute", orchestration: lightOrchestration(amendedDir), amendments: loadAmendments(amendedDir), completed: [], confirmed: [] }, { launched: (key, args) => { seen[key] = args.task; } });
    assert.equal(amendedRun.result.status, "execution-returned");
    for (const key of ["A1", "verification"]) {
      assert.match(seen[key], /amendments 是用户已确认的需求修订/);
      assert.match(seen[key], /"amendments":\[\{"id":"R4","kind":"unverifiable"/);
    }
    const planned = {};
    await exercise(makeTask("wf-amended-plan", { plan: null }), { phase: "plan", amendments: loadAmendments(amendedDir) }, { launched: (key, args) => { planned[key] = args.task; } });
    assert.match(planned.planner, /kind=unverifiable 时该需求按「无法验证」处理/);
    cases += 3;
  }

  // Failure classes: writers are never restarted by the workflow; the summary tells the parent whether a relaunch is safe.
  {
    const staged = (label) => {
      const dir = makeTask(label);
      freeze(dir);
      return { dir, orchestration: cli(["orchestrate", dir]) };
    };
    const base = { completed: [], confirmed: ["A4"] };
    const transient = staged("wf-cause-transient");
    const interruptedWave = await exercise(transient.dir, { phase: "execute", orchestration: transient.orchestration, ...base }, { script: { A2: async () => failedChild("run-A2", overloadError) } });
    assert.deepEqual(interruptedWave.calls, [["A1"], ["A2", "A3"]]);
    assert.deepEqual([interruptedWave.result.status, interruptedWave.result.step, interruptedWave.result.cause, interruptedWave.result.retryable], ["blocked", "agents", "transient", true]);
    assert.deepEqual([interruptedWave.result.failed, interruptedWave.result.completed], [["A2"], ["A1", "A3"]]);
    assert.deepEqual([interruptedWave.result.runs.A2.cause, interruptedWave.result.runs.A3.cause], ["transient", null]);

    const gatedAgent = staged("wf-cause-gated");
    const gatedRun = await exercise(gatedAgent.dir, { phase: "execute", orchestration: gatedAgent.orchestration, ...base }, { script: { A4: async () => failedChild("run-A4", overloadError) } });
    assert.deepEqual(gatedRun.calls, [["A1"], ["A2", "A3"], ["A4"]]);
    assert.deepEqual([gatedRun.result.failed, gatedRun.result.cause, gatedRun.result.retryable], [["A4"], "transient", false]);

    const mixed = staged("wf-cause-startup");
    const startup = await exercise(mixed.dir, { phase: "execute", orchestration: mixed.orchestration, ...base }, { script: { A2: async () => failedChild("run-A2", overloadError), A3: async () => failedChild("run-A3", startupError) } });
    assert.deepEqual([startup.result.cause, startup.result.retryable, startup.result.failed], ["runner-startup", false, ["A2", "A3"]]);

    const stopped = staged("wf-cause-halted");
    const halted = await exercise(stopped.dir, { phase: "execute", orchestration: stopped.orchestration, ...base }, { script: { A2: async () => failedChild("run-A2", overloadError, [], { stopped: true }) } });
    assert.deepEqual([halted.result.cause, halted.result.retryable], ["halted", false]);

    // Overload with progress resumes the retained session; the runtime marking a run not-resumable ends recovery.
    const resumable = staged("wf-cause-resume");
    const resumed = await exercise(resumable.dir, { phase: "execute", orchestration: resumable.orchestration, ...base }, { script: { A2: async () => failedChild("run-A2", overloadError, progressMessages), "A2-retry-1": async () => savedReport(join(resumable.dir, "result.A2.md"), "run-A2-retry-1") } });
    assert.deepEqual(resumed.calls.slice(0, 3), [["A1"], ["A2", "A3"], ["A2-retry-1"]]);
    assert.equal(resumed.result.recovery.A2.attempts, 1);
    assert.equal(resumed.result.status, "execution-returned");
    const unresumable = staged("wf-cause-not-resumable");
    const stuck = await exercise(unresumable.dir, { phase: "execute", orchestration: unresumable.orchestration, ...base }, { script: { A2: async () => failedChild("run-A2", overloadError, progressMessages, { resumability: { state: "not-resumable", reason: "no persisted session file" } }) } });
    assert.deepEqual(stuck.calls, [["A1"], ["A2", "A3"]]);
    assert.deepEqual([stuck.result.cause, stuck.result.retryable], ["transient", true]);
    cases += 6;
  }

  // Read-only roles restart once from the interrupted run's last draft; startup and task failures are not restarted.
  {
    const streamError = "stream disconnected before completion: stream closed before response.completed";
    const draftText = "# 草稿\n" + "架构细节。".repeat(500);
    const interruptedRun = (runId, draft) => failedChild(runId, streamError, [
      { role: "assistant", content: [{ type: "text", text: "读取完成" }, { type: "toolCall", id: "pending", name: "bash", arguments: { command: draft ? "cat > /tmp/PLAN.draft.md <<'EOF'\n" + draft : "ls" } }], stopReason: "toolUse" },
      { role: "assistant", content: [], stopReason: "error", errorMessage: streamError },
    ]);
    const launched = {};
    const capture = (key, args) => { launched[key] = args.task; };
    const withDraft = await exercise(makeTask("wf-fresh-draft", { plan: null }), { phase: "plan" }, { script: { planner: async () => interruptedRun("p0", draftText) }, launched: capture });
    assert.deepEqual(withDraft.calls, [["planner"], ["planner-fresh"]]);
    assert.equal(withDraft.result.status, "plan-ready");
    assert.deepEqual([withDraft.result.recovery.attempts, withDraft.result.recovery.fresh, withDraft.result.recovery.runIds], [0, 1, ["p0", "run-planner"]]);
    assert.match(launched["planner-fresh"], /# 续写/);
    assert(launched["planner-fresh"].startsWith(launched.planner), "the restart keeps the original task");
    assert(launched["planner-fresh"].includes(draftText.slice(0, 400)));

    const bare = await exercise(makeTask("wf-fresh-bare", { plan: null }), { phase: "plan" }, { script: { planner: async () => interruptedRun("p0") }, launched: capture });
    assert.equal(bare.result.status, "plan-ready");
    assert.match(launched["planner-fresh"], /没有可用的草稿/);
    await exercise(makeTask("wf-fresh-huge", { plan: null }), { phase: "plan" }, { script: { planner: async () => interruptedRun("p0", "x".repeat(150000)) }, launched: capture });
    assert(launched["planner-fresh"].length < launched.planner.length + 61000, "the draft lead is capped");

    const twice = await exercise(makeTask("wf-fresh-twice", { plan: null }), { phase: "plan" }, { script: { planner: async () => interruptedRun("p0", draftText), "planner-fresh": async () => interruptedRun("p1", draftText) } });
    assert.deepEqual(twice.calls, [["planner"], ["planner-fresh"]]);
    assert.deepEqual([twice.result.status, twice.result.cause, twice.result.retryable, twice.result.recovery.fresh], ["blocked", "transient", true, 1]);

    const unreachable = await exercise(makeTask("wf-planner-startup", { plan: null }), { phase: "plan" }, { script: { planner: async () => failedChild("p0", startupError) } });
    assert.deepEqual(unreachable.calls, [["planner"]]);
    assert.deepEqual([unreachable.result.status, unreachable.result.cause, unreachable.result.retryable], ["blocked", "runner-startup", false]);

    const verifying = makeTask("wf-verifier-fresh");
    freeze(verifying);
    const verifier = await exercise(verifying, { phase: "execute", orchestration: cli(["orchestrate", verifying]), completed: ["A1", "A2", "A3", "A4", "integration"], confirmed: [] }, { script: { verification: async () => interruptedRun("v0", draftText) } });
    assert.deepEqual(verifier.calls, [["verification"], ["verification-fresh"]]);
    assert.equal(verifier.result.status, "execution-returned");
    assert.equal(verifier.result.recovery.verification.fresh, 1);
    cases += 7;
  }

  // The real native workflow sandbox runs the generated runners: planner restart and the light lane.
  {
    const streamError = "stream disconnected before completion: stream closed before response.completed";
    const content = (key) => (key === "planner" ? planText : `## 逐条验收\n| 编号 | 结论 | 证据 |\n|---|---|---|\n${parsedRequirements.map(({ id }) => `| ${id} | 通过 | 观察到预期结果 |`).join("\n")}\n`);
    const sandbox = (runnerPath, launch) => scripts.runWorkflowScript({ script: readFileSync(runnerPath, "utf8"), launch, status: async () => { throw new Error("No polling expected"); }, timeoutMs: 20000 });

    const planDir = makeTask("native-fresh", { plan: null });
    const planKeys = [];
    const planned = await sandbox(buildRunner("plan", planDir).workflowPath, async (key, params) => {
      planKeys.push(key);
      if (key === "planner") {
        const messages = [{ role: "assistant", content: [{ type: "toolCall", id: "pending", name: "bash", arguments: { command: "cat > /tmp/PLAN.md <<'EOF'\n" + "草稿细节。".repeat(600) } }], stopReason: "toolUse" }, { role: "assistant", content: [], stopReason: "error", errorMessage: streamError }];
        return { key, ok: false, runId: "native-p0", output: streamError, error: streamError, artifactPaths: [], results: [{ error: streamError, messages }] };
      }
      assert.equal(key, "planner-fresh");
      assert.match(params.task, /# 续写[\s\S]*草稿细节。/);
      return simulateChild(planDir, "planner", params, { content });
    });
    assert.deepEqual(planKeys, ["planner", "planner-fresh"]);
    assert.equal(planned.value.status, "plan-ready");
    assert.equal(planned.value.recovery.fresh, 1);

    const lightDir = makeTask("native-light", { plan: null });
    const lightKeys = [];
    const lightRun = await sandbox(buildRunner("execute", lightDir, { light: true }).workflowPath, async (key, params) => {
      lightKeys.push(key);
      return simulateChild(lightDir, key, params, { content });
    });
    assert.deepEqual(lightKeys, ["A1", "verification"]);
    assert.deepEqual([lightRun.value.status, lightRun.value.lane], ["execution-returned", "light"]);
    assert.equal(readState(lightDir, "verification-check.json").status, "all-required-passed");
    cases += 2;
  }

  // Native acceptance parser/evaluator is the source of truth for the report schema.
  const nativePolicy = acceptance.resolveEffectiveAcceptance({
    explicit: { level: "checked", criteria: [{ id: "T1", must: "Native criterion is satisfied" }], evidence: ["manual-notes", "validation-output", "residual-risks"], review: { required: false } },
    agentName: "custom-executor", acceptanceRole: "writer", task: "Implement approved fixture", async: true, agentContract: { version: 1 },
  });
  async function nativeReport(report, expectedStatus, expectedError) {
    const parsed = acceptance.parseAcceptanceReport(reportText(report));
    if (expectedStatus === "checked") {
      assert.equal(parsed.error, undefined);
      assert.deepEqual(Object.keys(parsed.report.criteriaSatisfied[0]).sort(), ["evidence", "id", "status"]);
    } else {
      assert.equal(parsed.malformed, true);
      assert.match(parsed.error, expectedError);
    }
    const ledger = await acceptance.evaluateAcceptance({ acceptance: nativePolicy, output: reportText(report), cwd, reportOptional: false, artifactsDir: temp, runId: `native-${expectedStatus}` });
    assert.equal(ledger.status, expectedStatus);
  }
  const validNative = { criteriaSatisfied: [{ id: "T1", status: "satisfied", evidence: "Native parser accepted valid schema." }], manualNotes: "checked", validationOutput: ["checked"], residualRisks: ["no live observation"] };
  await nativeReport(validNative, "checked");
  await nativeReport({ ...validNative, criteriaSatisfied: [{ criterion: "T1", status: "satisfied", evidence: "x" }] }, "rejected", /criteriaSatisfied\[0\]\.criterion: unsupported acceptance criterion field/);
  await nativeReport({ ...validNative, criteriaSatisfied: [{ id: "T1", status: "satisfied" }] }, "rejected", /criteriaSatisfied\[0\]\.evidence: expected non-empty string; got missing/);
  cases += 3;

  console.log(`PASS: ${cases} playbook fixture cases; shared corpus, requirements→confirmation→playbook chain, orchestration waves, irreversible pause/resume, independent verification table, launch runners, requirement amendments, light lane, failure classes with read-only restarts (mock and real native sandbox), native loader/workflow/acceptance, child control/labels and bounded provider-abort recovery; no model calls or Agent launches`);
} finally {
  process.chdir(previousCwd);
  rmSync(temp, { recursive: true, force: true });
}
