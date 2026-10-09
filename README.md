# pi-plan-execute

「需求清单 → 执行手册 → 编排执行 → 独立验收」工作流，入口 `/skill:plan-execute`。`custom-planner` 先交需求清单并停下等用户确认，再写自包含的执行手册；`custom-executor` 按依赖图分波次执行，未参与执行的 `custom-qa` 对照需求清单逐条验收。单一写入边界的任务可走轻量通道（`--light`），确认需求后直接由一个实现者执行。

| 文件 | 职责 |
| --- | --- |
| `skills/plan-execute/SKILL.md` | 操作流程：通道选择、预检、启动、需求修订、失败与恢复、验收 |
| `skills/plan-execute/check-plan.mjs` | 校验器与派生：`requirements`、`confirm`、`amend`、`plan`、`light`、`orchestrate`、`verify` |
| `skills/plan-execute/launch.mjs` | 读取任务目录的 `input.json`，写出自包含的 `runner.<phase>.js` |
| `skills/plan-execute/workflow.js` | 三个阶段 `requirements`、`plan`、`execute` 的原生 workflow |

语义契约（文档格式、准入规则、编排派生、状态词汇）在共享的 `~/Sync/pi-state/agent/PLAN-CONTRACT.md`，Pi 与 ChatGPT 两个入口共用；版本变化见 `CHANGELOG.md`。全局 Agent `custom-planner` / `custom-executor` / `custom-qa` 管理模型、thinking、fallback、工具和角色方法，workflow 只传本次 request、cwd、规则/授权、output/gate 和原生 control。

## 回归

```bash
node ~/Sync/pi-state/agent/packages/pi-plan-execute/test.mjs
```

测试使用已安装的 Pi Skill loader 与 `pi-subagents`，模拟 planner/executor/验收员文本，不调用模型、不启动 Agent、不改用户配置。
