# Quick start and case library / 快速开始与案例库

## Quick start / 快速开始

Run these commands from the `piezocatalysis-lca-modeling/` directory with Python 3.11. They use the standard library and a fictional input. Choose a fresh CSV filename for each run.

进入 `piezocatalysis-lca-modeling/` 目录，使用 Python 3.11 执行以下两条命令。示例只需要标准库和合成输入。每次运行使用新的 CSV 文件名。

```sh
python scripts/experimental_foreground.py assets/examples/synthetic-foreground/case-a.json --inventory-csv piezo-demo-inventory.csv
python scripts/validate_inventory.py piezo-demo-inventory.csv
```

The first command prints a JSON report and writes the inventory by synthesis batch and treatment run. The second checks its CSV structure. To check the scaling, a dry yield of 5 g per batch gives 200 batches per kg of dry catalyst. Apparent aqueous removal is 10 mg per run, so the separate service of 100 mg apparent removal takes 10 runs and uses 1 kWh of ultrasound electricity. The example stops at the foreground inventory. Absolute impact results require reviewed background links and a calculation method.

第一条命令输出 JSON 报告，并按制备批次和处理次数写出清单。第二条校验 CSV 结构。手算时，每批产出 5 g 干催化剂，因此制备 1 kg 需要 200 批。每次处理表观去除 10 mg，因此单独核算表观去除 100 mg 的服务时，需处理 10 次、消耗超声电力 1 kWh。本例到前景清单为止。计算绝对环境影响还需审查背景连接并确认影响评价方法。

## Offline reproduction / 离线复现

Run the following commands from the Skill directory with Python 3.11. The diagnostic reports the local runtime and backend capabilities. The fictional comparison reports three foregrounds on the same 100 mg apparent aqueous removal basis.

在 Skill 目录用 Python 3.11 运行以下命令。诊断报告本机运行环境及后端能力。合成对照以 100 mg 水相表观去除为共同功能单位。

```sh
python scripts/piezolca.py doctor
python assets/examples/synthetic-mode-comparison/run_case.py
```

With default arguments, `doctor` reports the guarded openLCA check as `NOT_EVALUATED`. The example gives 3.00, 3.25 and 2.25 kWh/FU for PZC, PC and PPC respectively, with LCIA `NOT_RUN`. See the [case assumptions](../assets/examples/synthetic-mode-comparison/README.md). To check project relocation and offline recovery, use the [portable workflow example](workflow-portability.md).

`doctor` 默认将 openLCA 守护预检标为 `NOT_EVALUATED`。PZC、PC、PPC 的合成前景分别用电 3.00、3.25、2.25 kWh/FU，LCIA 状态为 `NOT_RUN`。[案例说明](../assets/examples/synthetic-mode-comparison/README.md)列明假设及手算依据。需要复现项目搬移和离线恢复时，运行[可迁移工作流示例](workflow-portability.md)。

For several cyclic foregrounds in one run, use the [batch reproduction example](../assets/examples/synthetic-cycles/README.md#批次复验--batch-reproduction). / 多个逐循环前景的统一复验，见[批次复验示例](../assets/examples/synthetic-cycles/README.md#批次复验--batch-reproduction)。

## Offline discovery / 离线识别

An external caller can read [assets/capabilities.json](../assets/capabilities.json) without importing the Skill, running `doctor` or starting an engine. `piezolca.capabilities/1` describes the software version and release stage, the supported Python range and eight native operations. Use a pinned archive, a locally approved interpreter and fixed argument lists. Never run text from a declaration. The [inspection example](../assets/examples/synthetic-capabilities/inspect_package.py) checks an archive and its extracted Skill from a separately trusted copy. It launches nothing.

外部调用方先核实独立保存的包摘要，再静态读取 `assets/capabilities.json`。使用已批准的解释器和本地参数白名单。声明中的路径相对 Skill 根目录，`python` 记录对接支持范围，`dependencies` 仅指八个命令离线所需的第三方 Python 包。精确锁定的 v2.7.0 正式包按原七命令读取。新版缺声明或版本、格式、路径、操作未获认可时停止，不按旧版尝试。

- `output` 列出原生格式，`schema_path` 为版本字段位置。`null` 表示顶层无版本字段，按命令核对 `required_fields`。`verify-batch --evidence` 才有 `summary.schema_version`。Read native fields without adding a version to older reports.
- `exit_codes` 解释分命令结果，`errors` 解释通用错误。退出 2 要分辨结构化结果和 stderr 用法错误。可用[只读计划](../assets/examples/synthetic-foreground/plan.json)复现 `PENDING`，只在副本中执行后续阶段。A valid delivery can still require review.
- 读写和依赖标志适用于默认离线路径。只有 `batch` 写新结果目录。`review` 的实时分项另需授权数据库与运行中的本机 IPC，遵守数据许可。Live checks have separate [requirements](research-review.md).
- `examples` 为样例输入。`verify-batch` 使用 `batch` 生成的结果目录，`verify-delivery` 使用其中的 `PC/delivery`。先用[配对清单](../assets/examples/synthetic-paired-water-service/paired-batch.json)预检，失败即停止。Use [screen-pair](../assets/examples/synthetic-paired-water-service/README.md) with a complete treated-water batch and a bound specification. The result separates operating eligibility, range evaluation and claim limits. Check `recommendations` against the original records. Equal priorities are ties. 补证建议仅针对本次配对和情景，依据变化后重新核验。 The v2.7.0 release cannot run this operation.

**PC / PPC**　已有完整处理水批次时，按[配对示例](../assets/examples/synthetic-paired-water-service/README.md)运行 `screen-pair`。只需核验时使用 `verify-batch`。跨版本复跑见[独立调用](../assets/examples/synthetic-capabilities/README.md)。

For a complete `/2` batch, use the paired example to compare operating electricity. For verification alone stop at `verify-batch`. Keep the original ZIP and its separate checksum record for cross-version replay.

## Case library / 案例库

| Goal / 目的 | Case / 案例 |
| --- | --- |
| Check dry yield, explicit units and synthesis/treatment scaling / 核对干基产率、量纲与制备及处理缩放 | [Experimental foregrounds / 实验前景](../assets/examples/synthetic-foreground/README.md), [treatment inventory / 处理清单](../assets/examples/synthetic-treatment/README.md) |
| Trace observations and preserve missing values or detection limits / 追溯观测，保留缺测与检出限 | [Evidence intake / 证据接入](../assets/examples/synthetic-intake/README.md), [evidence audit / 证据审查](../assets/examples/synthetic-evidence/README.md) |
| Compare PZC, PC and PPC on one fictional removal service / 在同一合成去除服务下对照 PZC、PC 和 PPC | [Three-mode foregrounds / 三种模式前景对照](../assets/examples/synthetic-mode-comparison/README.md) |
| Check catalyst continuity, censoring and service basis / 核对催化剂连续性、删失与服务基准 | [Cyclic foreground / 逐循环前景](../assets/examples/synthetic-cycles/README.md), [cycle service / 循环服务](../assets/examples/synthetic-cycle-service/README.md) |
| Model reported or net hydrogen peroxide production / 建模文献报告或净 H₂O₂ 产量 | [H₂O₂ foreground / H₂O₂ 前景](../assets/examples/synthetic-h2o2/README.md) |
| Review mappings and absolute LCIA / 审查背景映射和绝对 LCIA | [Mapping review / 映射审查](../assets/examples/synthetic-mapping-review/README.md), [openLCA mock IPC / openLCA 模拟 IPC](../assets/examples/synthetic-openlca/README.md), [IPC and engine scope / IPC 与引擎范围](backend-contract.md) |
| Define fixed scenarios, sample justified uncertainty or screen trade-offs / 定义确定性情景、抽样有依据的不确定性或筛查权衡 | [Uncertainty / 不确定性](../assets/examples/synthetic-uncertainty/README.md), [engineering scenarios / 工程情景](../assets/examples/synthetic-engineering/README.md), [Pareto screening / Pareto 筛查](pareto-decision.md) |
| Verify and reassemble existing results / 校验并重新整理已有结果 | [Research delivery / 科研交付](../assets/examples/synthetic-delivery/README.md) |

Use [the tool index](tool-index.md) for inputs and output boundaries. These examples use fictional sources. For a real case, obtain permission for the raw records, software and background data, keep the files local, and use the [intake template](../assets/templates/real_case_intake.template.json).

各入口的输入和输出边界见[工具索引](tool-index.md)。案例数据和来源均为虚构。执行真实案例前，先确认原始记录、软件和背景数据的使用授权，在本机保存资料并填写[准入模板](../assets/templates/real_case_intake.template.json)。
