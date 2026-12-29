# Software paper working notes / 软件论文工作提纲

## Research need / 研究需求

Piezocatalysis LCAs need a trace from experimental records to functional-unit inventories, background provider links, and absolute LCIA. Batch yield, actual electricity, reuse and effluent measurement can affect the result. The project keeps synthesis, treatment service and product output on their declared bases, and carries uncertainties and exclusions into the delivery.

压电催化 LCA 需要从实验记录追溯到功能单位清单、背景供应商和绝对 LCIA。批次产率、实际电耗、复用和出水测量都会影响结果。项目分别保留制备、处理服务及产品产出的声明基准，并在交付中记录不确定性和排除项。

## Method and architecture / 方法与架构

**同等处理服务 / Matched service**　[A13 合成对照](../../piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/README.md)展示净交付量如何改变按总用电得到的顺序。记录配对服务、实耗时间、电表边界和水量来源。独立调用示例检验数据交换。真实案例和第三方复验另需证据。

The [independent caller](../../piezocatalysis-lca-modeling/assets/examples/synthetic-capabilities/README.md) tests a reproducible software interface. The signed difference compares operating electricity per qualifying cubic metre. Its conditional range cannot establish a statistical interval, an LCIA ranking or live ActiLCA integration.

- **Research inputs / 研究输入** — Versioned model specification, evidence classes, explicit source locators and unit conversions. / 版本化模型规格、证据类别、原件定位与单位换算。
- **Foreground and background / 前景与背景** — Batch, cycle and service builders derive inventories. Mapping and coverage reviews preserve provider choices, proxy rationale, reference units and characterization factors. / 批次、循环与服务构建器推导前景清单，映射与覆盖审查保留供应商、代理理由、参考单位和表征因子。
- **Execution / 计算** — The optional backend contract plans offline and binds to an existing openLCA system for deterministic absolute LCIA. The direct openLCA client remains available. Brightway has an independent synthetic example, and SimaPro has manual guidance. / 可选后端接口先离线规划，再绑定既有 openLCA 系统进行确定性绝对 LCIA。保留原有 openLCA 入口。Brightway 提供独立合成验证，SimaPro 提供手动接入指引。
- **Uncertainty and decisions / 不确定性与决策** — Joint samples preserve shared inputs, fixed seeds and failure reasons. Threshold and Pareto methods use a common functional unit, boundary and method where applicable. Deterministic settings carry no implied probability. / 联合抽样保留共享量、固定种子和失败原因。阈值与 Pareto 方法在适用时使用共同功能单位、边界和方法。确定性设置不附带隐含概率。
- **Delivery / 交付** — Saved results, evidence, QA and replay specifications share documented digests. Scientific review covers the data and assumptions behind the files. / 已保存结果、证据、质控和交付复现规格通过摘要关联。科学审查另行核对文件背后的数据及假设。

## Evidence for manuscript claims / 稿件声明的证据

Use the [T-2002 evidence](DEVELOPMENT_STATUS.md#t-2002--v190-至-m3-候选的本机回归与回退) as the starting point for the M3 manuscript. Bind each claim to the eventual frozen commit and its own verification scope. / 以 [T-2002 验收](DEVELOPMENT_STATUS.md#t-2002--v190-至-m3-候选的本机回归与回退)为起点。逐项记录对应的冻结提交和验证范围。

| Claim scope / 声明范围 | Evidence and limits / 证据与界限 |
| --- | --- |
| Traceable foregrounds / 可追溯前景 | Public cases link synthetic evidence to the functional unit and inventory. The PZC, PC and PPC example checks 3.00, 3.25 and 2.25 kWh/FU for 100 mg apparent aqueous removal. LCIA is outside that example. / 公开案例追溯合成证据到功能单位与清单。三模式示例核对相同表观去除量的前景用电，范围止于清单。 [Offline reproduction / 离线复现](../../piezocatalysis-lca-modeling/references/quick-start.md) |
| Portable records / 可迁移记录 | T-2002 checks v1 stage migration, unchanged saved artifacts, relative-path reuse and rerun approval. Current scope is declared file dependencies and one offline foreground stage per resume. / T-2002 核对旧阶段记录迁移、产物保留、相对路径复用和重跑审批，当前覆盖已声明依赖，每次恢复运行一个离线前景阶段。 [Workflow example / 工作流示例](../../piezocatalysis-lca-modeling/references/workflow-portability.md) |
| Existing-system LCIA / 已有系统 LCIA | In a fictional single-process macOS openLCA 2.7.0 fixture, direct IPC and the bound backend produced 3.2 and 6.4 synthetic impact units for 1 and 2 kg of service. Source digest, snapshots and temporary result cleanup were checked. Use the supported scope per entry point. / 同一合成库的两种功能单位通过手算、直接 IPC 和绑定接口核对，原库摘要、快照及结果释放均核对。 [Platform and engine evidence / 平台与引擎验证](../../platforms/README.md) |
| Foreground uncertainty and decisions / 前景不确定性与决策 | The paired draws and actual LCIA propagation cover the documented foreground model and sample assumptions. Record failed samples, outcome denominators, method and conditional intervals. A design threshold depends on the stated category and domain. / 配对抽样和逐样本实算限于已声明前景、样本和方法，保留失败、分母及区间依据。设计阈值注明类别及适用域。 [LCIA propagation / 传播](../../piezocatalysis-lca-modeling/references/foreground-lcia.md) · [Design targets / 设计目标](../../piezocatalysis-lca-modeling/references/design-targets.md) |
| Compatibility and numerical regression / 兼容与数值回归 | T-2002 observed 30 matching CLI exits and 72 byte-identical artifacts between v1.9.0 and the candidate. v1.8.0 retained 65 exact matches with 7 documented source-digest updates. Scope timing to the tested setup. / 对所测命令、产物、历代差异和回退提供证据。计时按实际平台与案例报告。 [Upgrade and rollback / 升级与回退](../migration-notes.md) |
| Authorized real-case reproduction / 授权真实案例复现 | BiOCl software checks reproduced a frozen model's 30 impact categories. The co-batch measurement evidence and independent scientific sign-off are pending. Independent third-party execution of the public three-mode case is also pending. / 冻结模型的软件复现已核对，真实同批原始计量及独立科研签审待补。公开三模式案例也待第三方独立复验。 [Protocol / 验证方案](../real-case-validation-protocol.md) |

## Reproduction material / 复现材料

Record the source commit, input SHA-256 values, commands, Python and engine versions, method identifiers, functional-unit basis, tolerances and actual test outcomes. The following optional repository-root command builds and computes an isolated fictional openLCA cycle fixture on the verified macOS setup. With the constant cycle input it reports 35.2 synthetic impact units and an absolute increase of 1.6 when ultrasound electricity doubles. See the [openLCA workflow](../../piezocatalysis-lca-modeling/references/openlca-workflow.md) for the guarded runtime prerequisites.

记录源码提交、输入 SHA-256、命令、Python 和引擎版本、方法标识、功能单位、容差和实际验收结果。下列命令从仓库根目录运行，在已验证的 macOS 环境构建并计算隔离的合成循环算例。恒定案例的基准为 35.2 合成影响单位，超声用电翻倍后增加 1.6。守护运行条件见 [openLCA 工作流](../../piezocatalysis-lca-modeling/references/openlca-workflow.md)。

```sh
python tests/integration_synthetic_cycle_workflow.py --case constant
```

Use the [software citation](../../CITATION.cff) from the version you ran. Record its full commit and ZIP digest. Use a version DOI only for its corresponding archive. For restricted cases, share only licensed artifacts, public procedures and authorized summaries. Document the frozen functional unit, the evidence for scenario assumptions and who reviewed each scientific claim.

使用实际运行版本附带的[软件引用](../../CITATION.cff)，记录完整提交和 ZIP 摘要。版本 DOI 只用于对应归档。受限案例只共享获准产物、公开程序及许可范围内的摘要。记录冻结功能单位、情景设定依据及审核人。

## Maintenance / 维护

Keep package checks, historical regression, and build rules in the [development plan](ROADMAP.md) and [source archive guide](../source-archive.md). Check the selected venue's current scope, software-review process, data availability and licensing requirements when preparing a submission.

按[开发计划](ROADMAP.md)和[源码包指南](../source-archive.md)维护包边界、历史回归和构建规则。准备投稿时，再核对所选期刊当时的收稿范围、软件审查、数据可用性和许可要求。
