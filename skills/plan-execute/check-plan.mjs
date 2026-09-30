import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const FRONTMATTER_KEYS = [
  "type", "schema", "id", "revision", "status", "tier", "project_root",
  "investigation_host", "execution_host", "execution_strategy", "execution_driver",
  "planned_child_count", "stage_count",
];
export const SECTION_HEADINGS = ["Goal", "Scope", "Decisions", "Constraints", "Tasks", "Acceptance", "Risks", "Open Questions"];
export const TASK_LABELS = ["id", "title", "owner", "responsibility", "depends_on", "actions", "completion criterion", "acceptance", "expected evidence", "stop/escalation"];
const STRATEGIES = new Set(["single-agent", "staged", "parallel-lanes"]);
const DRIVERS = new Set(["direct", "workflow"]);
const TIERS = new Set(["S", "M", "L", "P"]);
const STATUS = new Set(["ready", "blocked"]);
const FORBIDDEN_FIELD = /^\s*(?:[-*+]\s*)?(?:model|provider|thinking|fallback(?:models?)?|runtime(?:\s+evidence)?|evidence)\s*[:=]/i;

function hasPath(path) {
  try { lstatSync(path); return true; } catch (error) { if (error?.code === "ENOENT") return false; throw error; }
}

function assertRegularFile(path, root, name) {
  assert(hasPath(path), `${name} is missing`);
  const info = lstatSync(path);
  assert(info.isFile(), `${name} must be a regular file, not a symlink`);
  assert.equal(realpathSync(path), join(realpathSync(root), name), `${name} must stay inside task directory`);
  assert(info.size <= 2 * 1024 * 1024, `${name} exceeds 2 MiB`);
}

function readBounded(path, root, name) {
  assertRegularFile(path, root, name);
  return readFileSync(path);
}

function hash(bytes) { return createHash("sha256").update(bytes).digest("hex"); }

function nonEmpty(value, label) {
  assert(typeof value === "string" && value.trim(), `${label} must be non-empty`);
}

function parseFrontmatter(markdown) {
  const lines = markdown.split(/\r?\n/);
  assert.equal(lines[0], "---", "PLAN.md must start with frontmatter");
  const end = lines.indexOf("---", 1);
  assert(end > 0, "PLAN.md frontmatter is not closed");
  const meta = {};
  const keys = [];
  for (const line of lines.slice(1, end)) {
    const match = line.match(/^([a-z_]+):\s*(.+)$/);
    assert(match, "Frontmatter must use key: JSON-literal lines");
    const [, key, literal] = match;
    assert(!Object.hasOwn(meta, key), `Duplicate frontmatter key: ${key}`);
    let value;
    try { value = JSON.parse(literal); } catch { assert.fail(`Invalid JSON literal for frontmatter key: ${key}`); }
    if (key === "schema") assert.equal(literal.trim(), "1", "schema must be integer literal 1");
    meta[key] = value;
    keys.push(key);
  }
  assert.deepEqual(keys, FRONTMATTER_KEYS, "PLAN.md frontmatter keys/order are not canonical");
  return { meta, keys, body: lines.slice(end + 1).join("\n") };
}

function validateMeta(meta, adapter) {
  assert.equal(meta.type, "pi-plan", "Invalid PLAN.md type");
  assert.equal(meta.schema, 1, "Unsupported PLAN.md schema");
  assert(typeof meta.id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(meta.id), "Invalid plan id");
  assert(Number.isInteger(meta.revision) && meta.revision >= 1, "Invalid plan revision");
  assert(STATUS.has(meta.status), "Invalid plan status");
  assert(TIERS.has(meta.tier), "Invalid plan tier");
  assert(typeof meta.project_root === "string" && isAbsolute(meta.project_root), "project_root must be absolute");
  nonEmpty(meta.investigation_host, "investigation_host");
  nonEmpty(meta.execution_host, "execution_host");
  assert(STRATEGIES.has(meta.execution_strategy), "Invalid execution_strategy");
  assert(DRIVERS.has(meta.execution_driver), "Invalid execution_driver");
  assert(Number.isInteger(meta.planned_child_count) && meta.planned_child_count >= 1, "Invalid planned_child_count");
  assert(Number.isInteger(meta.stage_count) && meta.stage_count >= 1, "Invalid stage_count");
  if (meta.execution_driver === "direct") {
    assert(meta.execution_strategy === "single-agent", "direct requires single-agent strategy");
    assert(meta.planned_child_count === 1 && meta.stage_count === 1, "direct requires one child and one stage");
  }
  if (meta.execution_strategy === "single-agent") assert(meta.planned_child_count === 1, "single-agent requires one child");
  if (meta.execution_strategy === "parallel-lanes" && meta.status === "ready") assert(meta.planned_child_count >= 2, "parallel-lanes requires multiple children");
  if (adapter === "pi" && meta.status === "ready" && ["L", "P"].includes(meta.tier)) assert.fail("Pi cannot execute ready L/P plans");
}

function meaningfulLines(body) {
  return body.split(/\r?\n/).map((line) => line.replace(/^\s*<!--.*-->\s*$/, "").trim()).filter((line) => line && !/^[-*+]\s*$/.test(line));
}

function bodySections(body) {
  for (const line of body.split(/\r?\n/)) assert(!FORBIDDEN_FIELD.test(line), "PLAN.md contains adapter/runtime field");
  const headings = [];
  for (const [index, line] of body.split(/\r?\n/).entries()) {
    const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match && match[1].length === 2) headings.push({ index, name: match[2].trim() });
  }
  assert.deepEqual(headings.map(({ name }) => name), SECTION_HEADINGS, "PLAN.md body headings/order are not canonical");
  const lines = body.split(/\r?\n/);
  const sections = new Map();
  for (const [index, heading] of headings.entries()) {
    const next = headings[index + 1]?.index ?? lines.length;
    sections.set(heading.name, lines.slice(heading.index + 1, next).join("\n"));
  }
  return sections;
}

function normalizedValues(body) {
  return meaningfulLines(body).map((line) => line.replace(/^[-*+]\s+/, "").replace(/[`*_]/g, "").replace(/[.!。！]+$/, "").trim()).filter(Boolean);
}
function content(body) {
  return normalizedValues(body).some((line) => !/^(?:none|empty|nil|n\/a|无|无未决问题)$/i.test(line));
}
function questionsEmpty(body) { return !content(body); }

function taskHeading(line) {
  const match = line.match(/^\s{0,3}###\s+(Task|Stage)\s+([A-Za-z0-9][A-Za-z0-9._-]*)\b(?:\s*[—–-]\s*(.*?))?\s*$/i);
  return match ? { kind: match[1], id: match[2], title: (match[3] ?? "").trim() } : null;
}

function taskBlocks(body) {
  const lines = body.split(/\r?\n/);
  const starts = lines.map((line, index) => taskHeading(line) ? index : -1).filter((index) => index >= 0);
  return starts.map((start, index) => ({ header: taskHeading(lines[start]), text: lines.slice(start, starts[index + 1] ?? lines.length).join("\n") }));
}

function parseTask(block, index) {
  const values = new Map();
  const lines = block.text.split(/\r?\n/).slice(1);
  let current;
  for (const line of lines) {
    const match = line.match(/^\s*-\s*(id|title|owner|responsibility|depends_on|actions|completion criterion|acceptance|expected evidence|stop\/escalation)\s*:\s*(.*)$/i);
    if (match) {
      const key = match[1].toLowerCase();
      assert(!values.has(key), `Task/Stage ${index} duplicates ${key}`);
      current = key;
      values.set(key, [match[2].trim()]);
    } else if (current && line.trim()) {
      values.get(current).push(line.trim());
    }
  }
  for (const label of TASK_LABELS) {
    assert(values.has(label), `Task/Stage ${index} missing ${label}`);
    assert(values.get(label).join(" ").trim(), `Task/Stage ${index} has empty ${label}`);
  }
  assert.equal(values.get("id").join(" ").trim(), block.header.id, `Task/Stage ${index} id/header mismatch`);
  if (block.header.title) assert(values.get("title").join(" ").trim(), `Task/Stage ${index} title is empty`);
  return Object.fromEntries([...values].map(([key, value]) => [key, value.join(" ").trim()]));
}

export function canonicalSignature(markdown) {
  const parsed = parseFrontmatter(markdown);
  const sections = bodySections(parsed.body);
  const tasks = taskBlocks(sections.get("Tasks")).map(({ header }) => ({ kind: header.kind, labels: TASK_LABELS }));
  return JSON.stringify({ frontmatterKeys: parsed.keys, sections: SECTION_HEADINGS, taskLabels: tasks });
}

export function validateCanonicalPlan(markdown, { adapter = "pi" } = {}) {
  const parsed = parseFrontmatter(markdown);
  validateMeta(parsed.meta, adapter);
  const sections = bodySections(parsed.body);
  if (parsed.meta.status === "ready") {
    assert(content(sections.get("Tasks")), "Ready PLAN.md Tasks must be non-empty");
    assert(content(sections.get("Acceptance")), "Ready PLAN.md Acceptance must be non-empty");
    assert(questionsEmpty(sections.get("Open Questions")), "Ready PLAN.md has unresolved Open Questions");
    const tasks = taskBlocks(sections.get("Tasks"));
    assert(tasks.length > 0, "Ready PLAN.md Tasks must contain a Task or Stage");
    tasks.forEach((block, index) => parseTask(block, index + 1));
  }
  return { meta: parsed.meta, signature: canonicalSignature(markdown) };
}

// Legacy receipt admission remains intentionally isolated and read-only.
const LEGACY_SECTION_ALIASES = {
  goal: new Set(["goal", "objective", "目标", "目的"]),
  scope: new Set(["scope", "boundary", "boundaries", "范围"]),
  decisions: new Set(["decisions", "decision", "approach", "方案", "决策"]),
  constraints: new Set(["constraints", "authority", "authorization", "约束", "授权与约束"]),
  tasks: new Set(["tasks", "work items", "task plan", "任务"]),
  acceptance: new Set(["acceptance", "acceptance criteria", "success criteria", "验收", "验收标准"]),
  risks: new Set(["risks", "known risks", "risk", "风险"]),
  openQuestions: new Set(["open questions", "unresolved questions", "open issues", "未决问题", "开放问题"]),
};
const LEGACY_TASK_LABELS = [
  ["completion criterion", /(?:^|[\n/|;])\s*[-*+]?\s*(?:completion\s+criterion|完成条件|完成标准)\s*[:：]\s*([^/\n;|]+)/i],
  ["acceptance", /(?:^|[\n/|;])\s*[-*+]?\s*acceptance\s*[:：]\s*([^/\n;|]+)/i],
  ["expected evidence", /(?:^|[\n/|;])\s*[-*+]?\s*(?:expected\s+evidence|预期证据)\s*[:：]\s*([^/\n;|]+)/i],
  ["stop/escalation", /(?:^|[\n/|;])\s*[-*+]?\s*(?:stop\s*\/\s*escalation|stop\s+and\s+escalation|停止\s*[／/]\s*升级)\s*[:：]\s*([^/\n;|]+)/i],
];
function legacyHeading(raw) { return raw.replace(/[`*_~]/g, "").trim().replace(/\s+/g, " ").replace(/[:：]$/, "").trim().toLowerCase(); }
function legacySections(markdown) {
  const lines = markdown.split(/\r?\n/); const headings = [];
  for (const [index, line] of lines.entries()) { const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/); if (match) headings.push({ index, level: match[1].length, kind: Object.entries(LEGACY_SECTION_ALIASES).find(([, aliases]) => aliases.has(legacyHeading(match[2])))?.[0] }); }
  const sections = new Map();
  for (const heading of headings.filter(({ kind }) => kind)) { assert(!sections.has(heading.kind), `Legacy plan has duplicate semantic heading: ${heading.kind}`); const end = headings.find((next) => next.index > heading.index && next.level <= heading.level)?.index ?? lines.length; sections.set(heading.kind, lines.slice(heading.index + 1, end).join("\n")); }
  return sections;
}
function legacyContent(body) { return body.split(/\r?\n/).map((line) => line.replace(/^\s*<!--.*-->\s*$/, "").trim()).filter((line) => line && !/^[-*+]\s*$/.test(line)).some((line) => !/^[-*+]\s*(?:none|empty|nil|n\/a)\s*[.!。]?$/i.test(line)); }
function legacyQuestionsEmpty(body) { const lines = body.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => line.replace(/^[-*+]\s+/, "").replace(/[`*_]/g, "").replace(/[.!。]$/, "").trim()); return lines.length === 0 || lines.every((line) => /^(?:none|empty|nil|n\/a|无|无未决问题)$/i.test(line)); }
function legacyTaskBlocks(body) { const lines = body.split(/\r?\n/); const starts = lines.map((line, index) => /^(?:\s*[-*+]\s*)?(?:#{1,6}\s*)?(?:T\d+|Task\s*[:\-]|Task\s+\w+)/i.test(line) ? index : -1).filter((index) => index >= 0); return starts.map((start, index) => lines.slice(start, starts[index + 1] ?? lines.length).join("\n")); }
export function checkSemanticReadyPlan(plan) {
  const sections = legacySections(plan);
  for (const kind of Object.keys(LEGACY_SECTION_ALIASES)) assert(sections.has(kind), `Legacy ready plan missing semantic heading: ${kind}`);
  assert(legacyContent(sections.get("tasks")), "Legacy ready plan Tasks must be non-empty");
  assert(legacyContent(sections.get("acceptance")), "Legacy ready plan Acceptance must be non-empty");
  assert(legacyQuestionsEmpty(sections.get("openQuestions")), "Legacy ready plan has unresolved Open Questions");
  const tasks = legacyTaskBlocks(sections.get("tasks")); assert(tasks.length > 0, "Legacy ready plan Tasks must contain a Task");
  for (const [index, task] of tasks.entries()) for (const [label, pattern] of LEGACY_TASK_LABELS) { const match = task.match(pattern); assert(match && match[1].trim(), `Legacy Task ${index + 1} requires non-empty ${label}`); }
  return true;
}

function readLegacyReceipt(taskDir, expectedHash) {
  const file = join(taskDir, "plan-receipt.json");
  const bytes = readBounded(file, taskDir, "plan-receipt.json");
  const sha256 = hash(bytes);
  if (expectedHash !== undefined) assert.equal(sha256, expectedHash, "Plan changed after verification");
  const value = JSON.parse(bytes.toString("utf8"));
  assert(value && typeof value === "object" && !Array.isArray(value), "Invalid legacy receipt object");
  assert.deepEqual(Object.keys(value).sort(), ["plan", "summary", "verdict"], "Legacy receipt fields must be verdict, summary, plan");
  assert(STATUS.has(value.verdict), "Invalid legacy verdict");
  assert(typeof value.summary === "string" && value.summary.trim() && value.summary.length <= 1024, "Legacy summary must contain 1–1024 characters");
  assert.equal(typeof value.plan, "string", "Legacy plan must be Markdown text");
  if (value.verdict === "ready") { assert(value.plan.trim(), "Legacy ready plan must not be empty"); checkSemanticReadyPlan(value.plan); }
  if (expectedHash !== undefined) assert.equal(value.verdict, "ready", "Legacy plan is blocked");
  return { ready: value.verdict === "ready", status: value.verdict, hash: sha256, planPath: resolve(file) };
}

export function checkPlan(taskDir, expectedHash, adapter = "pi") {
  assert(isAbsolute(taskDir), "Task directory must be absolute");
  assert(hasPath(taskDir) && lstatSync(taskDir).isDirectory(), "Task directory must be a real directory");
  const canonical = join(taskDir, "PLAN.md");
  if (hasPath(canonical)) {
    const bytes = readBounded(canonical, taskDir, "PLAN.md");
    const sha256 = hash(bytes);
    if (expectedHash !== undefined) assert.equal(sha256, expectedHash, "PLAN.md changed after verification");
    const validated = validateCanonicalPlan(bytes.toString("utf8"), { adapter });
    if (adapter === "pi") {
      assert.equal(validated.meta.project_root, realpathSync(process.cwd()), "PLAN.md project_root does not match workflow workspace");
      for (const key of ["investigation_host", "execution_host"]) assert.equal(validated.meta[key], hostname(), `PLAN.md ${key} does not match Agent runtime host`);
    }
    const result = { ready: validated.meta.status === "ready", status: validated.meta.status, hash: sha256, planPath: resolve(canonical) };
    if (expectedHash !== undefined) assert(result.ready, "PLAN.md is blocked");
    return result;
  }
  return readLegacyReceipt(taskDir, expectedHash);
}

function invokedAsCli() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedAsCli()) {
  try {
    assert([3, 4, 5].includes(process.argv.length), "Usage: node check-plan.mjs <task-directory> [expected-sha256] [pi|chatgpt]");
    const result = checkPlan(process.argv[2], process.argv[3], process.argv[4] ?? "pi");
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(`Plan rejected: ${error.message}`);
    process.exitCode = 1;
  }
}
