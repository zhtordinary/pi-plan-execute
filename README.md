# pi-plan-execute

Two-stage planning and execution workflow for Pi and pi-subagents. Use `/skill:plan-execute` for requirements, confirmation, execution and independent verification.

## Usage

The package includes the `plan-execute` Skill and the shared `PLAN-CONTRACT.md` reference. The `--light` lane is the default for most tasks; the full orchestration lane is available when independent write boundaries require it.

## Development files

| File | Purpose |
| --- | --- |
| `skills/plan-execute/SKILL.md` | Operating guide, confirmation, resume and recovery rules |
| `skills/plan-execute/launch.mjs` | Generates a self-contained phase runner |
| `skills/plan-execute/check-plan.mjs` | Validates requirements, hashes, dependencies and waves |
| `skills/plan-execute/workflow.js` | Runs the phases and independent acceptance gate |
| `contract/PLAN-CONTRACT.md` | Public copy of the cross-entry document contract |
| `CHANGELOG.md` | Release history |
| `test.mjs` | Offline regression suite |

## Quick regression

```bash
node test.mjs
```
