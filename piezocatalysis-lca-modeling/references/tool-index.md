# Tool index / 工具索引

From the Skill directory, run `python scripts/NAME.py --help` to see the arguments. Inputs and outputs are local files. Choose new output paths and retain the originals. The linked guides describe prerequisites, including any authorized on-device database or software requirements.

从 Skill 目录运行 `python scripts/NAME.py --help`，查看当前参数。使用本机文件，另选新输出路径并保留原始资料。各指南列出需要的输入、软件及授权条件。

## Read-only entry point / 只读统一入口

Run these commands from the Skill directory. Paths containing spaces need quotes.

```sh
python scripts/piezolca.py doctor
python scripts/piezolca.py doctor --openlca-app "/Applications/openLCA.app" --workspace "/path/to/workspace" --database "existing database"
python scripts/piezolca.py plan "/path/to/study/workflow.json"
```

`doctor` reports the current runtime and declared backend capabilities. With all three openLCA arguments, it checks the nominated macOS app and existing closed Derby database using the launcher's static checks. If the installed bundle fails signature verification, it reports that result directly. See the [openLCA guide](openlca-workflow.md) for the launcher's validated temporary-copy procedure. For manually started IPC, review backend requirements separately before running the calculation script.

`plan` gives exactly the same JSON and exit code as `workflow_state.py plan`. It reports stale or missing files, dependencies and any required review. See the [portable workflow guide](workflow-portability.md) for inputs and recovery.

两条命令均为只读入口，输出 JSON。`doctor` 默认报告当前 Python、平台和后端声明能力。三项 openLCA 参数都指定时，核对原 app 签名和已有关闭的 Derby 数据库。`plan` 查看相对路径、依赖和人工审批，产出与旧入口一致。既有运行和恢复命令仍可直接使用。

Exit codes are 0 for the completed check or valid plan, 2 for blocked prerequisites, pending work or CLI syntax errors, and 1 for invalid input files or an incomplete configuration. A passing diagnosis covers static checks. Neither `doctor` nor `plan` connects to IPC, clones a database, runs LCIA or gives scientific approval.

## Evidence and batch operations / 证据与批次操作

Use `python scripts/piezolca.py` followed by an operation below. Only `batch` creates a directory. 默认离线，只有 `batch` 写入新目录。[全部八项操作 / All eight operations](../assets/capabilities.json)

| Operation / 操作 | Input and result / 输入与判读 |
| --- | --- |
| [`review`](research-review.md) | Check experiment records or saved calculations. Optional live checks require a separate connection. 核验实验或已有计算。退出 0 仍需人审。 |
| `preflight-batch MANIFEST` | Check case files and digests. 缺件或摘要漂移先停止，预检不判断处理水是否达标。 |
| `batch MANIFEST --output-dir NEW_DIR` | Build [cyclic](../assets/examples/synthetic-cycles/README.md#批次复验--batch-reproduction) or [treated-water](../assets/examples/synthetic-paired-water-service/README.md) foregrounds. 只在预检通过且获准新建时运行。保留逐例失败原因。 |
| `verify-batch DIR [--evidence]` | Verify the whole batch. Add `--evidence` to read the checked summary. 核验完整性，含失败记录的批次只供诊断。 |
| `verify-delivery DIR` | Verify one delivery, e.g. `paired-results/PC/delivery`. 仅核对选定交付，不能替代整批核验。 |
| `screen-pair DIR --spec FILE` | Read a complete `/2` batch and a [bound specification](../assets/examples/synthetic-paired-water-service/screen-base.json). 只读核对同等服务、用电差、持平条件及补测依据。 |

For screening, exit 0 still requires a check of `status` and `claims`. Evaluate the range separately. 退出 1、2、130 分别表示筛查失败、命令用法错误或中断，均不采纳结果。见[五类请求 / Five requests](../assets/examples/synthetic-paired-water-service/routes.md)和[独立调用 / Independent replay](../assets/examples/synthetic-capabilities/README.md)。

## Workflow tools / 分阶段工具

| Workflow / 工作阶段 | Main CLI / 主要入口 | Evidence and outputs / 输入与产出 |
| --- | --- | --- |
| Evidence intake and review / 证据接入与审查 | `real_case_intake.py`, `evidence_chain.py`, `domain_review.py` | Source locators, documented choices, inventory linkage and review records / 记录来源定位、取值依据、清单关联及审查。 [Intake example / 接入示例](../assets/examples/synthetic-intake/README.md) |
| Model and inventory / 模型与清单 | `validate_model_spec.py`, `validate_inventory.py`, `experimental_foreground.py`, `cyclic_foreground.py`, `h2o2_foreground.py`, `audit_and_scale_inventory.py` | Structural checks, foreground amounts and scaling by the declared reference / 结构校验、前景量和声明基准下的缩放。 [Model specification / 模型规格](model-spec-schema.md) |
| Mapping and impact coverage / 映射及影响覆盖 | `dataset_candidates.py`, `mapping_review.py`, `mapping_coverage.py`, `cycle_model_plan.py`, `result_coverage.py` | Provider and mapping evidence, factors and result coverage / 数据集和供应商依据、因子及结果覆盖。 [Mapping example / 映射示例](../assets/examples/synthetic-mapping-review/README.md) |
| Existing-system calculations / 现有产品系统计算 | `openlca_readonly.py`, `backend_contract.py`, `parameter_sensitivity.py`, `scenario_suite.py` | Absolute LCIA with native IDs and units, optional inventories and conditional reruns / 带原生 ID 和单位的绝对 LCIA，可选清单及条件式复算。 [OpenLCA workflow / openLCA 工作流](openlca-workflow.md) · [Backend capabilities / 后端能力](backend-contract.md) |
| Foreground uncertainty / 前景不确定性 | `uncertainty_readiness.py`, `foreground_uncertainty.py`, `foreground_lcia.py`, `global_sensitivity.py`, `paired_lcia.py` | Justified parameters, draws, real-engine outcomes and recorded failures / 有依据的参数、联合抽样、真实引擎结果和失败记录。 [Parameters / 参数](parameter-register.md) · [Samples / 样本](foreground-sampling.md) · [LCIA replay / LCIA 复算](foreground-lcia.md) |
| Environmental decisions / 环境决策 | `break_even.py`, `cycle_lifetime.py`, `design_targets.py`, `engineering_scenarios.py`, `pareto_decision.py` | Conditional thresholds, Pareto tradeoffs and per-category target checks for comparable engineering scenarios / 在可比工程情景下给出条件阈值、Pareto 权衡和逐类别目标筛查。 [Design targets / 设计目标](design-targets.md) · [Pareto screening / Pareto 筛查](pareto-decision.md) |
| Project state / 项目状态 | `piezolca.py`, `workflow_state.py` | Environment checks, dependency plans, migration and approved offline foreground recovery / 环境诊断、依赖规划、迁移与经批准的离线前景恢复。 [Portable workflow / 可迁移工作流](workflow-portability.md) |
| Quality checks and delivery / 质控与交付 | `piezocatalysis_calculations.py`, `scenario_comparability.py`, `plot_data.py`, `plot_report.py`, `research_delivery.py` | Anchors, comparability, optional figures, saved results and file integrity / 手算锚点、可比性、可选图表、已保存结果和文件完整性。 [Delivery example / 交付示例](../assets/examples/synthetic-delivery/README.md) |

`backend_contract.py capabilities` and `plan` run offline. Its supported calculation adapter uses the openLCA read-only client for a bound existing product system. Brightway has a standalone synthetic check, and SimaPro has [manual guidance](simapro-workflow.md). `research_delivery.py` verifies and reassembles saved records without recalculating them.

`backend_contract.py capabilities` 与 `plan` 可离线运行。其计算适配器通过 openLCA 只读客户端访问已绑定的现有产品系统。Brightway 有独立合成验证，SimaPro 提供[手动接入指南](simapro-workflow.md)。`research_delivery.py` 校验并重组已保存的资料，无需复算。
