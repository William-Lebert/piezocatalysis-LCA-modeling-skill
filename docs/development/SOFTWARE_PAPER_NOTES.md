# Software paper working notes / 软件论文工作提纲

## Research need / 研究需求

Piezocatalysis LCAs need a trace from experimental records to functional-unit inventories, background provider links, and absolute LCIA. Batch yield, actual electricity, reuse and effluent measurement can affect the result. The project keeps synthesis, treatment service and product output on their declared bases, and carries uncertainties and exclusions into the delivery.

压电催化 LCA 需要从实验记录追溯到功能单位清单、背景供应商和绝对 LCIA。批次产率、实际电耗、复用和出水测量都会影响结果。项目分别保留制备、处理服务及产品产出的声明基准，并在交付中记录不确定性和排除项。

## Method and architecture / 方法与架构

- **Research inputs / 研究输入** — Versioned model specification, evidence classes, explicit source locators and unit conversions. / 版本化模型规格、证据类别、原件定位与单位换算。
- **Foreground and background / 前景与背景** — Batch, cycle and service builders derive inventories. Mapping and coverage reviews preserve provider choices, proxy rationale, reference units and characterization factors. / 批次、循环与服务构建器推导前景清单，映射与覆盖审查保留供应商、代理理由、参考单位和表征因子。
- **Execution / 计算** — The optional backend contract plans offline and binds to an existing openLCA system for deterministic absolute LCIA. The direct openLCA client remains available. Brightway has an independent synthetic example, and SimaPro has manual guidance. / 可选后端接口先离线规划，再绑定既有 openLCA 系统进行确定性绝对 LCIA。保留原有 openLCA 入口。Brightway 提供独立合成验证，SimaPro 提供手动接入指引。
- **Uncertainty and decisions / 不确定性与决策** — Joint samples preserve shared inputs, fixed seeds and failure reasons. Threshold and Pareto methods use a common functional unit, boundary and method where applicable. Deterministic settings carry no implied probability. / 联合抽样保留共享量、固定种子和失败原因。阈值与 Pareto 方法在适用时使用共同功能单位、边界和方法。确定性设置不附带隐含概率。
- **Delivery / 交付** — Saved results, evidence, QA and replay specifications share documented digests. Scientific review covers the data and assumptions behind the files. / 已保存结果、证据、质控和交付复现规格通过摘要关联。科学审查另行核对文件背后的数据及假设。

## Evidence for manuscript claims / 稿件声明的证据

| Claim scope / 声明范围 | Evidence / 验证依据 |
| --- | --- |
| Unit and inventory traceability / 单位与清单追溯 | [Fictional batch and evidence anchors / 合成批次和证据锚点](../../piezocatalysis-lca-modeling/references/quick-start.md) |
| Existing-system calculation and lifecycle / 现有系统计算与结果生命周期 | [Backend capabilities / 后端能力](../../piezocatalysis-lca-modeling/references/backend-contract.md) and [current development evidence / 当前开发证据](DEVELOPMENT_STATUS.md) |
| Compatibility and numerical regression / 兼容性与数值回归 | [v1.8.0 upgrade and rollback / v1.8.0 升级回退](V1_8_0_COMPATIBILITY.md) and [recalculation benchmark / 复算基准](../openlca-regression-benchmark.md) |
| Real-case reproducibility / 真实案例复现 | [Protocol / 验证方案](../real-case-validation-protocol.md). Publish any real-case assertion only with authorized data, specified boundaries and independent review. / 有数据授权、适用边界及独立审查后再公开真实案例声明。 |

Use the [formal software citation](../../CITATION.cff) and attach the exact software commit or archive, test environment, example commands and checksums used for the manuscript. Report method coverage, data gaps, restricted background data and represented uncertainties. Validate the supported OS and engine claims against the candidate's actual test records before submission.

按[正式软件引用](../../CITATION.cff)引用，并记录稿件实际使用的提交或归档、测试环境、示例命令及校验和。讨论方法覆盖、数据缺口、受限背景数据和实际纳入的不确定性。投稿前以候选版的实际测试记录核对所声明的平台及引擎范围。

## Maintenance / 维护

Keep package checks, historical regression, and build rules in the [development plan](ROADMAP.md) and [source archive guide](../source-archive.md). Check the selected venue's current scope, software-review process, data availability and licensing requirements when preparing a submission.

按[开发计划](ROADMAP.md)和[源码包指南](../source-archive.md)维护包边界、历史回归和构建规则。准备投稿时，再核对所选期刊当时的收稿范围、软件审查、数据可用性和许可要求。
