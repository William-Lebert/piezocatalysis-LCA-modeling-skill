# User Manual / 使用手册

## 1. Purpose / 用途

Use this Skill to plan, audit and reproduce life-cycle assessments (LCAs) of piezocatalytic, photocatalytic and piezo-photocatalytic materials and treatment systems (PZC, PC and PPC).

本 Skill 用于规划、审查和复现压电催化、光催化及压电光催化材料与处理体系的生命周期评价（LCA）。

## 2. Installation / 安装

Load the `piezocatalysis-lca-modeling/` directory in a host that supports Agent Skills. Follow the host's configuration and permissions. Invoke `$piezocatalysis-lca-modeling` if the host accepts that syntax. For direct CLI use, extract the package and follow the [quick start](piezocatalysis-lca-modeling/references/quick-start.md) with Python 3.11.

将 `piezocatalysis-lca-modeling/` 目录加载到支持 Agent Skills 的环境，按该环境的设置管理路径和权限。支持技能名调用的环境可使用 `$piezocatalysis-lca-modeling`。若直接使用 CLI，解包后用 Python 3.11 运行[最小示例](piezocatalysis-lca-modeling/references/quick-start.md)。

The minimal example uses the standard library. Install optional rendering or engine dependencies only for the workflow that requires them. Use [read-only diagnostics](piezocatalysis-lca-modeling/references/tool-index.md#read-only-entry-point--只读统一入口) for the local runtime, and check the [platform and engine evidence](platforms/README.md) before using IPC.

最小示例只需要标准库。绘图或计算引擎依赖按工作流单独安装。使用[只读诊断](piezocatalysis-lca-modeling/references/tool-index.md#read-only-entry-point--只读统一入口)检查本机环境，接入 IPC 前核对[平台与引擎验证范围](platforms/README.md)。

## 3. Recommended input package / 推荐输入资料

Prepare the following before modeling:

建模前建议准备：

- synthesis recipes, actual dry yields, washing and separation details;
- equipment active power and duration;
- catalyst dose, pollutant concentration, volume, and treatment time;
- PZC/PC/PPC kinetic constants and reuse data;
- intended deployment energy source and illumination scenario;
- licensed background database and LCIA methods;
- literature tables used for any external comparison.

- 合成配方、实际干燥产量、洗涤和分离细节；
- 设备实际功率与运行时间；
- 催化剂投加量、污染物浓度、体积和处理时间；
- PZC/PC/PPC 动力学常数与循环数据；
- 预期应用的能源来源与光照情景；
- 合法授权的背景数据库与 LCIA 方法；
- 用于外部比较的文献表格。

## 4. First prompt / 首次调用示例

```text
Use $piezocatalysis-lca-modeling to audit my PPC catalyst experiment, select a defensible functional unit, create the foreground LCI and proxy register, and prepare implementation plans for both openLCA and SimaPro. Do not calculate until the functional unit and illumination boundary are explicit.
```

```text
使用 $piezocatalysis-lca-modeling 审查我的 PPC 催化实验，选择可辩护的功能单位，建立前景清单和代理数据登记表，并分别制定 openLCA 与 SimaPro 实施方案。在功能单位和光照边界明确前不要计算。
```

## 5. Core workflow / 核心流程

### Step 1: Scope / 步骤 1：范围

Choose whether the question is catalyst preparation, pollutant-treatment service, treated-water quality, or EE/O. Do not mix these functional units.

明确研究问题属于催化剂制备、污染物去除服务、达标出水，还是 EE/O。不得混用不同功能单位。

### Step 2: Evidence / 步骤 2：证据

Classify each value as measured, reported, calculated, proxy, or scenario. Record missing values and detection limits distinctly. Continue under documented assumptions where the functional unit and calculation inputs support a conditional result.

将每个数值标记为实测、文献报告、计算、代理或情景值。分别记录缺测和检出限。功能单位和计算输入足以支撑条件性结果时，可在留档的假设下继续。

### Step 3: Foreground inventory / 步骤 3：前景清单

Build separate synthesis-batch and treatment-run inventories. Include route-specific yield, washing, centrifugation, drying, recovery, and waste management.

分别建立合成批次清单与处理运行清单，纳入路线特异的产率、洗涤、离心、干燥、回收与废弃处理。

### Step 4: Background mapping / 步骤 4：背景映射

Map exact datasets first. When a proxy is necessary, record its rationale, expected bias, and an alternative sensitivity dataset.

优先匹配精确数据集。必须使用代理时，记录代理理由、预期偏差和敏感性替代数据集。

### Step 5: Software implementation / 步骤 5：软件实施

- openLCA: open the correct database, start IPC if automation is needed, back up entities, calculate, and export absolute results.
- SimaPro: default to validated Direct Import or Excel external links; use COM only after entitlement and API verification.

- openLCA：打开正确数据库；自动化时启动 IPC；备份实体；计算并导出绝对结果。
- SimaPro：默认采用经过校验的 Direct Import 或 Excel 外部链接；仅在授权和 API 验证后使用 COM。

### Step 6: QA and reporting / 步骤 6：质控与报告

Reconcile totals, verify one hand calculation, retain absolute LCIA, run sensitivity cases, and write limitations before preparing normalized figures.

核对总量，验证至少一个手算锚点，保留绝对 LCIA，完成敏感性分析并写明局限性后，再绘制归一化图。

## 6. openLCA quick start / openLCA 快速开始

1. Confirm the licensed database, system model, method, category units and product-system reference flow.
2. Use the [direct read-only CLI](piezocatalysis-lca-modeling/references/openlca-workflow.md) to inspect or calculate an existing model through local IPC. Keep the model snapshot, absolute results, and any contributed or total-flow exports needed for review.
3. Use the optional [backend contract](piezocatalysis-lca-modeling/references/backend-contract.md) when a software-neutral plan and an explicit binding are useful. Review functional-unit equivalence and characterization coverage before interpreting results.

1. 确认授权数据库、系统模型、方法、影响类别单位及产品系统参考流。
2. 通过本机 IPC 使用[直接只读 CLI](piezocatalysis-lca-modeling/references/openlca-workflow.md)检查或计算已有模型。保留模型快照、绝对结果，以及审查需要的贡献和总清单导出。
3. 需要中立模型规划和显式绑定时，可使用[后端契约](piezocatalysis-lca-modeling/references/backend-contract.md)。解释结果前先审核功能单位等量关系和表征覆盖。

For manual IPC, confirm the active database in openLCA and use the explicitly selected localhost port. Guarded startup with `--start-local --workspace PATH --database NAME` requires the verified macOS openLCA 2.7.0 distribution, APFS and an existing closed database. It starts a temporary server on a clone and closes it when the command ends.

手动 IPC 需要在 openLCA 中确认活动数据库，并显式提供本机端口。使用 `--start-local --workspace PATH --database NAME` 受控启动前，确认已验证的 macOS openLCA 2.7.0 发行版、APFS 文件系统及已关闭的现有库。该模式在副本上启动临时服务，命令结束后关闭服务。

## 7. SimaPro quick start / SimaPro 快速开始

This is a manual connection guide. Record the verification scope for your edition and authorized workflow. / 本节是手动接入指南。请按软件版本和已获授权的流程记录验证范围。

1. Confirm version, project, database, and user permissions.
2. Treat COM authorization as separate from installation edition.
3. Prefer a small Direct Import or one-cell Excel-link test.
4. If `.xlsx` raises a sheet-index error, test a simple `.xls` compatibility workbook.
5. Inspect units and directions after import.
6. Export absolute results and compare one anchor with an independent calculation.

1. 确认版本、项目、数据库与用户权限。
2. 将 COM 授权与安装版本分开判断。
3. 优先进行小规模 Direct Import 或单元格外链测试。
4. 若 `.xlsx` 出现工作表索引错误，测试结构简单的 `.xls` 兼容工作簿。
5. 导入后检查单位与输入输出方向。
6. 导出绝对结果，并与独立计算的锚点核对。

## 8. Included tools / 内置工具

The [tool index](piezocatalysis-lca-modeling/references/tool-index.md) lists the CLI entry points and guides for foreground inventory, backend calculation, uncertainty, environmental decisions and delivery. The [model specification](piezocatalysis-lca-modeling/references/model-spec-schema.md) explains the current structural checks and scientific review requirements.

[工具索引](piezocatalysis-lca-modeling/references/tool-index.md)按前景清单、后端计算、不确定性、环境决策和交付列出 CLI 与操作说明。[模型规格](piezocatalysis-lca-modeling/references/model-spec-schema.md)列出结构校验与科学审查要求。

Use `piezolca.py verify-batch BATCH_DIR` to check a saved batch and its deliveries without rerunning calculations. Exit 0 confirms a complete batch, exit 2 confirms a complete record with case failures, and exit 1 reports an integrity problem. Rerun from the original manifest in a fresh output directory after resolving the reported issue. [Batch example](piezocatalysis-lca-modeling/assets/examples/synthetic-cycles/README.md)

用 `piezolca.py verify-batch BATCH_DIR` 只读核对已保存批次和逐例交付。退出码 0 表示批次完整，2 表示记录完整且存在失败案例，1 表示完整性校验失败。处理报错后，使用原清单在新目录重跑。[批次示例](piezocatalysis-lca-modeling/assets/examples/synthetic-cycles/README.md)

In the bilingual workbench, select local case files and enter their sources and permissions. Save the exported `batch.json` and the renamed input copies together. Run `piezolca.py preflight-batch MANIFEST` to check the layout and input digests. After running `batch`, save the output of `piezolca.py verify-batch BATCH_DIR --evidence` and import it into the same workbench draft.

在双语工作台中选择本地案例文件并填写来源与使用说明，将导出的 `batch.json` 和按示名下载的输入副本放在同一目录。先运行 `preflight-batch` 只读核对清单和输入摘要。批处理后，用 `verify-batch --evidence` 导出核验 JSON 并回传同一份工作台清单。输入或清单变动后重新预检和核验。前景批次核验与科研签审及 LCIA 复算分开。

For an end-to-end inventory audit and functional-unit scaling example, see `assets/examples/synthetic-treatment/README.md`. The script expects preparation flows per synthesis batch and treatment flows per run. Dataset mappings use a unique `mapping_id`; older mapping tables need the new ID and rationale columns. Inspect all warnings: pending or absent mappings mean the report is not a complete, verified inventory.

清单审查与功能单位缩放的完整示例见 `assets/examples/synthetic-treatment/README.md`。制备清单按每个合成批次填写，处理清单按每次运行填写；数据集映射通过唯一的 `mapping_id` 关联，旧映射表需补充编号和理由列。请逐条检查警告：待审核或缺失映射意味着清单尚未完整核实。

For single-factor sensitivity reporting from existing absolute LCIA results, use `scripts/sensitivity_report.py` and see `assets/examples/synthetic-sensitivity/README.md`. Provide traceable, non-overlapping contributions that reconcile with each route's total. Comparison metadata must match. The tool does not perform an LCA calculation or establish scientific equivalence; its scaling assumptions and replacement values require independent justification.

基于已有 LCIA 绝对结果进行单因素敏感性报告，可使用 `scripts/sensitivity_report.py`，示例见 `assets/examples/synthetic-sensitivity/README.md`。请提供来源可追溯、互不重叠且与各路线总量一致的组成项，并确保比较元数据一致。该工具不执行 LCA 建模计算，也不能证明研究条件在科学上等同；缩放假设和替代数值需独立论证。

Sensitivity component totals use a relative tolerance of `1e-9` and no fixed absolute tolerance; openLCA contribution checks use `1e-6` and no fixed absolute tolerance. Zero totals require exactly zero sums. Rounding and cancellation near zero can require more precise inputs and human review.

敏感性组成项核对使用 `1e-9` 相对容差，openLCA 贡献核对使用 `1e-6` 相对容差，均不使用固定绝对容差；总量为零时分项和须精确为零。接近零的舍入和抵消可能需要更高精度的数据及人工复核。

## 9. Definition of done / 完成标准

For each delivered claim, record the functional unit, boundary, evidence, providers, software versions, absolute results and known exclusions that apply. A conditional delivery can proceed with documented gaps when the calculation is supported. Label scenario ranges, statistical intervals and unquantified uncertainty according to their evidence. Use the [real-case protocol](docs/real-case-validation-protocol.md) for data access and independent review.

按交付结论记录对应的功能单位、边界、证据、供应商、软件版本、绝对结果和已知排除项。现有输入足以支撑计算时，可记录缺口并交付条件性结果。根据证据分别标注情景范围、统计区间及无法量化的不确定性。真实资料授权与独立复核参见[真实案例验证方案](docs/real-case-validation-protocol.md)。

## 10. Public release / 公开发布

The standard distributable contains the MIT software, documentation, templates and synthetic cases. Release real-case material only within explicit data permissions and relevant database or method licenses. Cite the [formal archive listed in the README](README.md#正式归档引用--archived-software-citation).

标准分发包包含 MIT 许可的软件、文档、模板和合成案例。真实资料仅在明确授权且符合数据库和方法许可时发布。软件引用参见 [README 中的正式归档](README.md#正式归档引用--archived-software-citation)。

## Optional advanced-engine evaluation / 可选高级引擎评估

For the isolated synthetic Brightway experiment and conditions for further parameterization or prospective scenarios, see `piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md`. The main workflow does not require these engines.

独立的 Brightway 合成实验及参数化、前瞻情景的后续条件见 `piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md`。主要工作流程不依赖这些高级引擎。

Replacement sensitivity contributions must state their own `replacement_source` and `replacement_evidence_class`; the scenario and baseline evidence remain separately traceable. Older `replace` inputs must add this field.

敏感性分析中的替代贡献必须单独填写 `replacement_source` 和 `replacement_evidence_class`，以便分别追溯情景与基准证据；旧版 `replace` 输入需要补充该字段。

## 11. Task modes and recovery / 任务模式与恢复

- **Quick Audit / 快速审查**: inspect only the supplied experiment, inventory, model, or mapping. Identify missing units, evidence, functional unit, boundary, energy, catalyst fate and uncertainty; do not fabricate impacts.
- **Guided LCA / 引导建模**: define scope, audit evidence, build the foreground, review mapping, check the existing software model and calculate only when prerequisites are met. Scientific and provider decisions need human review.
- **Research Delivery / 科研交付**: organize existing records with `research_delivery.py`. Replay reassembles saved files; it does not rerun openLCA. File hashes do not validate the science.
- **Single Tool / 单工具调用**: run the specified operation with just its required inputs.

- **快速审查**：只检查现有实验、清单、模型或映射，指出单位、来源、功能单位、边界、能耗、催化剂去向与不确定性的缺口，不虚构环境影响结果。
- **引导建模**：明确范围、检查证据、建立前景、审查映射，在满足条件后核查并计算已有软件模型；数据集和科学适用性仍需人工确认。
- **科研交付**：用 `research_delivery.py` 整理已有记录；重建只重新整理文件，不重跑 openLCA，哈希不能证明科研结论正确。
- **单工具调用**：只执行指定操作，仅补充该操作需要的输入。

For saved projects, follow the [portable workflow guide](piezocatalysis-lca-modeling/references/workflow-portability.md). Use the read-only plan to identify stale stages and pending approvals. The offline foreground retry writes to a fresh directory. Use the [upgrade and rollback steps](docs/migration-notes.md) to verify or reassemble a saved delivery with its original inventory, manifest and evidence.

已有项目可按[可迁移工作流](piezocatalysis-lca-modeling/references/workflow-portability.md)查看失效阶段和待审批项。离线前景恢复写入新目录。按[升级与回退步骤](docs/migration-notes.md)核对或重组交付，保留原清单、manifest 和证据。
