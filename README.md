# OMP Test Skills

两个 Oh My Pi（OMP）角色，六个可独立调用的测试技能。日常用两个会话分别开发和验收，角色按需选择技能。

## 先用两个角色

使用当前 `main` 分支。在本仓根目录启动 OMP，或将 [.omp/agents/](.omp/agents/)、[.omp/skills/](.omp/skills/) 和[角色选择说明](.omp/AGENTS.md)合入业务仓的 `.omp/`。已有同名文件时合并内容，保留业务仓约定。下方 v0.1.0 发布包只包含六个技能。

**会话一 · [开发](.omp/agents/feature-dev.md)**

> 用开发角色做这张需求卡。需求在〈需求入口〉，业务仓在〈仓库位置〉。

先一起看验收标准（AC）和代表性用例，确认后再评审技术方案与测试分层。方案通过后，开发 Agent 编码、自测，分别交付给 QA 的客观信息和开发报告。

**会话二 · [独立 QA](.omp/agents/independent-qa.md)**

> 用独立 QA 角色验收这张卡。需求和已确认 AC 在〈入口〉，待测版本是〈提交或构建〉。

另开空白会话。QA 先独立推导预期，再核对实际变更、业务结果、适用标准及旧功能，最后对照开发测试并直接汇报。日常会话沿用当前权限。严格盲评还需单独控制可见材料和执行环境。

[两阶段流程、AC 评审表和报告示例](OMP两阶段开发与独立验证.md) · [预约改期演练](示例/预约改期/两阶段演练.md)

## 按需单独使用六个技能

| 想解决的问题 | OMP 指令 | 交付内容 |
| --- | --- | --- |
| 改动影响到哪里，哪些可以少测？ | [`/skill:test-scope`](.omp/skills/test-scope/SKILL.md) | 风险、证据、补测与排除理由，支持续查和复核 |
| 哪组数据最能区分对错？ | [`/skill:test-design`](.omp/skills/test-design/SKILL.md) | 覆盖目标、场景和单独列出的预期 |
| 现有用例漏了什么？ | [`/skill:test-review`](.omp/skills/test-review/SKILL.md) | 独立预期、漏测与错误断言的修订建议 |
| 哪种错误实现仍能通过？ | [`/skill:test-challenge`](.omp/skills/test-challenge/SKILL.md) | 能骗过现有检查的反例与最小补强方案 |
| 重试、乱序、并发会破坏什么规则？ | [`/skill:test-invariants`](.omp/skills/test-invariants/SKILL.md) | 有限状态模型、反例路径与实现回放 |
| 从用户视角能发现什么？ | [`/skill:test-exploration`](.omp/skills/test-exploration/SKILL.md) | 探索任务书、黑盒观察、灰盒核实与回归候选 |

### 只加载技能

下载 [v0.1.0](https://github.com/BaiYunfeiii/omp-test-skills/releases/tag/v0.1.0) 的 ZIP 并解压，或克隆本仓库。在业务代码仓根目录启动 OMP，指定解压目录中的 `.omp/skills`。例如技能包放在当前业务仓的同级目录时，PowerShell 可以这样启动。

```powershell
omp --skill ../omp-test-skills-0.1.0/.omp/skills
```

也可将需要的 `test-*` 目录完整复制到业务仓的 `.omp/skills/`，保留其中的 `references/` 和 `scripts/`。已有同名技能时先核对差异。在业务仓内用 `omp skill list . --json` 查看已复制的技能。

### 单独调用示例

在 OMP 中输入以下任意一条。把材料路径换成相对当前业务仓的实际路径。

```text
/skill:test-scope 阅读 PRD.md 和本次改动，列出需要验证的业务结果、排除依据和还缺哪些证据。只读分析。
```

```text
/skill:test-design 只读 PRD.md。按业务风险设计用例，把场景和作者预期分开。
```

```text
/skill:test-challenge 阅读 PRD.md 和现有测试，找出一个能让错误实现通过的例子。只做纸面推演。
```

需要独立评审时，先在仅含需求依据的会话中推导目标，再提供场景和作者预期。黑盒探索只在授权的测试环境操作，首轮只给任务书和必要的测试入口。

## 按需使用辅助工具

- **范围调查**可用 OMP 内置 LSP 和 JS Eval 收集引用、分页和[清单对账](.omp/skills/test-scope/references/lite.md)。项目需已配置相应语言服务器。没有 LSP 时可使用文字清单。
- **用例设计**附带[覆盖复算工具](.omp/skills/test-design/references/model.md)。需要与独立评审者交换结构化用例时，同时加载 `test-design` 和 `test-review`。
- **Web 探索**可用 [playwright-cli](.omp/skills/test-exploration/references/browser.md) 和[文件交接工具](.omp/skills/test-exploration/references/charter.md)。模型检查与实现回放使用项目已有的模型工具和隔离环境。

技能说明为中文。加载与指令解析使用 OMP 19.7.1 核验，命令行辅助脚本使用 Node.js 22。预约改期演练仅含合成数据。仓库不含模型、浏览器或语言服务器。范围对账只检查调查记录，产品是否通过仍须用实际测试结果判断。
