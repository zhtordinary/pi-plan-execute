import assert, { AssertionError } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkConfirmation, lightOrchestration, loadAmendments, orchestrate } from "./check-plan.mjs";

const USAGE = "Usage: node launch.mjs requirements|plan|execute <task-dir> [--completed A1,A2] [--confirmed A3] [--light]";

function existingDirectory(value, field) {
  assert(typeof value === "string" && value.trim(), `input.json needs a non-empty ${field}`);
  try {
    const resolved = realpathSync(value);
    assert(lstatSync(resolved).isDirectory(), `${field} must be an existing directory`);
    return resolved;
  } catch (error) {
    if (error instanceof AssertionError) throw error;
    throw new Error(`${field} must be an existing directory`);
  }
}

// Builds <task-dir>/runner.<phase>.js: `const input = ...;` followed by workflow.js. Run from the project root (see USAGE).
export function buildRunner(phase, taskDir, { completed = [], confirmed = [], light = false } = {}) {
  assert(["requirements", "plan", "execute"].includes(phase), "phase must be requirements, plan or execute");
  assert(!light || phase === "execute", "--light applies to the execute phase only");
  assert(isAbsolute(taskDir) && lstatSync(taskDir).isDirectory(), "Task directory must be an absolute real directory");
  const skillDir = realpathSync(dirname(fileURLToPath(import.meta.url)));
  const base = JSON.parse(readFileSync(join(taskDir, "input.json"), "utf8"));
  assert(base && typeof base.request === "string" && base.request.trim(), "input.json needs a non-empty request");
  const projectRoot = existingDirectory(base.projectRoot ?? process.cwd(), "projectRoot");
  const worktreePath = base.worktreePath === undefined
    ? phase === "execute"
      ? (() => { throw new Error("input.json needs worktreePath before execute"); })()
      : projectRoot
    : existingDirectory(base.worktreePath, "worktreePath");
  const input = { phase, projectRoot, worktreePath, taskDir, checkPlanPath: join(skillDir, "check-plan.mjs"), request: base.request, context: base.context, revision: base.revision };
  if (phase === "requirements") assert(!existsSync(join(taskDir, "REQUIREMENTS.md")), "REQUIREMENTS.md already exists; use a new task directory for a revision");
  if (phase === "plan") { checkConfirmation(taskDir); assert(!existsSync(join(taskDir, "PLAN.md")), "PLAN.md already exists; use a new task directory for a revision"); }
  const amendments = phase === "requirements" ? [] : loadAmendments(taskDir);
  if (amendments.length) input.amendments = amendments;
  if (phase === "execute") Object.assign(input, { orchestration: light ? lightOrchestration(taskDir) : orchestrate(taskDir), completed, confirmed });
  const source = `const input = ${JSON.stringify(input)};\n` + readFileSync(join(skillDir, "workflow.js"), "utf8");
  const workflowPath = join(taskDir, `runner.${phase}.js`);
  writeFileSync(workflowPath, source);
  return { workflowPath, sha256: createHash("sha256").update(source).digest("hex"), phase, ...(light ? { lane: "light" } : {}) };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const [phase, taskDir, ...flags] = process.argv.slice(2);
    const options = {};
    for (let index = 0; index < flags.length; index++) {
      if (flags[index] === "--light") { options.light = true; continue; }
      assert(["--completed", "--confirmed"].includes(flags[index]) && flags[index + 1] !== undefined, USAGE);
      options[flags[index].slice(2)] = flags[++index].split(",").filter(Boolean);
    }
    console.log(JSON.stringify(buildRunner(phase, taskDir, options)));
  } catch (error) {
    console.error(`Launch rejected: ${error.message}`);
    process.exitCode = 1;
  }
}
