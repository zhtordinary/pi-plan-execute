import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkConfirmation, orchestrate } from "./check-plan.mjs";

// Builds <task-dir>/runner.<phase>.js: `const input = ...;` followed by workflow.js.
// Usage (from the project root): node launch.mjs requirements|plan|execute <task-dir> [--completed A1,A2] [--confirmed A3]
export function buildRunner(phase, taskDir, { completed = [], confirmed = [] } = {}) {
  assert(["requirements", "plan", "execute"].includes(phase), "phase must be requirements, plan or execute");
  assert(isAbsolute(taskDir) && lstatSync(taskDir).isDirectory(), "Task directory must be an absolute real directory");
  const skillDir = realpathSync(dirname(fileURLToPath(import.meta.url)));
  const base = JSON.parse(readFileSync(join(taskDir, "input.json"), "utf8"));
  assert(base && typeof base.request === "string" && base.request.trim(), "input.json needs a non-empty request");
  const input = { phase, cwd: realpathSync(process.cwd()), taskDir, checkPlanPath: join(skillDir, "check-plan.mjs"), request: base.request, context: base.context, revision: base.revision };
  if (phase === "requirements") assert(!existsSync(join(taskDir, "REQUIREMENTS.md")), "REQUIREMENTS.md already exists; use a new task directory for a revision");
  if (phase === "plan") { checkConfirmation(taskDir); assert(!existsSync(join(taskDir, "PLAN.md")), "PLAN.md already exists; use a new task directory for a revision"); }
  if (phase === "execute") Object.assign(input, { orchestration: orchestrate(taskDir), completed, confirmed });
  const source = `const input = ${JSON.stringify(input)};\n` + readFileSync(join(skillDir, "workflow.js"), "utf8");
  const workflowPath = join(taskDir, `runner.${phase}.js`);
  writeFileSync(workflowPath, source);
  return { workflowPath, sha256: createHash("sha256").update(source).digest("hex"), phase };
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    const [phase, taskDir, ...flags] = process.argv.slice(2);
    const options = {};
    for (let index = 0; index < flags.length; index += 2) {
      const name = flags[index];
      assert(["--completed", "--confirmed"].includes(name) && flags[index + 1] !== undefined, "Usage: node launch.mjs requirements|plan|execute <task-dir> [--completed A1,A2] [--confirmed A3]");
      options[name.slice(2)] = flags[index + 1].split(",").filter(Boolean);
    }
    console.log(JSON.stringify(buildRunner(phase, taskDir, options)));
  } catch (error) {
    console.error(`Launch rejected: ${error.message}`);
    process.exitCode = 1;
  }
}
