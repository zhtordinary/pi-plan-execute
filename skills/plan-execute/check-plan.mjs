import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const REQUIREMENTS_KEYS = ["type", "schema", "id", "revision", "status", "project_root"];
export const PLAN_KEYS = ["type", "schema", "id", "revision", "status", "requirements_hash", "project_root", "investigation_host", "execution_host"];
export const REQUIREMENTS_HEADINGS = ["需求清单", "范围外", "假设", "待确认问题"];
export const PLAN_HEADINGS = ["总体架构与关键决策", "任务分解", "子 agent 编排", "集成步骤", "验证", "风险与回退"];
export const REQUIREMENT_COLUMNS = ["编号", "需求描述", "优先级", "验收标准"];
export const PRIORITIES = ["必须", "应该", "可选"];
export const ARCHITECTURE_LABELS = ["架构", "决策", "理由", "放弃的方案"];
export const TASK_LABELS = ["需求", "依赖", "执行者", "动作", "完成条件", "检查", "不可逆"];
export const AGENT_LABELS = ["拆分理由", "目标", "输入", "输出格式", "输出位置", "接口约定", "验收标准", "禁止事项", "需求"];
export const VERIFICATION_COLUMNS = ["编号", "结论", "证据"];
export const VERDICTS = ["通过", "未通过", "无法验证"];
export const AMENDMENT_KINDS = ["unverifiable", "acceptance"];
const AMENDMENTS_FILE = "requirements-amendments.json";
const AMENDMENT_ITEM_KEYS = ["id", "kind", "text", "confirmed_at"];
const UNVERIFIABLE_LINE = /^\s*(?:[-*+]\s*)?无法取证[:：]\s*(R[1-9][0-9]*)\b/;
const FORBIDDEN_FIELD = /^\s*(?:[-*+]\s*)?(?:model|provider|thinking|fallback(?:models?)?|runtime(?:\s+evidence)?|evidence)\s*[:：=]/i;
const NONE = /^(?:none|empty|nil|n\/a|na|null|无|无未决问题|暂无|无待确认问题|没有|无额外内容|无未决事项|待确认问题[：:]\s*无|无问题)$/i;
const SHA256 = /^[a-f0-9]{64}$/;

function hasPath(path) {
  try { lstatSync(path); return true; } catch (error) { if (error?.code === "ENOENT") return false; throw error; }
}
function readBounded(taskDir, name) {
  const path = join(taskDir, name);
  assert(hasPath(path), `${name} is missing`);
  const info = lstatSync(path);
  assert(info.isFile(), `${name} must be a regular file, not a symlink`);
  assert.equal(realpathSync(path), join(realpathSync(taskDir), name), `${name} must stay inside task directory`);
  assert(info.size <= 2 * 1024 * 1024, `${name} exceeds 2 MiB`);
  return readFileSync(path);
}
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const lines = (text) => text.split(/\r?\n/);
const meaningful = (text) => lines(text).map((line) => line.replace(/^\s*<!--.*-->\s*$/, "").trim()).filter((line) => line && !/^[-*+]\s*$/.test(line));
const normalized = (text) => meaningful(text).map((line) => line.replace(/^[-*+]\s+/, "").replace(/[`*_]/g, "").replace(/[.!。！]+$/, "").trim()).filter(Boolean);
const hasContent = (text) => normalized(text).some((line) => !NONE.test(line));

function parseFrontmatter(markdown, doc, keys, schema) {
  const all = lines(markdown);
  assert.equal(all[0], "---", `${doc} must start with frontmatter`);
  const end = all.indexOf("---", 1);
  assert(end > 0, `${doc} frontmatter is not closed`);
  const meta = {};
  const seen = [];
  for (const line of all.slice(1, end)) {
    const match = line.match(/^([a-z_]+):\s*(.+)$/);
    assert(match, "Frontmatter must use key: JSON-literal lines");
    const [, key, literal] = match;
    assert(!Object.hasOwn(meta, key), `Duplicate frontmatter key: ${key}`);
    try { meta[key] = JSON.parse(literal); } catch { assert.fail(`Invalid JSON literal for frontmatter key: ${key}`); }
    if (key === "schema") assert.equal(literal.trim(), String(schema), `schema must be integer literal ${schema}`);
    seen.push(key);
  }
  assert.deepEqual(seen, keys, `${doc} frontmatter keys/order are not canonical`);
  return { meta, body: all.slice(end + 1).join("\n") };
}

function validateCommonMeta(meta, type, schema, doc) {
  assert.equal(meta.type, type, `Invalid ${doc} type`);
  assert.equal(meta.schema, schema, `Unsupported ${doc} schema`);
  assert(typeof meta.id === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(meta.id), "Invalid id");
  assert(Number.isInteger(meta.revision) && meta.revision >= 1, "Invalid revision");
  assert(["ready", "blocked"].includes(meta.status), "Invalid status");
  assert(typeof meta.project_root === "string" && isAbsolute(meta.project_root), "project_root must be absolute");
}

function splitSections(body, headings, doc) {
  const rows = lines(body);
  const found = [];
  for (const [index, line] of rows.entries()) {
    const match = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (match && match[1].length === 2) {
      const cleanName = match[2].trim().replace(/[*_\`]/g, "").replace(/[:：]$/, "").trim();
      found.push({ index, name: cleanName });
    }
  }
  assert.deepEqual(found.map(({ name }) => name), headings, `${doc} body headings/order are not canonical`);
  return new Map(found.map(({ index, name }, position) => [name, rows.slice(index + 1, found[position + 1]?.index ?? rows.length).join("\n")]));
}

function cells(row) { return row.slice(1, -1).split("|").map((cell) => cell.trim()); }
function parseTable(text, columns, name) {
  const rows = meaningful(text);
  assert(rows.every((row) => row.startsWith("|") && row.endsWith("|")), `${name} must contain only a table`);
  assert(rows.length >= 3, `${name} needs a header, a separator and at least one row`);
  assert.deepEqual(cells(rows[0]), columns, `${name} columns are not canonical`);
  assert(cells(rows[1]).length === columns.length && cells(rows[1]).every((cell) => /^:?-+:?$/.test(cell)), `${name} separator row is invalid`);
  return rows.slice(2).map((row) => {
    const values = cells(row);
    assert.equal(values.length, columns.length, `${name} row must have ${columns.length} cells`);
    return values;
  });
}

export function validateRequirements(markdown) {
  const { meta, body } = parseFrontmatter(markdown, "REQUIREMENTS.md", REQUIREMENTS_KEYS, 1);
  validateCommonMeta(meta, "pi-requirements", 1, "REQUIREMENTS.md");
  const sections = splitSections(body, REQUIREMENTS_HEADINGS, "REQUIREMENTS.md");
  const requirements = parseTable(sections.get("需求清单"), REQUIREMENT_COLUMNS, "需求清单").map(([id, description, priority, acceptance]) => {
    assert(/^R[1-9][0-9]*$/.test(id), `Invalid requirement id: ${id}`);
    assert(description, `Requirement ${id} has empty 需求描述`);
    assert(PRIORITIES.includes(priority), `Requirement ${id} has invalid 优先级`);
    assert(acceptance, `Requirement ${id} has empty 验收标准`);
    return { id, description, priority, acceptance };
  });
  assert.equal(new Set(requirements.map(({ id }) => id)).size, requirements.length, "Duplicate requirement id");
  for (const name of ["范围外", "假设"]) assert(meaningful(sections.get(name)).length > 0, `${name} must not be empty`);
  const questions = hasContent(sections.get("待确认问题"));
  if (meta.status === "ready") assert(!questions, "Ready REQUIREMENTS.md has unresolved 待确认问题");
  else assert(questions, "Blocked REQUIREMENTS.md must list 待确认问题");
  return { meta, requirements, assumptions: sections.get("假设") };
}

// Requirements the planner listed under 假设 as lacking authorized evidence ("无法取证：R#"); the parent asks the user about each.
export function unverifiableProposals(assumptions, requirements) {
  const known = new Set(requirements.map(({ id }) => id));
  const found = lines(assumptions).flatMap((line) => line.match(UNVERIFIABLE_LINE)?.[1] ?? []).filter((id) => known.has(id));
  return [...new Set(found)].sort(byOrder);
}

function labelled(text, labels) {
  const found = new Map();
  const pattern = new RegExp(`^\\s*(?:[-*+]|\\d+\\.)?\\s*[*_\`]*(${labels.join("|")})[*_\`]*\\s*[:：]\\s*(.*)$`);
  let current;
  for (const line of lines(text)) {
    const match = line.match(pattern);
    if (match) { current = [match[2].trim()]; found.set(match[1], [...(found.get(match[1]) ?? []), current]); }
    else if (current && line.trim()) current.push(line.trim());
  }
  return new Map([...found].map(([label, items]) => [label, items.map((item) => item.join(" ").trim())]));
}

function blocks(text, kind, labels, what) {
  const rows = lines(text);
  const heading = new RegExp(`^\\s{0,3}#{2,4}\\s*[*_\`]*(${kind}[0-9]+)[*_\`]*\\s*(?:[—–\\-:\\. ]|\\s+)\\s*(\\S.*?)\\s*$`);
  const starts = rows.flatMap((row, index) => (heading.test(row) ? [index] : []));
  return starts.map((start, position) => {
    const end = starts[position + 1] ?? rows.length;
    const [, id, title] = rows[start].match(heading);
    const values = labelled(rows.slice(start + 1, end).join("\n"), labels);
    const one = {};
    for (const label of labels) {
      const items = values.get(label) ?? [];
      assert(items.length > 0, `${what} ${id} missing ${label}`);
      assert(items.length === 1, `${what} ${id} duplicates ${label}`);
      assert(items[0], `${what} ${id} has empty ${label}`);
      one[label] = items[0];
    }
    return { id, title, text: rows.slice(start, end).join("\n").trim(), values: one };
  });
}

function ids(value, pattern, what) {
  const clean = value.replace(/[`*\[\]]/g, "").trim();
  if (NONE.test(clean)) return [];
  return clean.split(/[\s,，、;；]+/).filter(Boolean).map((item) => { assert(pattern.test(item), `${what} has invalid id: ${item}`); return item; });
}
const order = (id) => Number(id.slice(1));
const byOrder = (a, b) => order(a) - order(b);

function normalizePaths(value) {
  const clean = value.replace(/`/g, "").trim();
  if (NONE.test(clean)) return [];
  return clean.split(/[,，;；]/).map((item) => item.trim().replace(/^\.\//, "").replace(/\/+$/, "")).filter(Boolean);
}
const overlaps = (left, right) => left === right || left.startsWith(right + "/") || right.startsWith(left + "/");

function levels(graph, label) {
  const level = new Map();
  const visiting = new Set();
  const visit = (id) => {
    if (level.has(id)) return level.get(id);
    assert(!visiting.has(id), label);
    visiting.add(id);
    const value = Math.max(-1, ...[...graph.get(id)].map(visit)) + 1;
    visiting.delete(id);
    level.set(id, value);
    return value;
  };
  for (const id of graph.keys()) visit(id);
  return level;
}

export function validatePlan(markdown, requirements, requirementsHash) {
  const { meta, body } = parseFrontmatter(markdown, "PLAN.md", PLAN_KEYS, 2);
  validateCommonMeta(meta, "pi-plan", 2, "PLAN.md");
  assert(SHA256.test(meta.requirements_hash), "Invalid requirements_hash");
  for (const key of ["investigation_host", "execution_host"]) assert(typeof meta[key] === "string" && meta[key].trim(), `${key} must be non-empty`);
  for (const line of lines(body)) assert(!FORBIDDEN_FIELD.test(line), "PLAN.md contains adapter/runtime field");
  const sections = splitSections(body, PLAN_HEADINGS, "PLAN.md");
  if (meta.status === "blocked") return { meta };
  assert.equal(meta.requirements_hash, requirementsHash, "PLAN.md requirements_hash does not match REQUIREMENTS.md");
  for (const name of PLAN_HEADINGS) assert(meaningful(sections.get(name)).length > 0, `PLAN.md section ${name} is empty`);
  const architecture = labelled(sections.get("总体架构与关键决策"), ARCHITECTURE_LABELS);
  for (const label of ARCHITECTURE_LABELS) assert((architecture.get(label) ?? []).some(Boolean), `总体架构与关键决策 requires ${label}`);

  const known = new Set(requirements.map(({ id }) => id));
  const tasks = blocks(sections.get("任务分解"), "T", TASK_LABELS, "Task");
  assert(tasks.length > 0, "任务分解 must contain at least one task");
  const agents = blocks(sections.get("子 agent 编排"), "A", AGENT_LABELS, "Agent");
  assert(agents.length > 0, "子 agent 编排 must contain at least one agent");
  for (const [items, what] of [[tasks, "task"], [agents, "agent"]]) assert.equal(new Set(items.map(({ id }) => id)).size, items.length, `Duplicate ${what} id`);
  const taskIds = new Set(tasks.map(({ id }) => id));
  const agentIds = new Set(agents.map(({ id }) => id));

  const taskDeps = new Map();
  const owner = new Map();
  const covered = new Set();
  for (const task of tasks) {
    const need = ids(task.values["需求"], /^R[1-9][0-9]*$/, `Task ${task.id} 需求`);
    assert(need.length > 0, `Task ${task.id} has empty 需求`);
    for (const id of need) { assert(known.has(id), `Task ${task.id} references unknown requirement ${id}`); covered.add(id); }
    task.requirements = need;
    const deps = ids(task.values["依赖"], /^T[0-9]+$/, `Task ${task.id} 依赖`);
    for (const dep of deps) { assert(dep !== task.id, `Task ${task.id} depends on itself`); assert(taskIds.has(dep), `Task ${task.id} depends on unknown task ${dep}`); }
    taskDeps.set(task.id, new Set(deps));
    const [agent, ...extra] = ids(task.values["执行者"], /^A[0-9]+$/, `Task ${task.id} 执行者`);
    assert(agent && !extra.length, `Task ${task.id} needs exactly one 执行者`);
    assert(agentIds.has(agent), `Task ${task.id} owner agent ${agent} is not declared`);
    owner.set(task.id, agent);
    const flag = task.values["不可逆"].replace(/[`*]/g, "").trim();
    assert(flag === "否" || flag.startsWith("是"), `Task ${task.id} 不可逆 must be 否 or start with 是`);
    task.irreversible = flag !== "否";
  }
  levels(taskDeps, "Task dependencies contain a cycle");
  for (const { id, priority } of requirements) if (priority !== "可选") assert(covered.has(id), `Requirement ${id} (${priority}) is not covered by any task`);

  const upstream = new Map(agents.map(({ id }) => [id, new Set()]));
  for (const task of tasks) for (const dep of taskDeps.get(task.id)) if (owner.get(dep) !== owner.get(task.id)) upstream.get(owner.get(task.id)).add(owner.get(dep));
  const level = levels(upstream, "Agent dependencies contain a cycle; split or reassign tasks");
  const waves = [];
  for (const agent of agents) (waves[level.get(agent.id)] ??= []).push(agent.id);
  for (const agent of agents) {
    const mine = tasks.filter((task) => owner.get(task.id) === agent.id);
    assert(mine.length > 0, `Agent ${agent.id} has no task`);
    const declared = ids(agent.values["需求"], /^R[1-9][0-9]*$/, `Agent ${agent.id} 需求`).sort();
    const derived = [...new Set(mine.flatMap((task) => task.requirements))].sort();
    assert.deepEqual(declared, derived, `Agent ${agent.id} 需求 must equal the union of its task 需求`);
    agent.tasks = mine;
    agent.outputs = normalizePaths(agent.values["输出位置"]);
  }
  for (const wave of waves) {
    wave.sort(byOrder);
    for (const [index, left] of wave.entries()) for (const right of wave.slice(index + 1)) {
      const a = agents.find(({ id }) => id === left).outputs;
      const b = agents.find(({ id }) => id === right).outputs;
      assert(!a.some((x) => b.some((y) => overlaps(x, y))), `Agents ${left} and ${right} run in the same wave but write overlapping paths`);
    }
  }
  const sorted = [...agents].sort((a, b) => byOrder(a.id, b.id));
  return {
    meta,
    orchestration: {
      waves,
      agents: Object.fromEntries(sorted.map((agent) => [agent.id, {
        title: agent.title,
        brief: agent.text,
        tasks: agent.tasks.map((task) => ({ id: task.id, title: task.title, block: task.text, irreversible: task.irreversible })),
        upstream: [...upstream.get(agent.id)].sort(byOrder),
        gated: agent.tasks.some((task) => task.irreversible),
        outputs: agent.outputs,
      }])),
      integration: { required: hasContent(sections.get("集成步骤")), text: sections.get("集成步骤").trim() },
      verification: sections.get("验证").trim(),
    },
  };
}

export function validateVerification(markdown, requirements, amendments = []) {
  const rows = lines(markdown);
  const start = rows.findIndex((row) => /^\s{0,3}##\s+逐条验收\s*#*\s*$/.test(row));
  assert(start >= 0, "verification.md needs a 逐条验收 section");
  const next = rows.findIndex((row, index) => index > start && /^\s{0,3}##\s/.test(row));
  const table = parseTable(rows.slice(start + 1, next < 0 ? rows.length : next).join("\n"), VERIFICATION_COLUMNS, "逐条验收");
  const verdicts = new Map();
  for (const [id, verdict, evidence] of table) {
    assert(requirements.some((item) => item.id === id), `Verification row references unknown requirement ${id}`);
    assert(!verdicts.has(id), `Duplicate verification row: ${id}`);
    assert(VERDICTS.includes(verdict), `Requirement ${id} has invalid 结论`);
    assert(evidence, `Requirement ${id} has empty 证据`);
    verdicts.set(id, verdict);
  }
  for (const { id } of requirements) assert(verdicts.has(id), `Verification is missing requirement ${id}`);
  const unverifiable = new Set(amendments.filter(({ kind }) => kind === "unverifiable").map(({ id }) => id));
  const required = (item) => item.priority !== "可选";
  const failed = requirements.filter(({ id }) => verdicts.get(id) !== "通过").map(({ id }) => id);
  const declared = requirements.filter((item) => required(item) && unverifiable.has(item.id) && verdicts.get(item.id) === "无法验证").map(({ id }) => id);
  const blocking = requirements.filter((item) => required(item) && verdicts.get(item.id) !== "通过" && !declared.includes(item.id)).map(({ id }) => id);
  return { complete: true, status: blocking.length ? "has-failures" : declared.length ? "required-passed-except-declared" : "all-required-passed", failed, blocking, declared };
}

const projectBinding = (meta, doc) => assert.equal(meta.project_root, realpathSync(process.cwd()), `${doc} project_root does not match workflow workspace`);

function loadRequirements(taskDir) {
  assert(isAbsolute(taskDir), "Task directory must be absolute");
  assert(hasPath(taskDir) && lstatSync(taskDir).isDirectory(), "Task directory must be a real directory");
  const bytes = readBounded(taskDir, "REQUIREMENTS.md");
  const parsed = validateRequirements(bytes.toString("utf8"));
  projectBinding(parsed.meta, "REQUIREMENTS.md");
  return { ...parsed, hash: hash(bytes), path: resolve(join(taskDir, "REQUIREMENTS.md")) };
}

export function checkRequirements(taskDir, expectedHash) {
  const loaded = loadRequirements(taskDir);
  if (expectedHash !== undefined) {
    assert.equal(loaded.hash, expectedHash, "REQUIREMENTS.md changed after verification");
    assert(loaded.meta.status === "ready", "REQUIREMENTS.md is blocked");
  }
  return { ready: loaded.meta.status === "ready", status: loaded.meta.status, hash: loaded.hash, requirementsPath: loaded.path, unverifiable: unverifiableProposals(loaded.assumptions, loaded.requirements) };
}

export function confirmRequirements(taskDir) {
  const loaded = loadRequirements(taskDir);
  assert(loaded.meta.status === "ready", "REQUIREMENTS.md is blocked");
  const path = join(taskDir, "requirements-confirmation.json");
  const value = { schema: 1, requirements_hash: loaded.hash, confirmed_at: new Date().toISOString() };
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", { flag: "wx" });
  return { confirmed: true, hash: loaded.hash, confirmationPath: resolve(path) };
}

function readConfirmation(taskDir, requirementsHash) {
  const value = JSON.parse(readBounded(taskDir, "requirements-confirmation.json").toString("utf8"));
  assert.deepEqual(Object.keys(value), ["schema", "requirements_hash", "confirmed_at"], "requirements-confirmation.json fields are not canonical");
  assert.equal(value.schema, 1, "Unsupported requirements-confirmation.json schema");
  assert(!Number.isNaN(Date.parse(value.confirmed_at)), "Invalid confirmed_at");
  assert.equal(value.requirements_hash, requirementsHash, "Requirements changed after confirmation");
}

export function checkConfirmation(taskDir) {
  const requirements = loadRequirements(taskDir);
  assert(requirements.meta.status === "ready", "REQUIREMENTS.md is blocked");
  readConfirmation(taskDir, requirements.hash);
  return { confirmed: true, hash: requirements.hash };
}

// requirements-amendments.json: per-requirement amendments the user approved after the freeze, bound to the requirements hash.
function readAmendments(taskDir, loaded) {
  if (!hasPath(join(taskDir, AMENDMENTS_FILE))) return [];
  const value = JSON.parse(readBounded(taskDir, AMENDMENTS_FILE).toString("utf8"));
  assert.deepEqual(Object.keys(value), ["schema", "requirements_hash", "items"], `${AMENDMENTS_FILE} fields are not canonical`);
  assert.equal(value.schema, 1, `Unsupported ${AMENDMENTS_FILE} schema`);
  assert.equal(value.requirements_hash, loaded.hash, "Requirements changed after amendment");
  assert(Array.isArray(value.items), `${AMENDMENTS_FILE} items must be an array`);
  const seen = new Set();
  for (const item of value.items) {
    assert.deepEqual(Object.keys(item), AMENDMENT_ITEM_KEYS, "Amendment fields are not canonical");
    assert(loaded.requirements.some(({ id }) => id === item.id), `Amendment references unknown requirement ${item.id}`);
    assert(!seen.has(item.id), `Duplicate amendment: ${item.id}`);
    seen.add(item.id);
    assert(AMENDMENT_KINDS.includes(item.kind), `Amendment ${item.id} has invalid kind`);
    assert(typeof item.text === "string" && item.text.trim(), `Amendment ${item.id} has empty text`);
    assert(!Number.isNaN(Date.parse(item.confirmed_at)), `Amendment ${item.id} has invalid confirmed_at`);
  }
  return value.items;
}

export function loadAmendments(taskDir) {
  const loaded = loadRequirements(taskDir);
  readConfirmation(taskDir, loaded.hash);
  return readAmendments(taskDir, loaded);
}

export function amendRequirements(taskDir, id, kind, text) {
  const loaded = loadRequirements(taskDir);
  assert(loaded.meta.status === "ready", "REQUIREMENTS.md is blocked");
  readConfirmation(taskDir, loaded.hash);
  assert(loaded.requirements.some((item) => item.id === id), `Unknown requirement ${id}`);
  assert(AMENDMENT_KINDS.includes(kind), `Amendment kind must be ${AMENDMENT_KINDS.join(" or ")}`);
  assert(typeof text === "string" && text.trim(), "Amendment text must not be empty");
  const items = [...readAmendments(taskDir, loaded).filter((item) => item.id !== id), { id, kind, text: text.trim(), confirmed_at: new Date().toISOString() }]
    .sort((a, b) => byOrder(a.id, b.id));
  const path = join(taskDir, AMENDMENTS_FILE);
  const staged = `${path}.${process.pid}.tmp`;
  writeFileSync(staged, JSON.stringify({ schema: 1, requirements_hash: loaded.hash, items }, null, 2) + "\n", { flag: "wx" });
  renameSync(staged, path);
  return { amended: true, id, kind, amendmentsPath: resolve(path), count: items.length };
}

export function checkPlan(taskDir, expectedHash) {
  const requirements = loadRequirements(taskDir);
  assert(requirements.meta.status === "ready", "REQUIREMENTS.md is blocked");
  readConfirmation(taskDir, requirements.hash);
  const bytes = readBounded(taskDir, "PLAN.md");
  const validated = validatePlan(bytes.toString("utf8"), requirements.requirements, requirements.hash);
  projectBinding(validated.meta, "PLAN.md");
  for (const key of ["investigation_host", "execution_host"]) assert.equal(validated.meta[key], hostname(), `PLAN.md ${key} does not match Agent runtime host`);
  const result = { ready: validated.meta.status === "ready", status: validated.meta.status, hash: hash(bytes), planPath: resolve(join(taskDir, "PLAN.md")) };
  if (expectedHash !== undefined) {
    assert.equal(result.hash, expectedHash, "PLAN.md changed after verification");
    assert(result.ready, "PLAN.md is blocked");
  }
  return { result, orchestration: validated.orchestration, requirementsHash: requirements.hash };
}

export function orchestrate(taskDir) {
  const frozen = JSON.parse(readBounded(taskDir, "plan-check.json").toString("utf8"));
  assert(SHA256.test(frozen.hash ?? ""), "plan-check.json has no frozen hash");
  const { result, orchestration, requirementsHash } = checkPlan(taskDir, frozen.hash);
  return { planPath: result.planPath, planHash: result.hash, requirementsHash, ...orchestration };
}

// Light lane: the confirmed requirements are the work order for one implementer; no playbook is written.
export function checkLight(taskDir, expectedHash) {
  const loaded = loadRequirements(taskDir);
  assert(loaded.meta.status === "ready", "REQUIREMENTS.md is blocked");
  readConfirmation(taskDir, loaded.hash);
  assert(!hasPath(join(taskDir, "PLAN.md")), "PLAN.md exists; use the full lane");
  if (expectedHash !== undefined) assert.equal(loaded.hash, expectedHash, "REQUIREMENTS.md changed after verification");
  return { loaded, result: { ready: true, status: "ready", hash: loaded.hash, requirementsPath: loaded.path } };
}

export function lightOrchestration(taskDir) {
  const { loaded } = checkLight(taskDir);
  const list = loaded.requirements.map(({ id, description, priority, acceptance }) => `- ${id}（${priority}）${description}\n  验收：${acceptance}`).join("\n");
  const task = ["### T1 — 按需求清单实现并验证全部需求", `- 需求: ${loaded.requirements.map(({ id }) => id).join(", ")}`, "- 依赖: 无", "- 执行者: A1", "- 动作: 实现每条需求；改动限于完成需求所必需的文件", "- 完成条件: 每条需求的验收标准成立", "- 检查: 按每条验收标准取得授权内的证据", "- 不可逆: 否（遇到不可逆操作暂停并请求人工确认）"].join("\n");
  return {
    lane: "light",
    requirementsPath: loaded.path,
    requirementsHash: loaded.hash,
    waves: [["A1"]],
    agents: { A1: { title: "单实现者", brief: `### A1 — 单实现者\n- 目标: 实现并验证需求清单中的全部需求\n- 需求清单:\n${list}`, tasks: [{ id: "T1", title: "按需求清单实现并验证全部需求", block: task, irreversible: false }], upstream: [], gated: false, outputs: [] } },
    integration: { required: false, text: "无" },
    verification: "按需求清单逐条核查验收标准；核对执行者报告引用的真实文件、命令输出与输入身份，缺证据、输入漂移或高风险项针对性复跑。",
  };
}

export function verifyReport(taskDir) {
  const requirements = loadRequirements(taskDir);
  const amendments = readAmendments(taskDir, requirements);
  const bytes = readBounded(taskDir, "verification.md");
  return { ...validateVerification(bytes.toString("utf8"), requirements.requirements, amendments), hash: hash(bytes), verificationPath: resolve(join(taskDir, "verification.md")) };
}

function invokedAsCli() {
  if (!process.argv[1]) return false;
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

if (invokedAsCli()) {
  try {
    const [mode, taskDir, ...rest] = process.argv.slice(2);
    const modes = {
      requirements: () => checkRequirements(taskDir, rest[0]),
      confirm: () => confirmRequirements(taskDir),
      amend: () => amendRequirements(taskDir, ...rest),
      plan: () => checkPlan(taskDir, rest[0]).result,
      light: () => checkLight(taskDir, rest[0]).result,
      orchestrate: () => orchestrate(taskDir),
      verify: () => verifyReport(taskDir),
    };
    assert(modes[mode] && taskDir && (mode === "amend" ? rest.length === 3 : rest.length <= 1), "Usage: node check-plan.mjs requirements|confirm|plan|light|orchestrate|verify <task-directory> [expected-sha256] | amend <task-directory> <R-id> unverifiable|acceptance <text>");
    console.log(JSON.stringify(modes[mode]()));
  } catch (error) {
    console.error(`Plan rejected: ${error.message}`);
    process.exitCode = 1;
  }
}
