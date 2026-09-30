import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { canonicalSignature, checkPlan, FRONTMATTER_KEYS, SECTION_HEADINGS, TASK_LABELS, validateCanonicalPlan } from "./skills/plan-execute/check-plan.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const sourcePackageRoot = realpathSync(root);
const syncRoot = realpathSync(process.env.PI_SYNC_ROOT || join(homedir(), "Sync/pi-state"));
const canonicalAgentRoot = realpathSync(join(syncRoot, "agent"));
const canonicalContractPath = realpathSync(join(canonicalAgentRoot, "PLAN-CONTRACT.md"));
assert.equal(realpathSync(join(sourcePackageRoot, "../..")), canonicalAgentRoot);
const checker = join(root, "skills/plan-execute/check-plan.mjs");
const workflowSource = readFileSync(join(root, "skills/plan-execute/workflow.js"), "utf8");
const skill = readFileSync(join(root, "skills/plan-execute/SKILL.md"), "utf8");
const contract = readFileSync(canonicalContractPath, "utf8");
const sharedFixtureText = readFileSync(join(canonicalAgentRoot, "PLAN-CONTRACT.fixture.md"), "utf8");
assert.deepEqual(JSON.parse(readFileSync(join(root, "package.json"))).pi, { skills: ["./skills"] });
assert.deepEqual(FRONTMATTER_KEYS, ["type", "schema", "id", "revision", "status", "tier", "project_root", "investigation_host", "execution_host", "execution_strategy", "execution_driver", "planned_child_count", "stage_count"]);
assert.deepEqual(SECTION_HEADINGS, ["Goal", "Scope", "Decisions", "Constraints", "Tasks", "Acceptance", "Risks", "Open Questions"]);
assert.deepEqual(TASK_LABELS, ["id", "title", "owner", "responsibility", "depends_on", "actions", "completion criterion", "acceptance", "expected evidence", "stop/escalation"]);
for (const heading of SECTION_HEADINGS) assert.match(contract, new RegExp(`## ${heading}`));
for (const term of ["PLAN.md", "JSON-literal", "canonical", "plan-receipt.json", "Open Questions", "model/provider/thinking/fallback", "PI_SYNC_ROOT", "realpath", "runtime alias"]) assert.match(contract + skill + workflowSource, new RegExp(term.replace(/[/.]/g, "\\$&"), "i"));
for (const term of ["PLAN.md", "S/M/L/P", "completion criterion", "acceptance", "expected evidence", "stop/escalation", "Open Questions", "not receipt"]) assert.match(workflowSource, new RegExp(term.replace(/[/.]/g, "\\$&"), "i"));
assert.doesNotMatch(workflowSource, /plan-receipt\.json.*output/i);
const sdkSkills = await import(pathToFileURL(realpathSync(join(homedir(), ".pi/agent/npm/node_modules/@earendil-works/pi-coding-agent/dist/core/skills.js"))).href);
const discoveredSkills = sdkSkills.loadSkillsFromDir({ dir: join(root, "skills"), source: "test" });
assert.deepEqual(discoveredSkills.diagnostics, []);
assert.deepEqual(discoveredSkills.skills.map((s) => s.name), ["plan-execute"]);
const nativeRoot = realpathSync(join(homedir(), ".pi/agent/npm/node_modules/pi-subagents"));
const requireNative = createRequire(join(nativeRoot, "package.json"));
const jiti = requireNative("jiti").createJiti(import.meta.url, { moduleCache: false });
const native = (path) => jiti.import(join(nativeRoot, path));
const outputs = await native("src/runs/shared/single-output.ts");
const acceptance = await native("src/runs/shared/acceptance.ts");
const scripts = await native("src/workflows/scripted-workflow.ts");
const agents = await native("src/agents/agents.ts");
assert.equal(scripts.validateWorkflowScript("const input = {};\n" + workflowSource).ok, true);

const runWorkflow = new (Object.getPrototypeOf(async function () {}).constructor)("input", "runs", workflowSource);
const temp = realpathSync(mkdtempSync(join(tmpdir(), "pi-canonical-plan-")));
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
let cases = 0;
const runtimePackageRoot = join(temp, "runtime/.pi/agent/packages/pi-plan-execute");
mkdirSync(dirname(runtimePackageRoot), { recursive: true });
symlinkSync(sourcePackageRoot, runtimePackageRoot, "dir");
assert.equal(realpathSync(runtimePackageRoot), sourcePackageRoot);
assert.equal(existsSync(join(runtimePackageRoot, "../../PLAN-CONTRACT.md")), false);
assert.equal(readFileSync(canonicalContractPath, "utf8"), contract);
const cwd = join(temp, "project 'quoted'");
mkdirSync(cwd);
const host = hostname();
const previousCwd = process.cwd();
process.chdir(cwd);

function planBody(tasks = ["T01"], openQuestions = "None") {
  return `# Canonical plan\n## Goal\nDeliver approved result.\n## Scope\nOnly approved project files and current execution host.\n## Decisions\nUse existing adapter and native runtime; no new dependency.\n## Constraints\nSingle writer; stop on WIP drift, authority failure or unapproved side effect.\n## Tasks\n${tasks.map((id, index) => `### Task ${id} — ${index ? "Validate result" : "Implement result"}\n- id: ${id}\n- title: ${index ? "Validate result" : "Implement result"}\n- owner: custom-executor\n- responsibility: ${index ? "Run declared checks without widening scope" : "Implement approved files only"}\n- depends_on: ${index ? "[T01]" : "[]"}\n- actions: ${index ? "Run local no-model checks" : "Edit approved source and documentation"}\n- completion criterion: ${index ? "All declared checks return zero" : "Approved implementation is present"}\n- acceptance: ${index ? "Validation output matches Plan" : "Changed files stay inside scope"}\n- expected evidence: command output and changed-file hash\n- stop/escalation: Stop on drift or failure and contact parent`).join("\n")}\n## Acceptance\n- Every Task criterion passes and final integration evidence is recorded.\n## Risks\nLive model/Web/reload observations remain outside this no-model fixture.\n## Open Questions\n${openQuestions}\n`;
}
function canonicalPlan({ id = "fixture-plan", revision = 1, status = "ready", tier = "S", strategy = "single-agent", driver = "direct", children = 1, stages = 1, body = planBody() } = {}) {
  const meta = {
    type: "pi-plan", schema: 1, id, revision, status, tier,
    project_root: cwd, investigation_host: host, execution_host: host,
    execution_strategy: strategy, execution_driver: driver,
    planned_child_count: children, stage_count: stages,
  };
  return "---\n" + FRONTMATTER_KEYS.map((key) => `${key}: ${JSON.stringify(meta[key])}`).join("\n") + "\n---\n" + body;
}
function sharedPlan() {
  return sharedFixtureText.replaceAll('"/canonical/project"', JSON.stringify(cwd)).replaceAll('"investigation-host"', JSON.stringify(host)).replaceAll('"execution-host"', JSON.stringify(host));
}
function makeTask(label, options = {}) {
  const taskDir = join(temp, `task-${label}-${cases++}`);
  mkdirSync(taskDir);
  const plan = canonicalPlan(options);
  writeFileSync(join(taskDir, "PLAN.md"), plan);
  return { taskDir, plan };
}
function cliCheck(taskDir, expected = 0) {
  const result = spawnSync(process.execPath, [checker, taskDir], { encoding: "utf8" });
  assert.equal(result.status, expected, `${result.stdout}${result.stderr}`);
  return expected === 0 ? JSON.parse(result.stdout) : result.stderr;
}

try {
  // Canonical S/M plans are created by the planner output seam and read by the checker.
  for (const [label, options] of [["s", { body: sharedPlan() }], ["m", { tier: "M", body: planBody(["T01", "T02"]), strategy: "single-agent", driver: "direct" }]]) {
    const task = makeTask(label, options);
    const parsed = validateCanonicalPlan(task.plan, { adapter: "pi" });
    assert.equal(parsed.meta.status, "ready");
    const checked = checkPlan(task.taskDir);
    assert.deepEqual(Object.keys(checked), ["ready", "status", "hash", "planPath"]);
    assert.equal(checked.ready, true);
    assert.equal(checked.status, "ready");
    assert.equal(checked.planPath, join(task.taskDir, "PLAN.md"));
    assert.equal(checked.hash, parsedHash(task.plan));
    assert.equal(cliCheck(task.taskDir).planPath, checked.planPath);
  }

  // Same structural signature fixture is shared with ChatGPT test_handoff.mjs.
  const expectedSignature = JSON.stringify({ frontmatterKeys: FRONTMATTER_KEYS, sections: SECTION_HEADINGS, taskLabels: [{ kind: "Task", labels: TASK_LABELS }] });
  assert.equal(canonicalSignature(sharedPlan()), expectedSignature);

  // Pi L/P ready plans are rejected; blocked L/P plans never reach executor.
  for (const [tier, strategy, children, stages] of [["L", "staged", 1, 2], ["P", "parallel-lanes", 2, 1]]) {
    const ready = makeTask(`pi-${tier}-ready`, { tier, strategy, driver: "workflow", children, stages });
    assert.throws(() => checkPlan(ready.taskDir), /Pi cannot execute ready L\/P/);
    const blocked = makeTask(`pi-${tier}-blocked`, { tier, strategy, driver: "workflow", status: "blocked", children, stages, body: planBody([], "Resolve supported runtime topology") });
    const checked = checkPlan(blocked.taskDir);
    assert.equal(checked.ready, false);
    assert.equal(checked.status, "blocked");
    assert.throws(() => checkPlan(blocked.taskDir, checked.hash), /blocked/);
  }

  // Legacy receipt is read-only fallback only when PLAN.md is absent.
  const legacyDir = join(temp, `legacy-${cases++}`); mkdirSync(legacyDir);
  const legacyPlan = planBody();
  writeFileSync(join(legacyDir, "plan-receipt.json"), JSON.stringify({ verdict: "ready", summary: "legacy fixture", plan: legacyPlan }));
  const legacy = checkPlan(legacyDir);
  assert.equal(legacy.ready, true);
  assert.equal(legacy.status, "ready");
  assert.equal(legacy.planPath, join(legacyDir, "plan-receipt.json"));
  assert.deepEqual(Object.keys(legacy), ["ready", "status", "hash", "planPath"]);
  // Canonical wins when both exist; canonical failure never falls back to a valid receipt.
  const priority = makeTask("priority");
  writeFileSync(join(priority.taskDir, "plan-receipt.json"), JSON.stringify({ verdict: "blocked", summary: "legacy must not win", plan: "" }));
  assert.equal(checkPlan(priority.taskDir).planPath, join(priority.taskDir, "PLAN.md"));
  writeFileSync(join(priority.taskDir, "PLAN.md"), "---\ntype: \"pi-plan\"\n---\ninvalid canonical");
  assert.throws(() => checkPlan(priority.taskDir), /frontmatter|canonical|PLAN/);

  // Ready admission rejects section/task/open-question/adapter violations.
  const invalids = [
    ["missing-section", canonicalPlan().replace("## Risks\n", "")],
    ["empty-tasks", canonicalPlan().replace(/## Tasks[\s\S]*?## Acceptance/, "## Tasks\n\n## Acceptance")],
    ["empty-acceptance", canonicalPlan().replace("## Acceptance\n- Every Task criterion passes and final integration evidence is recorded.\n", "## Acceptance\n")],
    ["open-question", canonicalPlan({ body: planBody(["T01"], "- Decide unapproved host") })],
    ["empty-label", canonicalPlan().replace("- owner: custom-executor", "- owner:   ")],
    ["adapter-field", canonicalPlan().replace("## Risks", "- model: forbidden\n## Risks")],
  ];
  for (const [label, plan] of invalids) { const dir = join(temp, `invalid-${label}-${cases++}`); mkdirSync(dir); writeFileSync(join(dir, "PLAN.md"), plan); assert.throws(() => checkPlan(dir)); }

  // Hash drift blocks executor preflight.
  const drift = makeTask("drift");
  const frozen = checkPlan(drift.taskDir);
  writeFileSync(join(drift.taskDir, "PLAN.md"), drift.plan.replace("Deliver approved result.", "Tampered result."));
  assert.throws(() => checkPlan(drift.taskDir, frozen.hash), /changed after verification/);

  // Native workflow fixture proves actual planner PLAN.md output, same-hash executor read and no receipt output.
  async function exercise(label, options, expectExecution) {
    const task = makeTask(label, options);
    if (options.wrongField) task.plan = task.plan.replace(new RegExp(`^${options.wrongField}:.*$`, "m"), `${options.wrongField}: ${JSON.stringify(options.wrongField === "project_root" ? temp : "wrong-host")}`);
    const calls = [];
    const input = { cwd, taskDir: task.taskDir, checkPlanPath: checker, request: "Implement canonical fixture", context: "No model/Web/native dispatch; approved scope only", provider: "adapter-envelope-only" };
    const result = await runWorkflow(input, {
      run: async (key, args) => {
        calls.push({ key, args });
        assert.equal(args.agent, `custom-${key}`);
        assert.equal(args.agentScope, "user");
        for (const field of ["model", "provider", "thinking", "fallbackModels", "systemPrompt", "tools", "skill", "context", "outputSchema"]) assert.equal(field in args, false, `${field} must stay in Agent/router`);
        if (key === "planner") {
          assert.equal(args.output, join(task.taskDir, "PLAN.md"));
          assert.match(args.task, /PLAN\.md/);
          writeFileSync(args.output, task.plan);
          const gate = spawnSync("/bin/sh", ["-c", args.gate], { cwd: temp, encoding: "utf8" });
          if (options.wrongField) assert.match(gate.stderr, /does not match/);
          return { ok: gate.status === 0, outputReference: args.output, results: [{ outputReference: args.output, acceptance: { status: gate.status === 0 ? "verified" : "rejected", verifyRuns: [{ id: "gate", status: gate.status === 0 ? "passed" : "failed", stdout: gate.stdout, stderr: gate.stderr }] } }] };
        }
        const expected = args.task.match(/[a-f0-9]{64}/)?.[0];
        assert(expected);
        const integrity = spawnSync("/bin/sh", ["-c", calls[0].args.gate + " '" + expected + "'"], { cwd: temp, encoding: "utf8" });
        assert.equal(integrity.status, 0, integrity.stderr);
        const checked = checkPlan(task.taskDir, expected);
        assert.equal(checked.planPath, join(task.taskDir, "PLAN.md"));
        assert.equal(readFileSync(join(task.taskDir, "PLAN.md"), "utf8"), task.plan);
        const output = args.output;
        const text = "execution-returned\nacceptance: passed\nverification_status: live_observation_pending\n```acceptance-report\n" + JSON.stringify({ manualNotes: "fixture", validationOutput: ["canonical plan checked"], residualRisks: ["no live observation"] }) + "\n```";
        const policy = acceptance.resolveEffectiveAcceptance({ explicit: args.acceptance, agentName: args.agent, acceptanceRole: "writer", task: args.task, async: true, agentContract: args.agentContract });
        const ledger = await acceptance.evaluateAcceptance({ acceptance: policy, output: text, cwd, reportOptional: true, artifactsDir: task.taskDir, runId: `fixture-${label}` });
        const saved = outputs.resolveSingleOutput(output, text, outputs.captureSingleOutputSnapshot(output));
        const final = outputs.finalizeSingleOutput({ fullOutput: saved.fullOutput, outputPath: output, exitCode: 0, savedPath: saved.savedPath, saveError: saved.saveError });
        assert.equal(ledger.status, "checked");
        assert(final.outputReference.bytes > 0);
        return { ok: true, outputReference: final.savedPath, results: [{ acceptance: ledger, outputReference: final.outputReference }] };
      },
    });
    assert.equal(calls.length, expectExecution ? 2 : 1);
    assert.equal(result.status, expectExecution ? "execution-returned" : "blocked");
    assert.equal(readFileSync(join(task.taskDir, "PLAN.md"), "utf8"), task.plan);
    assert.equal(readFileSync(join(task.taskDir, "PLAN.md"), "utf8").includes("plan-receipt.json"), false);
    assert.equal(new URL("file://" + task.taskDir).protocol, "file:");
  }
  await exercise("workflow-s", {}, true);
  await exercise("workflow-m", { tier: "M", body: planBody(["T01", "T02"]) }, true);
  await exercise("workflow-l-blocked", { tier: "L", strategy: "staged", driver: "workflow", stages: 2, status: "blocked", body: planBody([], "Pi runtime cannot execute stages") }, false);

  for (const wrongField of ["project_root", "investigation_host", "execution_host"]) {
    const task = makeTask(`context-${wrongField}`);
    writeFileSync(join(task.taskDir, "PLAN.md"), task.plan.replace(new RegExp(`^${wrongField}:.*$`, "m"), `${wrongField}: ${JSON.stringify(wrongField === "project_root" ? temp : "wrong-host")}`));
    assert.match(cliCheck(task.taskDir, 1), /does not match/);
    await exercise(`workflow-context-${wrongField}`, { wrongField }, false);
  }
  const correctContext = makeTask("wrong-cli-cwd");
  const wrongCwd = spawnSync(process.execPath, [checker, correctContext.taskDir], { cwd: temp, encoding: "utf8" });
  assert.equal(wrongCwd.status, 1);
  assert.match(wrongCwd.stderr, /project_root does not match/);

  // Agent discovery remains native and configurable; workflow does not overwrite model settings.
  process.env.PI_CODING_AGENT_DIR = join(temp, "agent");
  mkdirSync(join(process.env.PI_CODING_AGENT_DIR, "agents"), { recursive: true });
  writeFileSync(join(process.env.PI_CODING_AGENT_DIR, "agents/custom-planner.md"), "---\nname: custom-planner\ndescription: fixture\nmodel: provider-a/model\nthinking: low\nsystemPromptMode: append\n---\nplanner fixture\n");
  writeFileSync(join(process.env.PI_CODING_AGENT_DIR, "agents/custom-executor.md"), "---\nname: custom-executor\ndescription: fixture\nmodel: provider-a/model\nthinking: low\nsystemPromptMode: append\n---\nexecutor fixture\n");
  agents.clearAgentDiscoveryCache();
  assert.equal(agents.discoverAgents(cwd, "user").agents.some((agent) => agent.name === "custom-planner"), true);
  console.log(`PASS: ${cases} canonical PLAN.md fixture cases; Pi creation/read, signature, legacy fallback, canonical precedence, hash drift, adapter isolation, Pi L/P blocking, native loader/workflow/acceptance; no model calls or Agent launches`);
} finally {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  agents.clearAgentDiscoveryCache();
  process.chdir(previousCwd);
  rmSync(temp, { recursive: true, force: true });
}

function parsedHash(text) {
  return createHash("sha256").update(Buffer.from(text)).digest("hex");
}
