# Tool index / 工具索引

From the Skill directory, run `python scripts/NAME.py --help` to see the arguments. Inputs and outputs are local files. Choose new output paths and retain the originals. The linked guides describe prerequisites, including any authorized on-device database or software requirements.

从 Skill 目录运行 `python scripts/NAME.py --help`，查看当前参数。使用本机文件，另选新输出路径并保留原始资料。各指南列出需要的输入、软件及授权条件。

| Workflow / 工作阶段 | Main CLI / 主要入口 | Evidence and outputs / 输入与产出 |
| --- | --- | --- |
| Evidence intake and review / 证据接入与审查 | `real_case_intake.py`, `evidence_chain.py`, `domain_review.py` | Source locators, documented choices, inventory linkage and review records / 记录来源定位、取值依据、清单关联及审查。 [Intake example / 接入示例](../assets/examples/synthetic-intake/README.md) |
| Model and inventory / 模型与清单 | `validate_model_spec.py`, `validate_inventory.py`, `experimental_foreground.py`, `cyclic_foreground.py`, `h2o2_foreground.py`, `audit_and_scale_inventory.py` | Structural checks, foreground amounts and scaling by the declared reference / 结构校验、前景量和声明基准下的缩放。 [Model specification / 模型规格](model-spec-schema.md) |
| Mapping and impact coverage / 映射及影响覆盖 | `dataset_candidates.py`, `mapping_review.py`, `mapping_coverage.py`, `cycle_model_plan.py`, `result_coverage.py` | Provider and mapping evidence, factors and result coverage / 数据集和供应商依据、因子及结果覆盖。 [Mapping example / 映射示例](../assets/examples/synthetic-mapping-review/README.md) |
| Existing-system calculations / 现有产品系统计算 | `openlca_readonly.py`, `backend_contract.py`, `parameter_sensitivity.py`, `scenario_suite.py` | Absolute LCIA with native IDs and units, optional inventories and conditional reruns / 带原生 ID 和单位的绝对 LCIA，可选清单及条件式复算。 [OpenLCA workflow / openLCA 工作流](openlca-workflow.md) · [Backend capabilities / 后端能力](backend-contract.md) |
| Foreground uncertainty / 前景不确定性 | `uncertainty_readiness.py`, `foreground_uncertainty.py`, `foreground_lcia.py`, `global_sensitivity.py`, `paired_lcia.py` | Justified parameters, draws, real-engine outcomes and recorded failures / 有依据的参数、联合抽样、真实引擎结果和失败记录。 [Parameters / 参数](parameter-register.md) · [Samples / 样本](foreground-sampling.md) · [LCIA replay / LCIA 复算](foreground-lcia.md) |
| Environmental decisions / 环境决策 | `break_even.py`, `cycle_lifetime.py`, `design_targets.py`, `engineering_scenarios.py`, `pareto_decision.py` | Conditional thresholds, engineering results and separate objectives under comparable scope / 在可比范围内给出条件阈值、工程情景结果和分指标权衡。 [Design targets / 设计目标](design-targets.md) · [Pareto screening / Pareto 筛查](pareto-decision.md) |
| Quality checks and delivery / 质控与交付 | `piezocatalysis_calculations.py`, `scenario_comparability.py`, `plot_data.py`, `plot_report.py`, `research_delivery.py`, `workflow_state.py` | Anchors, comparability, optional figures, saved results and file integrity / 手算锚点、可比性、可选图表、已保存结果和文件完整性。 [Delivery example / 交付示例](../assets/examples/synthetic-delivery/README.md) |

`backend_contract.py capabilities` and `plan` run offline. Its supported calculation adapter uses the openLCA read-only client for a bound existing product system. Brightway has a standalone synthetic check, and SimaPro has [manual guidance](simapro-workflow.md). `research_delivery.py` verifies and reassembles saved records without recalculating them.

`backend_contract.py capabilities` 与 `plan` 可离线运行。其计算适配器通过 openLCA 只读客户端访问已绑定的现有产品系统。Brightway 有独立合成验证，SimaPro 提供[手动接入指南](simapro-workflow.md)。`research_delivery.py` 校验并重组已保存的资料，无需复算。
