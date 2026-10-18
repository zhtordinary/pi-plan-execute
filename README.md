# pi-plan-execute

两阶段规划与编排执行工作流，触发入口为 `/skill:plan-execute`。面向复杂或多步骤任务，通过「需求清单 ➔ 用户确认 ➔ 执行方案 ➔ 分工执行 ➔ 独立验收」确保可控交付。

## 核心流程

1. **需求梳理**：`custom-planner` 提炼需求清单并停下等用户确认，可走单一作者轻量通道（`--light`）。
2. **冻结确认**：用户确认后写入哈希锁，防止执行中需求漂移。
3. **编排执行**：`custom-executor` 按依赖图波次并行执行，遇不可逆操作主动暂停请示。
4. **独立验收**：未参与编写的 `custom-qa` 对照需求逐项验证打勾。

## 目录索引

| 文件/文档 | 职责说明 |
| --- | --- |
| `skills/plan-execute/SKILL.md` | 操作指南：包含阶段命令、用户确认、断点续跑与异常恢复 |
| `skills/plan-execute/launch.mjs` | 任务启动器：根据 `input.json` 生成自包含的 `runner.<phase>.js` |
| `skills/plan-execute/check-plan.mjs` | 门禁校验器：验证需求完整性、哈希锁、依赖环与波次推导 |
| `skills/plan-execute/workflow.js` | 阶段工作流：驱动子 Agent 执行、网络中断重试与验收门禁 |
| `~/Sync/pi-state/agent/PLAN-CONTRACT.md` | 跨端契约：文档格式规范、准入规则与状态定义（版本记录见 `CHANGELOG.md`） |

## 快速回归

```bash
node ~/Sync/pi-state/agent/packages/pi-plan-execute/test.mjs
```
