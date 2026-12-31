# User Manual / 使用手册

## 1. Purpose / 用途

Use this Skill to plan, audit and reproduce life-cycle assessments (LCAs) of piezocatalytic, photocatalytic and piezo-photocatalytic materials and treatment systems (PZC, PC and PPC).

本 Skill 用于规划、审查和复现压电催化、光催化及压电光催化材料与处理体系的生命周期评价（LCA）。

## 2. Installation / 安装

Load the `piezocatalysis-lca-modeling/` directory in a host that supports Agent Skills. Follow the host's configuration and permissions. Invoke `$piezocatalysis-lca-modeling` if the host accepts that syntax. For direct CLI use, extract the package and follow the [quick start](piezocatalysis-lca-modeling/references/quick-start.md) with Python 3.11.

将 `piezocatalysis-lca-modeling/` 目录加载到支持 Agent Skills 的环境，按该环境的设置管理路径和权限。支持技能名调用的环境可使用 `$piezocatalysis-lca-modeling`。若直接使用 CLI，解包后用 Python 3.11 运行[最小示例](piezocatalysis-lca-modeling/references/quick-start.md)。

The minimal example uses the standard library. Install optional rendering or engine dependencies only for the workflow that requires them. Use [read-only diagnostics](piezocatalysis-lca-modeling/references/tool-index.md#read-only-entry-point--只读统一入口) for the local runtime, and check the [platform and engine evidence](platforms/README.md) before using IPC.

最小示例只需要标准库。绘图或计算引擎依赖按工作流单独安装。使用[只读诊断](piezocatalysis-lca-modeling/references/tool-index.md#read-only-entry-point--只读统一入口)检查本机环境，接入 IPC 前核对[平台与引擎验证范围](platforms/README.md)。

For the source ZIP, use [the extraction and verification steps](docs/source-archive.md). The workbench lives in the matching Git tree under `website/`. Use the local Skill for model checks and engine calls.

源码 ZIP 请按[解压和校验步骤](docs/source-archive.md)操作。工作台位于同一 Git 版本的 `website/`。模型核验和引擎调用由本地 Skill 执行。

**v2.8.0 CLI**　从可信记录核对 ZIP 摘要，使用 Python 3.11 或 3.12。在含 `SKILL.md` 的目录静态读取 [`assets/capabilities.json`](piezocatalysis-lca-modeling/assets/capabilities.json)。确认 `software_version` 为 `2.8.0`、`release_stage` 为 `release`，再核对 `entrypoint` 和所需操作。下方[配对示例](#paired-water)无需模型、数据库或 openLCA。

Verify the ZIP digest against a trusted record. With Python 3.11 or 3.12, read the capability file in the Skill directory and check for version `2.8.0`, stage `release`, the entry point and the required operation. The [paired example](#paired-water) runs offline with the standard library. Use the [migration guide](docs/migration-notes.md) for older packages.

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

### From the raw table to a checked run / 从原始表到单次核对

Use the fictional **AF02** row in `website/tests/fixtures/AF.csv` in the Git checkout. Keep the original bytes and record the run, meter ID and units. Choose the same run and target in Quick Audit and Guided LCA. The table below gives independent checks for this row.

在 Git 检出目录用 `website/tests/fixtures/AF.csv` 的合成行 **AF02** 练习。保留原始字节，记录运行号、电表编号和单位。快速审查与引导建模应选同一行和同一目标。可按下表手算。

| Check / 核对 | Calculation / 计算 | Interpretation / 解释 |
|---|---|---|
| Apparent removal / 表观去除 | 2.5 L × (22 − 4) mg/L = 45 mg | A 135 mg target requires 3 identical runs. / 假设每次相同，135 mg 目标需 3 次。 |
| Meter M-B / 电表 M-B | 4.136 − 4.100 = 0.036 kWh | 3 × 0.036 = 0.108 kWh for treatment. / 三次处理用电，不含制备。 |
| Power estimate / 功率估算 | 96 W × 25/60 h = 40 Wh | 0.120 kWh for 3 runs if the power applies throughout. / 若全程按此功率运行，三次为 0.120 kWh。 |
| Dry catalyst / 干基催化剂 | 300 − 180 = 120 mg | Unaccounted per run. Check fate and disposal evidence separately. / 单次未核清量，需另查去向与处置依据。 |

Choose one electricity basis for each load. Compare the reported net value with the difference on the same meter. Inspect gaps, overlap, resets and skipped readings before accepting a plan. Keep nameplate power as an estimate. Do not add the estimate to metered electricity. A disposal label alone cannot explain the 120 mg difference or establish an emission.

同一负载只选一种用电依据。按电表编号核对净读数与起止差，确认缺口、重叠、复位和漏查记录。铭牌功率仅用于估算，不与实测用电相加。处置标签不能解释 120 mg 差额，也不能据此列为排放。

When volumes differ, calculate inlet and outlet mass separately. Preserve measured zero, missing values and censored concentrations. Record the applicable LOD or LOQ with its unit. For zero net removal leave the scaling factor unknown. Apparent removal alone cannot demonstrate mineralization.

水量不同时分别计算进出质量。区分实测零、缺测与删失浓度，记录适用的检出限或定量限及单位。净去除量为零时保留未知缩放倍数。表观去除量不能单独证明矿化。

Save the project with its original table. On restoration, verify the source digest and regenerated reports. Recheck any altered inputs before using a previous report. For contribution plots, check the selected run, foreground digest and impact categories before exporting SVG or PNG.

保存项目时留存原表。恢复时核对来源摘要和重新生成的报告。输入变化后重新核查，避免沿用旧报告。导出贡献图 SVG 或 PNG 前核对所选运行、前景摘要和影响类别。

For a second check, follow the [PC/PPC migration exercise](docs/migration-notes.md). A13 measures operating electricity per cubic metre of qualifying water. Its denominator differs from AF02’s mass removal target.

第二个练习见 [PC／PPC 迁移示例](docs/migration-notes.md)。A13 按每立方米达标交付水核算运行用电，不能直接与 AF02 的质量去除目标比较。

## 6. openLCA quick start / openLCA 快速开始

1. Confirm the licensed database, system model, method, category units and product-system reference flow.
2. Use the [direct read-only CLI](piezocatalysis-lca-modeling/references/openlca-workflow.md) to inspect or calculate an existing model through local IPC. Keep the model snapshot, absolute results, and any contributed or total-flow exports needed for review.
3. Use the optional [backend contract](piezocatalysis-lca-modeling/references/backend-contract.md) when a software-neutral plan and an explicit binding are useful. Review functional-unit equivalence and characterization coverage before interpreting results.

1. 确认授权数据库、系统模型、方法、影响类别单位及产品系统参考流。
2. 通过本机 IPC 使用[直接只读 CLI](piezocatalysis-lca-modeling/references/openlca-workflow.md)检查或计算已有模型。保留模型快照、绝对结果，以及审查需要的贡献和总清单导出。
3. 需要中立模型规划和显式绑定时，可使用[后端契约](piezocatalysis-lca-modeling/references/backend-contract.md)。解释结果前先审核功能单位等量关系和表征覆盖。

For manual IPC, confirm the active database in openLCA and use the explicitly selected localhost port. Guarded startup with `--start-local --workspace PATH --database NAME` requires the verified macOS openLCA 2.7.0 distribution, APFS and an existing closed database. It starts a temporary server on a clone and closes it when the command ends.

手动 IPC 需要在 openLCA 中确认活动数据库，并显式提供本机端口。使用 `--start-local --workspace PATH --database NAME` 受控启动前，确认已验证的 macOS openLCA 2.7.0 发行版、APFS 文件系统及已关闭的现有库。该模式在副本上启动临时服务，命令结束后关闭服务。

### Verify a calculation / 核验复算

1. Keep each mapping CSV header unique and match the field count on every row. Review the provider, reference exchange direction, flow and units before accepting quantities. A missing provider needs review even if the calculation returns results.
2. To bind a calculation to its connection report, add `--foreground-mapping target-mapping.csv` to `openlca_readonly.py calculate`. Keep the same CSV and the original report bytes. The two snapshot checks cover the selected system and inspected processes. Check duplicate factors within each impact category separately.
3. Record failed sample IDs and errors. Exclude missing results from numerical summaries. An early disposal acknowledgement can precede a late result. A later completed calculation on the same client and port can trigger a second release. A closed client cannot perform that check.

1. 映射 CSV 表头不得重复，每行字段数应一致。采用用量前确认供应方、参考交换方向、流和单位。即使已返回计算结果，缺失供应方仍需审查。
2. 需要关联连接报告时，在 `openlca_readonly.py calculate` 中加入 `--foreground-mapping target-mapping.csv`，沿用同一 CSV 并保留报告原始字节。计算前后的快照校验覆盖所选产品系统和已读取过程。按影响类别分别核对重复表征因子。
3. 保留失败样本编号及原因，缺失结果不参与数值汇总。首次释放确认后仍可能出现迟到结果。同一客户端和端口后续完成计算时可触发二次释放，关闭客户端后无法继续复查。

### Review existing evidence / 统一核验已有资料

**1. 离线检查 / Start offline**

在源码根目录执行。只提供实验记录或保存的计算文件即可。两者一起提供时，分别核验，仍须人工确认制备批号、运行号、功能单位和边界对应。核验不会启动引擎或发起复算。

Run from the source root. Supply either file or both. When both are present, match the preparation batch, run ID, functional unit and boundary yourself. The command reviews the two sources independently without starting an engine or calculating a new result.

```sh
python piezocatalysis-lca-modeling/scripts/piezolca.py review --experiments piezocatalysis-lca-modeling/assets/examples/synthetic-quality/synthetic-campaigns.json
```

在 `sections.experiments.non_exact` 查找 `fictional-3`。干基产量缺测，第二轮出水浓度低于定量限 12 mg/L，两项均保留 `null`。限值与实测值含义不同。另查 `issues` 中未填的字段。确需估算时，在原件以外建立注明来源和范围的确定性情景。

Find `fictional-3` in `sections.experiments.non_exact`. Dry yield is missing and the second effluent observation is below the quantification limit of 12 mg/L. Both values remain `null`. Keep the limit separate from a measurement. See `issues` for omitted fields. Record estimates in separate deterministic scenarios with their sources and ranges.

**2. 核对保存结果 / Check a saved calculation**

```sh
python piezocatalysis-lca-modeling/scripts/piezolca.py review --calculation calculation.json
```

将示例文件名换为 `openlca_readonly.py calculate` 保存的原件。按类别查看绝对值、单位和 `contributions_reconcile`。贡献缺失时无法判断。贡献之和与类别总量按相对容差 1e-6、绝对容差 0 核对，总量为零时必须精确相抵。

Use the original file from `openlca_readonly.py calculate`. Inspect the absolute value, unit and `contributions_reconcile` for each category. Missing contributions leave the check unresolved. The sum uses relative tolerance 1e-6 and absolute tolerance 0. A zero total requires exact cancellation.

**3. 按需联调 / Add live checks when needed**

按[只读联调示例](piezocatalysis-lca-modeling/references/research-review.md)确认当前授权库和端口。核验供应方时使用原计算的映射 CSV。连接摘要不符时，先核对活动模型和原件。核验因子时使用带总清单的计算文件，按流 UUID 检查所选类别。缺失、重复、不可读均不填零。显式零保留，当前定义不能证明历史定义未变。

Follow the [read-only example](piezocatalysis-lca-modeling/references/research-review.md) after checking the active licensed database and port. Reuse the original mapping CSV. If the link digest differs, check the active model and original inputs. Factor checks need a calculation with total flows. Select flows by UUID. Missing, multiple and unreadable factors stay unresolved. Preserve explicit zero and check historical applicability separately.

| `piezolca.research-review/1` | 如何处理 / What to do |
|---|---|
| `NOT_EVALUATED` | 未请求该项，按需补充证据。This check was not requested. Supply the relevant evidence if needed. |
| `PASS` | 仅该项通过，仍须查看其他分项。Only this check passed. Check the remaining sections. |
| `REVIEW_REQUIRED` | 阅读问题、限定符和建议。Inspect the issues and evidence before interpreting results. |
| `BLOCKED` | 按原因恢复原件或连接，保留其他分项并重新核验。Restore the input or connection, keep independent findings and repeat the check. |

总报告仅有 `REVIEW_REQUIRED` 或 `BLOCKED` 两种状态。退出 0 表示已生成待审报告。退出 2 且有 JSON 时查看受阻分项，参数错误时查标准错误。保留原始字节、`inputs_sha256` 与报告，不据此直接签审。

The overall status is either `REVIEW_REQUIRED` or `BLOCKED`. Exit 0 produces a report for review. For exit 2 with JSON, inspect the blocked sections. For invalid arguments, read stderr. Keep the raw files, `inputs_sha256` and the report together. Scientific approval remains a separate step.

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

<a id="paired-water"></a>

### 8.1 从总电量到单位电耗 / From meter totals to electricity per cubic metre

**A13 是可手算的合成对照。** 在 130 分钟观察窗内，两条路线均需在分离后、交付前取终端样品，核对四环素 3 mg/L 的共同判据。汇总边界内各次处理、分离和返工的运行用电。每批合格水只计一次净交付量。

**A13 is a synthetic example.** Both routes use the same tetracycline criterion of 3 mg/L and a 130-minute window. Check the terminal sample after separation and before delivery. Include in-boundary electricity for all attempts, including rework. Count each qualifying delivery once.

| 路线 / Route | 运行电量 / Electricity | 合格净交付 / Net qualifying water | 强度 / Intensity |
| --- | ---: | ---: | ---: |
| 光催化 / PC | 1.20 kWh | 1.00 m³ | 1.20 kWh/m³ |
| 压电光催化 / PPC | 1.00 kWh | 0.80 m³ | 1.25 kWh/m³ |

**PPC − PC = +0.05 kWh/m³**。PPC 总电量较少，净交付量也较小，每立方米运行用电反而较高。PPC uses less electricity in total but delivers less water, so its electricity use per qualifying cubic metre is higher.

**运行 / Run**　从含 `SKILL.md` 的目录逐条运行，非零即停。示例在旁边创建全新的 `a13-results`。已有批次从第三行开始，替换路径并使用该批次自己的规格。只要求核验时到第三行即止。

Run one line at a time from the Skill directory. Stop on a nonzero exit. Use a fresh sibling directory for a new batch. For an existing batch, start at line three and substitute its directory and bound specification. Stop after verification if no comparison was requested.

~~~sh
python -B -X utf8 scripts/piezolca.py preflight-batch assets/examples/synthetic-paired-water-service/paired-batch.json
python -B -X utf8 scripts/piezolca.py batch assets/examples/synthetic-paired-water-service/paired-batch.json --output-dir ../a13-results
python -B -X utf8 scripts/piezolca.py verify-batch ../a13-results --evidence
python -B -X utf8 scripts/piezolca.py screen-pair ../a13-results --spec assets/examples/synthetic-paired-water-service/screen.json
~~~

**自己的批次 / Your batch**　先核实污染物及其质量基准、进水、水质判据、确认规则、观察窗、计量边界和证据来源。按[无范围规格](piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/screen-base.json)另存副本，`pair_id` 取自清单的 `pairs[].id`。`manifest_sha256` 使用经核验的 `batch-input.json` 原始字节摘要。保留原件，不把合成范围套给真实运行。

Check the pollutant and mass basis, influent, endpoint, confirmation rule, observation window, metering boundary and evidence sources. Copy the baseline specification outside the batch. Use the selected pair ID and the verified digest of the exact manifest bytes. Omit `domain` unless you can document the assumptions. Match the returned `source` to the manifest, summary, specification, both run IDs and original inputs before reuse.

| 读哪个字段 / Field | 判读 / Interpretation |
| --- | --- |
| `status` 与 `claims` | 仅在 `evaluated` 且 `operating_difference_permitted=true` 时读差值。Use the signed difference only when both checks pass. Exit 0 alone does not authorize a comparison. |
| `not_comparable` / `not_evaluated` | 前者检查服务冲突，后者追查证据缺口。保留已知量，差值为 `null`。Inspect `issues` for conflicts or missing evidence. Never replace an unavailable difference with zero. |
| `screen.status` | 仅 `evaluated` 时解释给定范围。未请求范围仍可有合格基点。Interpret a range only when evaluated. A baseline alone cannot establish robustness. |
| `recommendation_status` 与 `recommendations` | 先查资格和原件，再看固定某一量能否改变差值范围。同级并列。Follow `evidence_ref` to the record. Compare `before` and `after` only for supported scenarios. Equal priorities are ties. |

**怎样读反转 / Reading a reversal**　PPC 固定 1.00 kWh 时持平需 5/6 m³。固定 0.80 m³ 时需 0.96 kWh，低于示例矩形下界。在该矩形中先查净交付台账，把净量固定为 0.80 m³ 后，差值区间缩为 [+0.025, +0.075] kWh/m³。将最后一行的规格换成 `screen-points.json` 时只核对列出的两个点。

At 1.00 kWh, PPC breaks even at 5/6 m³. At 0.80 m³ it would need 0.96 kWh, below the supplied range. The rectangle permits both signs. Checking net volume first would narrow the difference to [+0.025, +0.075] kWh/m³ if 0.80 m³ is confirmed. With `screen-points.json` both listed differences are positive. Do not interpolate between those points.

这些范围来自情景假设，不表示统计置信区间。制备用电未评价，LCIA 未运行，不能据此宣称实测节能或环境优势。These are conditional scenarios. They establish neither a confidence interval nor a measured saving or environmental ranking. Preparation is unassessed and LCIA was not run. [手算与证据定位 / Calculations and sources](piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/README.md)

## 9. Definition of done / 完成标准

For each delivered claim, record the functional unit, boundary, evidence, providers, software versions, absolute results and known exclusions that apply. A conditional delivery can proceed with documented gaps when the calculation is supported. Label scenario ranges, statistical intervals and unquantified uncertainty according to their evidence. Use the [real-case protocol](docs/real-case-validation-protocol.md) for data access and independent review.

按交付结论记录对应的功能单位、边界、证据、供应商、软件版本、绝对结果和已知排除项。现有输入足以支撑计算时，可记录缺口并交付条件性结果。根据证据分别标注情景范围、统计区间及无法量化的不确定性。真实资料授权与独立复核参见[真实案例验证方案](docs/real-case-validation-protocol.md)。

## 10. Public release / 公开发布

The standard distributable contains the MIT software, documentation, templates and synthetic cases. Release real-case material only within explicit data permissions and relevant database or method licenses. Use the [citation for the version you ran](README.md#软件引用--software-citation) and record the full commit and ZIP digest.

标准分发包包含 MIT 许可的软件、文档、模板和合成案例。真实资料仅在明确授权且符合数据库和方法许可时发布。按[实际使用的版本引用](README.md#软件引用--software-citation)，记录完整提交号与 ZIP 摘要。

## Optional advanced-engine evaluation / 可选高级引擎评估

For the isolated synthetic Brightway experiment and conditions for further parameterization or prospective scenarios, see `piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md`. The main workflow does not require these engines.

独立的 Brightway 合成实验及参数化、前瞻情景的后续条件见 `piezocatalysis-lca-modeling/assets/examples/synthetic-brightway/README.md`。主要工作流程不依赖这些高级引擎。

Replacement sensitivity contributions must state their own `replacement_source` and `replacement_evidence_class`; the scenario and baseline evidence remain separately traceable. Older `replace` inputs must add this field.

敏感性分析中的替代贡献必须单独填写 `replacement_source` 和 `replacement_evidence_class`，以便分别追溯情景与基准证据；旧版 `replace` 输入需要补充该字段。

## 11. Task modes and recovery / 任务模式与恢复

**配对恢复 / Pair recovery**　缺件时恢复原始字节，预检通过后换新目录重建。若已有完整批次仅规格错配，核准正确规格后直接重做只读筛查，保留原回包。筛查退出 1、2、130 分别表示输入或核算失败、命令用法错误、中断。均不使用残缺输出。

For a missing input, restore the original bytes and pass preflight before rebuilding in a fresh directory. For a wrong specification on an intact batch, repeat only the read-only screen with the approved file. Preserve prior evidence. Discard partial results after input or calculation errors (1), bad arguments (2) or interruption (130).

**A13 独立回放 / Independent replay**　为回放保留单独的干净解包目录。普通 Python 调用可能写入 `__pycache__/*.pyc`，导致核验拒绝运行。`-B` 仅防止新写入。保留失败现场，从已核准的原 ZIP 重新解到空目录，更新安装路径并指定全新输出目录。详见下方独立回放指南。

Keep a dedicated clean extraction for A13 replay. Python bytecode left by earlier runs will block verification even with `-B`. Preserve the failed run, extract the verified ZIP into an empty directory, update the installation path and choose a new output directory.

[五类双语请求 / Five bilingual requests](piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/routes.md) · [独立回放 / Independent replay](piezocatalysis-lca-modeling/assets/examples/synthetic-capabilities/README.md)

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
