import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, hostname, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canonicalSignature,
  checkPlan,
  FRONTMATTER_KEYS,
  SECTION_HEADINGS,
  TASK_LABELS,
  validateCanonicalPlan,
} from "./skills/plan-execute/check-plan.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const sourcePackageRoot = realpathSync(root);
const syncRoot = realpathSync(
  process.env.PI_SYNC_ROOT || join(homedir(), "Sync/pi-state"),
);
const canonicalAgentRoot = realpathSync(join(syncRoot, "agent"));
const canonicalContractPath = realpathSync(
  join(canonicalAgentRoot, "PLAN-CONTRACT.md"),
);
assert.equal(
  realpathSync(join(sourcePackageRoot, "../..")),
  canonicalAgentRoot,
);
const checker = join(root, "skills/plan-execute/check-plan.mjs");
const workflowSource = readFileSync(
  join(root, "skills/plan-execute/workflow.js"),
  "utf8",
);
const skill = readFileSync(join(root, "skills/plan-execute/SKILL.md"), "utf8");
const contract = readFileSync(canonicalContractPath, "utf8");
const sharedFixtureText = readFileSync(
  join(canonicalAgentRoot, "PLAN-CONTRACT.fixture.md"),
  "utf8",
);
const packageManifest = JSON.parse(readFileSync(join(root, "package.json")));
assert.equal(packageManifest.version, "0.2.4");
assert.deepEqual(packageManifest.pi, {
  skills: ["./skills"],
});
assert.deepEqual(FRONTMATTER_KEYS, [
  "type",
  "schema",
  "id",
  "revision",
  "status",
  "tier",
  "project_root",
  "investigation_host",
  "execution_host",
  "execution_strategy",
  "execution_driver",
  "planned_child_count",
  "stage_count",
]);
assert.deepEqual(SECTION_HEADINGS, [
  "Goal",
  "Scope",
  "Decisions",
  "Constraints",
  "Tasks",
  "Acceptance",
  "Risks",
  "Open Questions",
]);
assert.deepEqual(TASK_LABELS, [
  "id",
  "title",
  "owner",
  "responsibility",
  "depends_on",
  "actions",
  "completion criterion",
  "acceptance",
  "expected evidence",
  "stop/escalation",
]);
for (const heading of SECTION_HEADINGS)
  assert.match(contract, new RegExp(`## ${heading}`));
for (const term of [
  "PLAN.md",
  "JSON-literal",
  "canonical",
  "plan-receipt.json",
  "Open Questions",
  "model/provider/thinking/fallback",
  "PI_SYNC_ROOT",
  "realpath",
  "runtime alias",
])
  assert.match(
    contract + skill + workflowSource,
    new RegExp(term.replace(/[/.]/g, "\\$&"), "i"),
  );
for (const term of [
  "PLAN.md",
  "S/M/L/P",
  "completion criterion",
  "acceptance",
  "expected evidence",
  "stop/escalation",
  "Open Questions",
  "not receipt",
])
  assert.match(workflowSource, new RegExp(term.replace(/[/.]/g, "\\$&"), "i"));
assert.doesNotMatch(workflowSource, /plan-receipt\.json.*output/i);
assert.match(workflowSource, /plan-check\.json/);
assert.match(workflowSource, /gate did not produce ready canonical evidence/);
assert.doesNotMatch(workflowSource, /gate\?\.stdout/);
for (const text of [skill, workflowSource, readFileSync(join(root, "README.md"), "utf8")]) {
  assert.match(text, /SSH/);
  assert.doesNotMatch(text, /Herdr|herdr machine|目标源码在另一台设备时|源码在 Debian 时/);
}
assert.match(skill + workflowSource, /不限制任务目标|不限制 PLAN\.md 中声明的远程目标/);
const sdkSkills = await import(
  pathToFileURL(
    realpathSync(
      join(
        homedir(),
        ".pi/agent/npm/node_modules/@earendil-works/pi-coding-agent/dist/core/skills.js",
      ),
    ),
  ).href
);
const discoveredSkills = sdkSkills.loadSkillsFromDir({
  dir: join(root, "skills"),
  source: "test",
});
assert.deepEqual(discoveredSkills.diagnostics, []);
assert.deepEqual(
  discoveredSkills.skills.map((s) => s.name),
  ["plan-execute"],
);
const nativeRoot = realpathSync(
  join(homedir(), ".pi/agent/npm/node_modules/pi-subagents"),
);
const requireNative = createRequire(join(nativeRoot, "package.json"));
const jiti = requireNative("jiti").createJiti(import.meta.url, {
  moduleCache: false,
});
// pi-subagents >= 0.70.1 publishes compiled .js only (no .ts in the tarball),
// so resolve extensionless and let jiti pick whatever the installed version
// actually ships. Pinning ".ts" broke every smoke run after that release.
const native = (path) => jiti.import(join(nativeRoot, path));
const outputs = await native("src/runs/shared/single-output");
const acceptance = await native("src/runs/shared/acceptance");
const scripts = await native("src/workflows/scripted-workflow");
const agents = await native("src/agents/agents");
const workflowExecutor = await native(
  "src/runs/foreground/subagent-executor",
);
const controlRuntime = await native("src/runs/shared/subagent-control");
assert.equal(
  scripts.validateWorkflowScript("const input = {};\n" + workflowSource).ok,
  true,
);
assert.match(workflowSource, /label: "Draft canonical plan"/);
assert.match(workflowSource, /label: "Execute approved plan"/);
assert.match(
  workflowSource,
  /notifyOn: \["active_long_running", "needs_attention"\]/g,
);
assert.match(workflowSource, /notifyChannels: \["event", "async"\]/g);
assert.doesNotMatch(workflowSource, /(?:timeoutMs|maxRuntimeMs)\s*:/);
for (const term of [
  "timeoutMs",
  "maxRuntimeMs",
  "active_long_running",
  "needs_attention",
  "status",
  "transcript",
  "steer",
  "interrupt",
  "resume",
  "mutating-tool failures",
]) {
  assert.match(
    skill + readFileSync(join(root, "README.md"), "utf8"),
    new RegExp(term.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\\\$&"), "i"),
  );
}

const runWorkflow = new (Object.getPrototypeOf(
  async function () {},
).constructor)("input", "runs", workflowSource);
const temp = realpathSync(mkdtempSync(join(tmpdir(), "pi-canonical-plan-")));
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
let cases = 0;
const runtimePackageRoot = join(
  temp,
  "runtime/.pi/agent/packages/pi-plan-execute",
);
mkdirSync(dirname(runtimePackageRoot), { recursive: true });
symlinkSync(sourcePackageRoot, runtimePackageRoot, "dir");
assert.equal(realpathSync(runtimePackageRoot), sourcePackageRoot);
assert.equal(
  existsSync(join(runtimePackageRoot, "../../PLAN-CONTRACT.md")),
  false,
);
assert.equal(readFileSync(canonicalContractPath, "utf8"), contract);
const runtimeChecker = join(runtimePackageRoot, "skills/plan-execute/check-plan.mjs");
const cwd = join(temp, "project 'quoted'");
mkdirSync(cwd);
const host = hostname();
const previousCwd = process.cwd();
process.chdir(cwd);

function planBody(tasks = ["T01"], openQuestions = "None") {
  return `# Canonical plan\n## Goal\nDeliver approved result.\n## Scope\nOnly approved project files and current execution host.\n## Decisions\nUse existing adapter and native runtime; no new dependency.\n## Constraints\nSingle writer; stop on WIP drift, authority failure or unapproved side effect.\n## Tasks\n${tasks.map((id, index) => `### Task ${id} — ${index ? "Validate result" : "Implement result"}\n- id: ${id}\n- title: ${index ? "Validate result" : "Implement result"}\n- owner: custom-executor\n- responsibility: ${index ? "Run declared checks without widening scope" : "Implement approved files only"}\n- depends_on: ${index ? "[T01]" : "[]"}\n- actions: ${index ? "Run local no-model checks" : "Edit approved source and documentation"}\n- completion criterion: ${index ? "All declared checks return zero" : "Approved implementation is present"}\n- acceptance: ${index ? "Validation output matches Plan" : "Changed files stay inside scope"}\n- expected evidence: command output and changed-file hash\n- stop/escalation: Stop on drift or failure and contact parent`).join("\n")}\n## Acceptance\n- Every Task criterion passes and final integration evidence is recorded.\n## Risks\nLive model/Web/reload observations remain outside this no-model fixture.\n## Open Questions\n${openQuestions}\n`;
}
function canonicalPlan({
  id = "fixture-plan",
  revision = 1,
  status = "ready",
  tier = "S",
  strategy = "single-agent",
  driver = "direct",
  children = 1,
  stages = 1,
  body = planBody(),
} = {}) {
  const meta = {
    type: "pi-plan",
    schema: 1,
    id,
    revision,
    status,
    tier,
    project_root: cwd,
    investigation_host: host,
    execution_host: host,
    execution_strategy: strategy,
    execution_driver: driver,
    planned_child_count: children,
    stage_count: stages,
  };
  return (
    "---\n" +
    FRONTMATTER_KEYS.map((key) => `${key}: ${JSON.stringify(meta[key])}`).join(
      "\n",
    ) +
    "\n---\n" +
    body
  );
}
function sharedPlan() {
  return sharedFixtureText
    .replaceAll('"/canonical/project"', JSON.stringify(cwd))
    .replaceAll('"investigation-host"', JSON.stringify(host))
    .replaceAll('"execution-host"', JSON.stringify(host));
}
function makeTask(label, options = {}) {
  const taskDir = join(temp, `task-${label}-${cases++}`);
  mkdirSync(taskDir);
  const plan = canonicalPlan(options);
  writeFileSync(join(taskDir, "PLAN.md"), plan);
  return { taskDir, plan };
}
function cliCheck(taskDir, expected = 0, checkerPath = checker) {
  const result = spawnSync(process.execPath, [checkerPath, taskDir], {
    encoding: "utf8",
  });
  assert.equal(result.status, expected, `${result.stdout}${result.stderr}`);
  return expected === 0 ? JSON.parse(result.stdout) : result.stderr;
}

try {
  // Canonical S/M plans are created by the planner output seam and read by the checker.
  for (const [label, options] of [
    ["s", { body: sharedPlan() }],
    [
      "m",
      {
        tier: "M",
        body: planBody(["T01", "T02"]),
        strategy: "single-agent",
        driver: "direct",
      },
    ],
  ]) {
    const task = makeTask(label, options);
    const parsed = validateCanonicalPlan(task.plan, { adapter: "pi" });
    assert.equal(parsed.meta.status, "ready");
    const checked = checkPlan(task.taskDir);
    assert.deepEqual(Object.keys(checked), [
      "ready",
      "status",
      "hash",
      "planPath",
    ]);
    assert.equal(checked.ready, true);
    assert.equal(checked.status, "ready");
    assert.equal(checked.planPath, join(task.taskDir, "PLAN.md"));
    assert.equal(checked.hash, parsedHash(task.plan));
    assert.equal(cliCheck(task.taskDir).planPath, checked.planPath);
    assert.equal(cliCheck(task.taskDir, 0, runtimeChecker).planPath, checked.planPath);
  }

  // Same structural signature fixture is shared with ChatGPT test_handoff.mjs.
  const expectedSignature = JSON.stringify({
    frontmatterKeys: FRONTMATTER_KEYS,
    sections: SECTION_HEADINGS,
    taskLabels: [{ kind: "Task", labels: TASK_LABELS }],
  });
  assert.equal(canonicalSignature(sharedPlan()), expectedSignature);

  // Pi L/P ready plans are rejected; blocked L/P plans never reach executor.
  for (const [tier, strategy, children, stages] of [
    ["L", "staged", 1, 2],
    ["P", "parallel-lanes", 2, 1],
  ]) {
    const ready = makeTask(`pi-${tier}-ready`, {
      tier,
      strategy,
      driver: "workflow",
      children,
      stages,
    });
    assert.throws(
      () => checkPlan(ready.taskDir),
      /Pi cannot execute ready L\/P/,
    );
    const blocked = makeTask(`pi-${tier}-blocked`, {
      tier,
      strategy,
      driver: "workflow",
      status: "blocked",
      children,
      stages,
      body: planBody([], "Resolve supported runtime topology"),
    });
    const checked = checkPlan(blocked.taskDir);
    assert.equal(checked.ready, false);
    assert.equal(checked.status, "blocked");
    assert.throws(() => checkPlan(blocked.taskDir, checked.hash), /blocked/);
  }

  // Legacy receipt is read-only fallback only when PLAN.md is absent.
  const legacyDir = join(temp, `legacy-${cases++}`);
  mkdirSync(legacyDir);
  const legacyPlan = planBody();
  writeFileSync(
    join(legacyDir, "plan-receipt.json"),
    JSON.stringify({
      verdict: "ready",
      summary: "legacy fixture",
      plan: legacyPlan,
    }),
  );
  const legacy = checkPlan(legacyDir);
  assert.equal(legacy.ready, true);
  assert.equal(legacy.status, "ready");
  assert.equal(legacy.planPath, join(legacyDir, "plan-receipt.json"));
  assert.deepEqual(Object.keys(legacy), [
    "ready",
    "status",
    "hash",
    "planPath",
  ]);
  // Canonical wins when both exist; canonical failure never falls back to a valid receipt.
  const priority = makeTask("priority");
  writeFileSync(
    join(priority.taskDir, "plan-receipt.json"),
    JSON.stringify({
      verdict: "blocked",
      summary: "legacy must not win",
      plan: "",
    }),
  );
  assert.equal(
    checkPlan(priority.taskDir).planPath,
    join(priority.taskDir, "PLAN.md"),
  );
  writeFileSync(
    join(priority.taskDir, "PLAN.md"),
    '---\ntype: "pi-plan"\n---\ninvalid canonical',
  );
  assert.throws(
    () => checkPlan(priority.taskDir),
    /frontmatter|canonical|PLAN/,
  );

  // Ready admission rejects section/task/open-question/adapter violations.
  const invalids = [
    ["missing-section", canonicalPlan().replace("## Risks\n", "")],
    [
      "empty-tasks",
      canonicalPlan().replace(
        /## Tasks[\s\S]*?## Acceptance/,
        "## Tasks\n\n## Acceptance",
      ),
    ],
    [
      "empty-acceptance",
      canonicalPlan().replace(
        "## Acceptance\n- Every Task criterion passes and final integration evidence is recorded.\n",
        "## Acceptance\n",
      ),
    ],
    [
      "open-question",
      canonicalPlan({ body: planBody(["T01"], "- Decide unapproved host") }),
    ],
    [
      "empty-label",
      canonicalPlan().replace("- owner: custom-executor", "- owner:   "),
    ],
    [
      "adapter-field",
      canonicalPlan().replace("## Risks", "- model: forbidden\n## Risks"),
    ],
  ];
  for (const [label, plan] of invalids) {
    const dir = join(temp, `invalid-${label}-${cases++}`);
    mkdirSync(dir);
    writeFileSync(join(dir, "PLAN.md"), plan);
    assert.throws(() => checkPlan(dir));
  }

  // Hash drift blocks executor preflight.
  const drift = makeTask("drift");
  const frozen = checkPlan(drift.taskDir);
  writeFileSync(
    join(drift.taskDir, "PLAN.md"),
    drift.plan.replace("Deliver approved result.", "Tampered result."),
  );
  assert.throws(
    () => checkPlan(drift.taskDir, frozen.hash),
    /changed after verification/,
  );

  // Native workflow fixture proves actual planner PLAN.md output, same-hash executor read and no receipt output.
  async function exercise(label, options, expectExecution) {
    const task = makeTask(label, options);
    if (options.wrongField)
      task.plan = task.plan.replace(
        new RegExp(`^${options.wrongField}:.*$`, "m"),
        `${options.wrongField}: ${JSON.stringify(options.wrongField === "project_root" ? temp : "wrong-host")}`,
      );
    const calls = [];
    const input = {
      cwd,
      taskDir: task.taskDir,
      checkPlanPath: checker,
      request: "Implement canonical fixture",
      context: "No model/Web/native dispatch; approved scope only",
      provider: "adapter-envelope-only",
    };
    const launch = async (key, args) => {
        calls.push({ key, args });
        assert.equal(args.agent, `custom-${key}`);
        assert.equal(args.agentScope, "user");
        for (const field of [
          "model",
          "provider",
          "thinking",
          "fallbackModels",
          "systemPrompt",
          "tools",
          "skill",
          "context",
          "outputSchema",
        ])
          assert.equal(
            field in args,
            false,
            `${field} must stay in Agent/router`,
          );
        assert.equal(
          args.label,
          key === "planner" ? "Draft canonical plan" : "Execute approved plan",
        );
        assert.deepEqual(args.control, {
          enabled: true,
          notifyOn: ["active_long_running", "needs_attention"],
          notifyChannels: ["event", "async"],
        });
        for (const field of ["timeoutMs", "maxRuntimeMs"])
          assert.equal(
            field in args,
            false,
            `${field} must stay in global runtime config`,
          );
        const prepared = workflowExecutor.prepareWorkflowLaunchParams(
          {},
          args,
          "fixture-workflow",
          key,
        );
        assert.equal(prepared.label, args.label);
        assert.deepEqual(prepared.control, args.control);
        assert.equal(prepared.timeoutMs, undefined);
        assert.equal(prepared.maxRuntimeMs, undefined);
        const syntheticGlobalControl = {
          enabled: true,
          needsAttentionAfterMs: 1200,
          activeNoticeAfterMs: 2400,
          failedToolAttemptsBeforeAttention: 5,
          notifyOn: ["needs_attention"],
          notifyChannels: ["async"],
        };
        const resolvedControl = controlRuntime.resolveControlConfig(
          syntheticGlobalControl,
          prepared.control,
        );
        assert.equal(
          resolvedControl.needsAttentionAfterMs,
          syntheticGlobalControl.needsAttentionAfterMs,
        );
        assert.equal(
          resolvedControl.activeNoticeAfterMs,
          syntheticGlobalControl.activeNoticeAfterMs,
        );
        assert.equal(
          resolvedControl.failedToolAttemptsBeforeAttention,
          syntheticGlobalControl.failedToolAttemptsBeforeAttention,
        );
        assert.deepEqual(resolvedControl.notifyOn, [
          "active_long_running",
          "needs_attention",
        ]);
        assert.deepEqual(resolvedControl.notifyChannels, ["event", "async"]);
        assert.equal(
          controlRuntime.deriveActivityState({
            config: resolvedControl,
            startedAt: 1000,
            lastActivityAt: 1000,
            turnCount: 1,
            now: 2201,
          }),
          "needs_attention",
        );
        assert.equal(
          controlRuntime.deriveActivityState({
            config: resolvedControl,
            startedAt: 1000,
            lastActivityAt: 2200,
            turnCount: 1,
            now: 2201,
          }),
          undefined,
        );
        for (const type of ["active_long_running", "needs_attention"]) {
          const event = controlRuntime.buildControlEvent({
            type,
            to: type,
            runId: `fixture-${key}`,
            agent: key,
          });
          assert.equal(
            controlRuntime.shouldNotifyControlEvent(resolvedControl, event),
            true,
          );
        }
        if (key === "planner") {
          assert.equal(args.acceptance, false);
          assert.equal(args.output, join(task.taskDir, "PLAN.md"));
          assert.match(args.task, /PLAN\.md/);
          writeFileSync(args.output, task.plan);
          const gate = spawnSync("/bin/sh", ["-c", args.gate], {
            cwd: temp,
            encoding: "utf8",
          });
          if (options.wrongField) assert.match(gate.stderr, /does not match/);
          return {
            ok: gate.status === 0,
            outputReference: args.output,
            results: [
              {
                outputReference: args.output,
                acceptance: {
                  status: gate.status === 0 ? "verified" : "rejected",
                  verifyRuns: [
                    {
                      id: "gate",
                      status: gate.status === 0 ? "passed" : "failed",
                      stderr: gate.stderr,
                    },
                  ],
                },
              },
            ],
          };
        }
        assert.match(args.task, /acceptance-report/);
        assert.match(args.task, /criteriaSatisfied/);
        assert.match(args.task, /`id`、`status`、`evidence`/);
        assert.match(args.task, /禁止使用 `criterion` 字段/);
        assert.match(args.task, /manualNotes/);
        assert.match(args.task, /validationOutput/);
        assert.match(args.task, /residualRisks/);
        assert.match(args.task, /passed、failed、not-run/);
        const evidencePath = join(task.taskDir, "plan-check.json");
        const frozen = JSON.parse(readFileSync(evidencePath, "utf8"));
        assert.match(frozen.hash, /^[a-f0-9]{64}$/);
        assert.equal(frozen.ready, true);
        assert.equal(frozen.status, "ready");
        assert.equal(frozen.planPath, join(task.taskDir, "PLAN.md"));
        const preflight = args.task.match(/先运行计划完整性检查（非零时停止实施）：(.+?)\. 该检查/s)?.[1];
        assert(preflight);
        const integrity = spawnSync("/bin/sh", ["-c", preflight], {
          cwd: temp,
          encoding: "utf8",
        });
        assert.equal(integrity.status, 0, integrity.stderr);
        const checked = checkPlan(task.taskDir, frozen.hash);
        assert.equal(checked.planPath, join(task.taskDir, "PLAN.md"));
        assert.equal(
          readFileSync(join(task.taskDir, "PLAN.md"), "utf8"),
          task.plan,
        );
        const output = args.output;
        const text =
          "execution-returned\nacceptance: passed\nverification_status: live_observation_pending\n```acceptance-report\n" +
          JSON.stringify({
            criteriaSatisfied: options.nativeRejected
              ? [
                  {
                    criterion: "T01",
                    status: "satisfied",
                    evidence: "legacy fixture",
                  },
                ]
              : [],
            manualNotes: "fixture",
            validationOutput: ["canonical plan checked"],
            residualRisks: ["no live observation"],
          }) +
          "\n```";
        const policy = acceptance.resolveEffectiveAcceptance({
          explicit: args.acceptance,
          agentName: args.agent,
          acceptanceRole: "writer",
          task: args.task,
          async: true,
          agentContract: args.agentContract,
        });
        const ledger = await acceptance.evaluateAcceptance({
          acceptance: policy,
          output: text,
          cwd,
          reportOptional: options.nativeRejected ? false : true,
          artifactsDir: task.taskDir,
          runId: `fixture-${label}`,
        });
        const saved = outputs.resolveSingleOutput(
          output,
          text,
          outputs.captureSingleOutputSnapshot(output),
        );
        const final = outputs.finalizeSingleOutput({
          fullOutput: saved.fullOutput,
          outputPath: output,
          exitCode: 0,
          savedPath: saved.savedPath,
          saveError: saved.saveError,
        });
        assert.equal(
          ledger.status,
          options.nativeRejected ? "rejected" : "checked",
        );
        assert(final.outputReference.bytes > 0);
        return {
          ok: ledger.status === "checked",
          outputReference: final.savedPath,
          results: [
            {
              acceptance: ledger,
              ...(options.savedPathOnly
                ? { savedOutputPath: final.savedPath }
                : { outputReference: final.outputReference }),
            },
          ],
        };
      };
    const result = await runWorkflow(input, {
      all: async (items) => {
        assert.equal(items.length, 1);
        const { key, ...args } = items[0];
        return [await launch(key, args)];
      },
    });
    assert.equal(calls.length, expectExecution ? 2 : 1);
    assert.equal(
      result.status,
      options.nativeRejected
        ? "blocked"
        : expectExecution
          ? "execution-returned"
          : "blocked",
    );
    assert.equal(
      readFileSync(join(task.taskDir, "PLAN.md"), "utf8"),
      task.plan,
    );
    assert.equal(
      readFileSync(join(task.taskDir, "PLAN.md"), "utf8").includes(
        "plan-receipt.json",
      ),
      false,
    );
    assert.equal(new URL("file://" + task.taskDir).protocol, "file:");
  }
  const providerAbortError = "OpenAI Responses stream ended before a terminal response event";
  function abortMessages({ progress = true, unresolved = false } = {}) {
    const messages = [];
    if (progress) {
      const content = [{ type: "text", text: "useful progress" }];
      if (unresolved) content.push({ type: "toolCall", id: "pending-tool", name: "read", arguments: {} });
      messages.push({ role: "assistant", content, stopReason: "toolUse" });
      if (!unresolved)
        messages.push({ role: "toolResult", toolCallId: "pending-tool", isError: false, content: [{ type: "text", text: "read result" }] });
    }
    messages.push({ role: "assistant", content: [], stopReason: "error", errorMessage: providerAbortError });
    return messages;
  }
  function abortResult(runId, options = {}) {
    const child = {
      error: providerAbortError,
      messages: abortMessages(options),
      usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: 0, turns: 1 },
      ...(options.child ?? {}),
    };
    return {
      ok: false,
      runId,
      error: providerAbortError,
      output: providerAbortError,
      ...(options.result ?? {}),
      results: [child],
    };
  }
  function plannerRecoverySuccess(taskDir, runId) {
    return {
      ok: true,
      runId,
      outputReference: join(taskDir, "PLAN.md"),
      results: [{ outputReference: join(taskDir, "PLAN.md") }],
    };
  }
  function executorRecoverySuccess(taskDir, runId) {
    return {
      ok: true,
      runId,
      outputReference: join(taskDir, "result.md"),
      results: [{
        outputReference: { path: join(taskDir, "result.md") },
        acceptance: { status: "checked" },
      }],
    };
  }
  async function recoveryFixture(label, sequence) {
    const task = makeTask(label);
    const calls = [];
    const input = {
      cwd,
      taskDir: task.taskDir,
      checkPlanPath: checker,
      request: "Recover canonical fixture",
      context: "No model/Web/native dispatch; approved scope only",
    };
    const launch = async (key, args) => {
      calls.push({ key, args });
      if (args.resume !== undefined) {
        assert.equal(args.agent, undefined);
        assert.equal(args.agentScope, undefined);
        assert.equal(args.phase, "provider-abort-retry");
        assert.match(args.task, /retained session/);
        assert.match(args.label, /after provider abort/);
        if (key.startsWith("planner")) assert.match(args.task, /plan-check\.json/);
      } else {
        assert.equal(args.agent, `custom-${key}`);
      }
      if (key === "executor") return executorRecoverySuccess(task.taskDir, "executor-final");
      const next = sequence.shift();
      assert(next, `missing scripted result for ${key}`);
      return next;
    };
    const result = await runWorkflow(input, {
      all: async (items) => {
        assert.equal(items.length, 1);
        const { key, ...args } = items[0];
        return [await launch(key, args)];
      },
    });
    return { result, calls, task };
  }

  const recoveryTask = makeTask("provider-abort-recovery-real");
  const recoveryCalls = [];
  const recoveryInput = {
    cwd,
    taskDir: recoveryTask.taskDir,
    checkPlanPath: checker,
    request: "Recover canonical fixture",
    context: "No model/Web/native dispatch; approved scope only",
  };
  const recoverySequence = [
    abortResult("planner-initial"),
    abortResult("planner-retry-1"),
    plannerRecoverySuccess(recoveryTask.taskDir, "planner-retry-2"),
  ];
  const recoveryLaunch = async (key, args) => {
    recoveryCalls.push({ key, args });
    if (args.resume !== undefined) {
      assert.equal(args.agent, undefined);
      assert.equal(args.agentScope, undefined);
      assert.equal(args.phase, "provider-abort-retry");
      if (key.startsWith("planner")) assert.match(args.task, /plan-check\.json/);
    }
    if (key === "executor") return executorRecoverySuccess(recoveryTask.taskDir, "executor-final");
    return recoverySequence.shift();
  };
  const recoveryResult = await runWorkflow(recoveryInput, {
    all: async (items) => {
      const { key, ...args } = items[0];
      return [await recoveryLaunch(key, args)];
    },
  });
  assert.equal(recoveryResult.status, "execution-returned");
  assert.deepEqual(recoveryCalls.map(({ key }) => key), [
    "planner",
    "planner-retry-1",
    "planner-retry-2",
    "executor",
  ]);
  assert.equal(recoveryResult.recovery.planner.attempts, 2);

  const exhaustedSequence = [
    abortResult("planner-initial"),
    abortResult("planner-retry-1"),
    abortResult("planner-retry-2"),
    abortResult("planner-retry-3"),
  ];
  const exhausted = await recoveryFixture("provider-abort-exhausted", exhaustedSequence);
  assert.equal(exhausted.result.status, "blocked");
  assert.deepEqual(exhausted.calls.map(({ key }) => key), [
    "planner",
    "planner-retry-1",
    "planner-retry-2",
    "planner-retry-3",
  ]);
  assert.equal(exhausted.result.recovery.planner.attempts, 3);

  for (const [label, options] of [
    ["stopped", { result: { stopped: true }, child: { stopped: true } }],
    ["timeout", { result: { timedOut: true }, child: { timedOut: true } }],
    ["budget", { result: { terminalOutcome: { state: "partial", reason: "budget_exhausted" } }, child: { toolBudgetBlocked: true } }],
    ["unresolved-tool", { unresolved: true }],
    ["no-progress", { progress: false }],
  ]) {
    const blocked = await recoveryFixture(`provider-abort-${label}`, [abortResult(`planner-${label}`, options)]);
    assert.equal(blocked.result.status, "blocked");
    assert.deepEqual(blocked.calls.map(({ key }) => key), ["planner"]);
  }

  // Native acceptance parser/evaluator is source of truth for report schema.
  const nativeAcceptancePolicy = acceptance.resolveEffectiveAcceptance({
    explicit: {
      level: "checked",
      criteria: [{ id: "T01", must: "Native criterion is satisfied" }],
      evidence: ["manual-notes", "validation-output", "residual-risks"],
      review: { required: false },
    },
    agentName: "custom-executor",
    acceptanceRole: "writer",
    task: "Implement approved fixture",
    async: true,
    agentContract: { version: 1 },
  });
  const nativeReportText = (report) =>
    "execution-returned\nacceptance: passed\nverification_status: live_observation_pending\n```acceptance-report\n" +
    JSON.stringify(report) +
    "\n```";
  async function checkNativeAcceptanceFixture(
    report,
    expectedStatus,
    expectedError,
  ) {
    const parsed = acceptance.parseAcceptanceReport(nativeReportText(report));
    if (expectedStatus === "checked") {
      assert.equal(parsed.error, undefined);
      assert.equal(parsed.malformed, undefined);
      assert(parsed.report);
      assert.deepEqual(Object.keys(parsed.report.criteriaSatisfied[0]).sort(), [
        "evidence",
        "id",
        "status",
      ]);
      assert.equal(parsed.report.criteriaSatisfied[0].id, "t01");
    } else {
      assert.equal(parsed.malformed, true);
      assert.match(parsed.error, expectedError);
    }
    const ledger = await acceptance.evaluateAcceptance({
      acceptance: nativeAcceptancePolicy,
      output: nativeReportText(report),
      cwd,
      reportOptional: false,
      artifactsDir: temp,
      runId: `native-acceptance-${expectedStatus}`,
    });
    assert.equal(ledger.status, expectedStatus);
    assert.equal(ledger.evidenceStatus, expectedStatus);
    const executionStatus =
      ledger.status === "checked" ? "execution-returned" : "blocked";
    assert.equal(
      executionStatus,
      expectedStatus === "checked" ? "execution-returned" : "blocked",
    );
  }
  const validNativeReport = {
    criteriaSatisfied: [
      {
        id: "T01",
        status: "satisfied",
        evidence: "Native parser and evaluator accepted valid schema.",
      },
    ],
    manualNotes: "Native acceptance fixture checked.",
    validationOutput: ["Native parser/evaluator returned checked."],
    residualRisks: ["No live observation in offline fixture."],
  };
  await checkNativeAcceptanceFixture(validNativeReport, "checked");
  await checkNativeAcceptanceFixture(
    {
      ...validNativeReport,
      criteriaSatisfied: [
        {
          criterion: "T01",
          status: "satisfied",
          evidence: "Legacy field must be rejected.",
        },
      ],
    },
    "rejected",
    /criteriaSatisfied\[0\]\.criterion: unsupported acceptance criterion field/,
  );
  await checkNativeAcceptanceFixture(
    {
      ...validNativeReport,
      criteriaSatisfied: [{ id: "T01", status: "satisfied" }],
    },
    "rejected",
    /criteriaSatisfied\[0\]\.evidence: expected non-empty string; got missing/,
  );

  await exercise("workflow-s", {}, true);
  await exercise("workflow-saved-output-path", { savedPathOnly: true }, true);
  await exercise("workflow-native-rejected", { nativeRejected: true }, true);
  await exercise(
    "workflow-m",
    { tier: "M", body: planBody(["T01", "T02"]) },
    true,
  );
  await exercise(
    "workflow-l-blocked",
    {
      tier: "L",
      strategy: "staged",
      driver: "workflow",
      stages: 2,
      status: "blocked",
      body: planBody([], "Pi runtime cannot execute stages"),
    },
    false,
  );

  for (const wrongField of [
    "project_root",
    "investigation_host",
    "execution_host",
  ]) {
    const task = makeTask(`context-${wrongField}`);
    writeFileSync(
      join(task.taskDir, "PLAN.md"),
      task.plan.replace(
        new RegExp(`^${wrongField}:.*$`, "m"),
        `${wrongField}: ${JSON.stringify(wrongField === "project_root" ? temp : "wrong-host")}`,
      ),
    );
    assert.match(cliCheck(task.taskDir, 1), /does not match/);
    await exercise(`workflow-context-${wrongField}`, { wrongField }, false);
  }
  const correctContext = makeTask("wrong-cli-cwd");
  const wrongCwd = spawnSync(
    process.execPath,
    [checker, correctContext.taskDir],
    { cwd: temp, encoding: "utf8" },
  );
  assert.equal(wrongCwd.status, 1);
  assert.match(wrongCwd.stderr, /project_root does not match/);

  // Agent discovery remains native and configurable; workflow does not overwrite model settings.
  process.env.PI_CODING_AGENT_DIR = join(temp, "agent");
  mkdirSync(join(process.env.PI_CODING_AGENT_DIR, "agents"), {
    recursive: true,
  });
  writeFileSync(
    join(process.env.PI_CODING_AGENT_DIR, "agents/custom-planner.md"),
    "---\nname: custom-planner\ndescription: fixture\nmodel: provider-a/model\nthinking: low\nsystemPromptMode: append\n---\nplanner fixture\n",
  );
  writeFileSync(
    join(process.env.PI_CODING_AGENT_DIR, "agents/custom-executor.md"),
    "---\nname: custom-executor\ndescription: fixture\nmodel: provider-a/model\nthinking: low\nsystemPromptMode: append\n---\nexecutor fixture\n",
  );
  agents.clearAgentDiscoveryCache();
  assert.equal(
    agents
      .discoverAgents(cwd, "user")
      .agents.some((agent) => agent.name === "custom-planner"),
    true,
  );
  console.log(
    `PASS: ${cases} canonical PLAN.md fixture cases; Pi creation/read, signature, legacy fallback, canonical precedence, hash drift, symlink CLI alias, adapter isolation, remote-target transport neutrality, Pi L/P blocking, native loader/workflow/acceptance, child control/labels, bounded provider-abort recovery and global-threshold inheritance; no model calls or Agent launches`,
  );
} finally {
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  agents.clearAgentDiscoveryCache();
  process.chdir(previousCwd);
  rmSync(temp, { recursive: true, force: true });
}

function parsedHash(text) {
  return createHash("sha256").update(Buffer.from(text)).digest("hex");
}
