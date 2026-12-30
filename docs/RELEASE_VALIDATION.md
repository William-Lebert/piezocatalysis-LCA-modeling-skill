# 发布验收记录

## v2.8.0 · 同等处理服务下的运行用电 / Electricity for matched treatment services

**v2.8.0 · 2026-12-30**　范围限科研软件、工作流和已验证的公开合成案例。按每立方米合格净交付水比较光催化（PC）与压电光催化（PPC）。用户输入的完整性、计量质量和边界决定结果适用性。

Scope covers research software and the specified public synthetic examples. Compare operating electricity per qualifying cubic metre only after checking the treatment service, delivery evidence and meter coverage.

| 可复验问题 / Question | 证据与结论 / Evidence and interpretation |
| --- | --- |
| 相同服务吗？ / Same service? | [服务核验](../tests/test_treated_water_service.py)检查污染物、质量基准、终点、时限、合格净量及计量范围。A verified batch may still lack evidence for a difference. |
| 哪条路线用电较少？ / Which intensity is lower? | [A13](../USER_MANUAL_BILINGUAL.md#paired-water) 的 PPC − PC = 1.00/0.80 − 1.20/1.00 = **+0.05 kWh/m³**。PC has lower intensity here. Preparation is unassessed and LCIA is `NOT_RUN`. |
| 结论可否改变？ / Can the sign change? | [筛查](../tests/test_treated_water_screen.py)的矩形范围约为 [−0.060465, +0.107692] kWh/m³，两个离散组合均为正。Only the declared continuous domain permits reversal in this example. |
| 先核实什么？ / Which evidence first? | [条件建议](../piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/README.md)按基点分别固定水量或电量。A13 gives priority to net water. Changed assumptions can change the priority. These ranges carry no probability. |
| 能否独立读取？ / Can a caller reproduce it? | [独立程序](../piezocatalysis-lca-modeling/assets/examples/synthetic-capabilities/README.md)对照 v2.7.0 与 v2.8.0，核对程序版本、包摘要、输入和原生输出。The project’s example calls pinned programs without importing the calculation modules. |

**证据归属 / Evidence by revision**　七轮本地验收到 `5989427` 共 48 组，前六轮 41 组，末轮 7 组。G09 成败回放补齐后仅计一次。基线源码包通过 851 项测试。独立调用覆盖 12 组对照及 50 项离线拒收变体。复验命令见[手册](../USER_MANUAL_BILINGUAL.md#paired-water)和[双包构建](source-archive.md)。本次定稿的完整提交和制品摘要以各自包外清单为准。

The 48 groups are cumulative local evidence through `5989427`. The [five bilingual routes](../piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/routes.md) use fixed requests. Match each ZIP to its own external manifest. Run `python -B -m unittest discover -s tests -v` from the extracted source root and [replay the two versions](migration-notes.md).

**CI 基线 / CI baseline**　[b2b7ae9](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/commit/b2b7ae9a70fc371531ee081ce1e1fe8c47c374fc) 的[四项跨平台作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/52713260829)和[网站作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/52713261039)通过。正式版在此基础上绑定[版本 DOI](https://doi.org/10.5281/zenodo.25787735)，最终提交须在维护分支和主分支分别验收。Verify all five jobs on each branch at the release commit. Match both packages to the citation in that commit.

**未验证 / Outside this evidence**　固定问句不验证真实模型路由，独立调用不代表 ActiLCA 真实跨仓联调。未新增实际引擎复算。真实案例同批原件和两项签审（T-902）及第三方复验（T-905）待补。禁止据此宣称实测节能或环境优劣。

Live ActiLCA integration, model routing, new engine runs, real-case review and third-party replication require separate evidence. The example cannot establish measured savings or environmental superiority. [平台范围 / Platforms](../platforms/README.md)

## v2.7.0 · 统一科研核验 / Research evidence review

**适用范围 / Scope**　科研软件与指定合成案例。`review` 汇总独立证据，用户仍需确认功能单位、系统边界、数据库身份及数据适用性。The checks cover software behavior and specified synthetic cases. Users must establish how their measurements, model, database and functional unit relate.

| 核验项 / Check | 可复核结果 / Evidence | 解释边界 / Limit |
|---|---|---|
| [实验资料 / Campaigns](../piezocatalysis-lca-modeling/references/research-review.md) | 76 个精确记录、1 项缺测、1 项低于定量限。76 exact observations, one missing dry yield and one effluent reading below the 12 mg/L quantification limit. | 两项保留 `null`。Neither is a measured zero. |
| [过程与因子 / Providers and factors](../tests/test_research_review.py) | 33 条连接，1 个基本流，1 个影响类别，因子 1.6。33 links and one verified flow–category pair with factor 1.6. | 地域未独立核实，仅检查指定组合。Geography remains unverified. Only the selected pair was checked. |
| 绝对结果 / Absolute results | 1 kg 合成服务对应 33 × 1 + 2 = 35 kg 排放，对应 56 个合成影响单位。For 1 kg of synthetic service, 35 kg × 1.6 = 56 synthetic impact units. | 手算对照相对与绝对容差各 1e-12。报告贡献核对另用相对 1e-6、绝对 0。Hand checks use 1e-12 for both tolerances. Contribution checks use relative 1e-6 and absolute 0. |
| [异常隔离 / Isolation](../platforms/README.md) | 重复过程、流受损、因子重复、缺失、显式零和不可读。All six response-copy controls recovered on each platform. | 未向引擎写入故障。These cases test diagnostics on response copies. |
| [旧交付 / Legacy deliveries](migration-notes.md) | 核对 3 批 10 例和 18 个 CSV 对照。Checks covered 10 cases in three batches and 18 CSV controls. Delivery warnings were retained. | 完整性校验不能代替签审。Integrity checks do not establish scientific validity. |

**证据归属 / Provenance**　[功能基线 3df1211](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/commit/3df121163d13d2c134af573b61fc6e1d34ff7449) 的[核心 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/51735302522)、[网站 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/51735302532)和[三平台 IPC](../platforms/README.md)分别验收。The maintenance runs and engine checks belong to that revision. The source manifest identifies the packaged commit. The final release changes documentation, citation metadata and its tests only. The nine engine results are counted once.

**复验 / Reproduce**　按[源码验收步骤](source-archive.md)运行全量测试。在源码根目录分别运行统一核验和贡献、单位专项。两组有重叠。Run the overlapping review and validation checks from the source root without a live server.

```sh
python -m unittest discover -s tests -p test_research_review.py -v
python -m unittest discover -s tests -k hotspot -k category_unit -k invalid_impact_unit -k unbalanced_stage -v
```

T-902 同批原件和两项签审、T-905 第三方独立复验待补。软件测试不支持实测环境优势或概率声明。Same-batch source records and both reviews under T-902, and independent reproduction under T-905, remain pending. Synthetic checks do not establish real-world superiority or probability estimates.

## v2.6.0 · 科研工作流与合成案例 / Research workflows and synthetic cases

**声明范围**　从 v2.5.0 到 v2.6.0，新增核对覆盖从用户表格到前景清单、背景连接与批量复算的工作流。可验证的是指定输入、单位和边界下的软件行为。输入的完整程度、测量质量、背景数据适用性和人工评审仍决定结论能否用于研究。

**Scope**　Changes since v2.5.0 help users trace source tables through foreground inventories, background connections and batch calculations. The evidence below covers research software and specified synthetic cases. Applying the results requires suitable measurements, background data and review.

| 声明 / Claim | 验收方法 / Check | 限制 / Limit |
|---|---|---|
| 电表与回收量 / Meter and recovery | [AF02](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/blob/f4670cdffb1694ed45bd2e2c4edf92f239dfcafe/website/tests/fixtures/AF.csv) 按 [手册 / Manual](../USER_MANUAL_BILINGUAL.md) 核对 135 mg 目标。Three runs consume 0.108 kWh by meter or 0.120 kWh at constant power. | 两种口径分开。每次 120 mg 去向待核。Keep the mass gap unresolved. |
| 制备与电表 / Allocation and metering | [A10–A11](../piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/README.md) 新增干质量分配 8 × 0.05/0.20 = 2 kWh。Count the reused charge once. | 总表 1.2 kWh 已含 0.8 与 0.4。Unresolved overlaps leave the total unknown. |
| 水服务配对 / Paired water service | [A13](../piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/README.md) 用净达标交付量作分母。PPC − PC = 1.00/0.80 − 1.20/1.00 = +0.05 kWh/m³, absolute tolerance 1e-12 kWh/m³. | 仅运行用电，不能据此宣称节能或环境优势。LCIA 为 `NOT_RUN`。No measured savings or environmental ranking. |
| 用量与映射 / Quantities and mapping | [连接检查 / Link checks](../tests/test_foreground_links.py) 拒绝歧义映射列，核对参考交换方向与单位。Invalid demand must leave scaled amounts unavailable. | 保留可核对行。A missing provider needs review even if calculation succeeds. |
| 表征覆盖 / Factor coverage | [覆盖检查 / Coverage](../tests/test_mapping_coverage.py) 同类别等价 UUID 重复需标错。The same flow may have different factors in distinct categories. | 覆盖按类别隔离，受影响的绑定须在批量复算前拦截。Coverage alone cannot validate an impact method. |
| 异常与恢复 / Failure and recovery | [批量回归 / Batch tests](../tests/test_foreground_lcia_batch.py) 核对超时原因、迟到结果复查及后续样本。Keep the original error and compare later samples to controls. | 回环测试与[实际 IPC / Live IPC](../platforms/README.md)分列。No guarantee of cleanup after client shutdown. |

**v2.6.0 定稿依据 / Release evidence**　[候选 6c6f49a](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/commit/6c6f49a66660dda5ff23a4c55910d50995390734) 的[四项核心作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50320067287)和[网站作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50320067393)均通过。三端实际引擎与恢复数据见[平台说明](../platforms/README.md)。The release updates citations, their test and documentation. The engine measurements belong to 6c6f49a. See the release manifest for the packaged revision.

**RC1 记录 / RC1 evidence**　维护分支候选 `afe0636b7733bfdc5b721d952f70eb38ce7b865b` 的[四项核心作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50306400169)和[网站作业](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/50306404763)均通过。回环测试覆盖超时、补释放和重试。实际引擎压力记录按运行提交单列，见[平台范围](../platforms/README.md)。复验时按包外清单核对具体提交和 SHA-256。

The five linked jobs verified RC1. Loopback tests cover timeouts, late disposal and retries. Record live engine runs against the revision actually tested. Match each build to its external manifest. The [source ZIP](source-archive.md) contains the Skill and public fixtures. Use the matching Git checkout for website tests.

**待补 / Open evidence**

- **T-902 · PARTIAL**　同批制备与运行原件、领域研究者和独立 LCA 审查者签审仍待补。A real case requires linked batch and run records plus domain and independent LCA reviews. 缺测按注明来源的确定性情景处理，不推定概率或置信区间。Missing measurements stay explicitly sourced deterministic scenarios. They provide no probability distribution or statistical confidence interval.
- **T-905 · NOT_EVALUATED**　待第三方提交环境、输入摘要、命令、原始输出、差异与签审。Internal cross-platform tests establish neither independent replication nor validation of a real material.

[升级和回退 / Upgrade and rollback](migration-notes.md) · [版本变更 / Changes](../CHANGELOG.md)

## v2.5.0 · 多案例工作台与科研交付

[版本 DOI](https://doi.org/10.5281/zenodo.25128512) · [全系列 DOI](https://doi.org/10.5281/zenodo.23813629)

功能冻结 `e4027ab77a903457cc63b3c2c6e3ec859e4da353` 的 Windows、macOS、Linux 3.11、Linux 3.12 与网站 CI 均通过。本表记录功能冻结时的验证范围。源码包包含本地工具、测试和公开合成样例，网站源码见对应 Git 版本的 `website/` 目录。[核心 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/48987383786) · [网站 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/48987383796)

| 项目 | 验收范围 |
| --- | --- |
| 自有多案例 | 公开 PC／PPC 合成案例复验原始输入摘要、只读预检、逐例缺件隔离、不可比及用原清单换目录恢复。旧 `/1` 与处理水 `/2` 均可复验。 |
| 表格交接与背景连线 | 核对中英文表格交接和数值精度，复核公开 N17 合成案例的目标用量、连接报告摘要和漏连诊断。留存 IPC 报告用于界面回放。 |
| 科学解释 | 验证范围为科研软件和公开合成案例。T-902 与 T-905 继续等待对应科研证据。 |

## v2.4.0 · 合格净交付水量与配对用电

归档包含 MIT 科研软件、双语文档与可公开复算的合成案例。功能冻结提交 `1c6ac4157bf923df29e36f95cab53d820f6036c5` 的 Windows、macOS 和两项 Linux CI 均通过。正式提交更新引用及版本说明，源码包附带最终提交和逐文件 SHA-256。[功能冻结 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47550229699) · [版本 DOI](https://doi.org/10.5281/zenodo.24869516)

| 项目 | 验收范围 |
| --- | --- |
| 交付水量前景 | 以 1 m³ 确认合格的净交付水为功能单位。核对出水阈值、删失、实际停机、顺序返工、新增干基催化剂制备分配，以及总表和分表覆盖。零交付或缺测时保留已知量和原因。 |
| 配对与科研交付 | 批次及交付采用显式 `/2` 格式。合成正例的 PC、PPC 运行用电为 1.20、1.25 kWh/m³。服务不匹配或证据不足时不给定差值。只读验证覆盖缺件隔离、摘要与附件篡改、原清单换新目录恢复。[复算示例](../piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/README.md) |
| 历史与平台 | 候选与旧版基线的 72 份旧快照及含五材料的 138 份复跑文件逐字节一致，39 个历史完整批次和 112 份旧单例可只读核验。本版公开验收覆盖离线前景与交付，既有引擎证据见平台说明。[平台范围](../platforms/README.md) |
| 研究待补 | 合成用电差按声明口径解释。T-902 等同批原件和两项签审，T-905 等第三方复验。BiOCl 缺测按确定性情景处理。 |

## v2.3.0 · 多案例批次完整性与恢复

归档范围为 MIT 科研软件、双语文档与合成案例。功能冻结 `53130a21608958dc812b90a8baebc4c880193e45` 已通过 Windows、macOS 和两项 Linux CI。正式提交沿用同一运行代码，随包清单绑定正式提交与逐文件 SHA-256。[功能冻结 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47473984445) · [版本 DOI](https://doi.org/10.5281/zenodo.24852482)

| 项目 | 验收范围 |
| --- | --- |
| 批次完整性与恢复 | `verify-batch` 只读核对输入摘要、逐例产物和保存摘要。退出码区分完整批次、含已记录失败的完整批次及完整性错误。合成回归验证已有输出保护、清理失败诊断及原清单换新目录恢复。 |
| 历史兼容 | 以 v2.2.0 归档包为对照，核对三组合成与本机历史输入的清单和恢复产物。30 个历史完整批次与 88 份历史单例交付通过只读复验。 |
| 科学范围 | 公开合成批次覆盖前景与科研交付。用电手算锚点和不可比性结果复验通过，未知用电保留为空值。批次示例的 LCIA 为 `NOT_RUN`。实际 openLCA IPC 的既有验证范围见平台说明。[平台范围](../platforms/README.md) |
| 分发与待补 | 正式分发使用源码 ZIP 与包外校验清单。T-902 等同批原件和两项签审，T-905 等第三方原始输出及签审。BiOCl 缺测按确定性情景处理。[源码校验](source-archive.md) · [真实案例协议](real-case-validation-protocol.md) |

## v2.2.0 · 多案例前景与科研交付

公开归档范围为 MIT 许可的科研软件、双语文档与已验证的合成案例。功能冻结提交 `aaab3c987ea052df72dd1e598f32870a67cacc54` 通过 Windows、macOS 和两项 Linux CI。正式提交在同一功能基线上更新引用与验收说明。正式提交和逐文件摘要以源码包随附的清单为准。[功能基线 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/47259783956) · [版本 DOI](https://doi.org/10.5281/zenodo.24811947)

| 项目 | 验收范围 |
| --- | --- |
| 合成前景 | `piezolca.py batch` 的恒定、变化精确和删失三类输入均完成前景构建、交付组装和校验。前两例用电分别与手算的 3.00 kWh/100 mg 功能单位及 1.74 kWh/54 mg 功能单位一致。第三例保留空值和删失状态；功能单位不兼容被明确记录。 |
| 故障与追溯 | 四项批次回归和一项 CLI 回归覆盖原始摘要核对、失败原因、继续处理后续案例、避免覆盖已有输出、清单与交付的追溯。新批次入口的验收止于前景和交付校验，批次示例的 LCIA 为 `NOT_RUN`。 |
| 历史兼容与平台 | 复核既有 CLI 和科学交付。三平台实际 openLCA 2.7.0 IPC 证据沿用已验收的 `e85c2a5` IPC 实现，本版批次 CI 覆盖离线合成流程。[平台范围](../platforms/README.md) |
| 分发 | 先从同一提交重建源码包并比对逐文件摘要，再核对两处公开下载的 ZIP 与包外清单。[源码归档校验说明](source-archive.md) |
| 真实案例与独立复验 | BiOCl 缺测按确定性情景。T-902 待同批原件和两项签审，T-905 待第三方原始输出和签审。[真实案例协议](real-case-validation-protocol.md) |

## v2.1.0 · 科研软件与合成案例

公开归档范围为科研软件源码、双语文档与已验证的合成案例。运行基线为 `4b9cb36bd18ea976120648a14994ee52f6bea6ac`。正式标签、源码 ZIP 与随包清单绑定最终提交 `0e46eb71907ac9f970cf43684f5fd9ff5e9b6958`。[运行基线 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/46863468642) · [GitHub Release](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/releases/tag/v2.1.0) · [正式归档 DOI](https://doi.org/10.5281/zenodo.24747548)

| 项目 | 验收范围 |
| --- | --- |
| 工程 | 运行基线与正式提交的 Windows、macOS 和两项 Linux CI 分别全部通过。正式提交的四个作业均执行两项目标筛查回归和七项引用元数据测试。[正式提交 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/46871168421) |
| 分发 | GitHub Release 与 Zenodo 的 315 文件源码 ZIP 和包外清单逐字节一致。[源码归档校验说明](source-archive.md) |
| 合成科学证据 | 复用固定功能单位、边界、数据库与方法下已验收的绝对 LCIA，逐项核对阈值、等号、单位、结果 ID 与缺项原因。三模式合成前景在 macOS 和隔离 Linux 上复验。 |
| 兼容性 | 复核旧 CLI、历史合成交付、Unicode 路径迁移和回退。旧规格的 Pareto 输出逐字一致。 [迁移说明](migration-notes.md) |
| 真实案例与独立复现 | BiOCl 缺测继续按确定性情景。T-902 的同批原件和两项签审待补。T-905 第三方独立复验待原始输出与签审。[真实案例协议](real-case-validation-protocol.md) |

## v2.0.0 · 科研软件与合成案例

公开归档涵盖科研软件源码、双语文档和已验证的合成案例。运行基线为 `230aca681d52e7d5f2b86168ad8c25da36be675a`。发布标签、完整提交及逐文件校验以 Release 和随包 `source-manifest.sha256.json` 为准。 [公开发布](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/releases/tag/v2.0.0) · [归档引用](../CITATION.cff)

| 项目 | 验收范围 |
| --- | --- |
| 自动回归 | 运行基线的 Windows、macOS 和两项 Linux CI 通过。干净解包 Python 3.11 的 493 项本机测试通过。 [基线 CI](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/46638254786) |
| 实际 openLCA 2.7.0 | macOS、Windows ARM64 来宾的 x64 发行版和原生 Debian x86_64 分别复算合成批量，核对 71 个有效样本、142 个绝对 LCIA 和 639 个清单值。49 条无效样本保留原因。单次及批量异常结果释放均有实测。 [平台范围](../platforms/README.md) |
| 兼容与回退 | v1.9.0 的 30 条旧 CLI 和 72 份产物一致。抽查 v1.8.0，核对历史交付及 Unicode 路径工作流的迁移和回退。 [迁移说明](migration-notes.md) |
| 科学范围 | 公开合成模型覆盖前景不确定性和手算设计阈值。真实案例的独立计量核对与签审按 T-902 另行验收。 [真实案例协议](real-case-validation-protocol.md) |
| 分发 | 源码包与包外清单绑定最终提交。两处公开归档采用同一源码 ZIP 和清单。 [源码归档](source-archive.md) |

## 历史候选 · v2.0.0-rc.3 实测

工程证据绑定冻结提交 `6815e4fab4264ec9cd5f72bfeaeabc57707842b7`。本地文档候选根据实测补录支持范围，候选提交、源码包与逐文件摘要以随包的 `source-manifest.sha256.json` 为准。状态 **NOT_PUBLISHED**。

| 门槛 | 当前证据及待办 |
| --- | --- |
| 工程 | rc.3 的 Windows、macOS 与两个 Ubuntu CI 作业均通过。实际 IPC 的 Windows 证据覆盖 ARM64 来宾内的 x64 openLCA 2.7.0。Linux 原生 Debian 12 x86_64 默认配置 6/6 冷启动通过，18 轮绝对 LCIA、快照和恢复后原超时 ID 核对通过。QEMU TCG 默认配置的启动故障单列为已知限制。 [平台与引擎范围](../platforms/README.md) |
| 科学 | 授权 BiOCl 冻结模型已完成软件复现。T-902 仍待同批浓度与校准、净干重、用电原件、实际边界及代理证据，以及领域研究者和独立 LCA 审查者分别签审。缺测按确定性情景处理。 [真实案例验收协议](real-case-validation-protocol.md) |
| 归档 | 本地文档候选单独构建和核验。正式引用沿用 v1.9.0。完整 M3 等待 T-902、最终源码包复验及正式发布授权。 [源码归档](source-archive.md) |

## v2.0.0-rc.1 · M3 本地冻结

冻结分支为 `codex/v2.0.0-rc.1`，软件基线为 `a86349b`。该次候选的提交、逐文件摘要和 ZIP 校验值见当时的包外清单。以下为 rc.1 冻结时的记录，较新的验收见上节。

### A 工程

| 检查 | 状态 | 依据 |
| --- | --- | --- |
| 候选身份与源码范围 | PASS（本地） | v1.9.0 是候选的直接开发起点。T-2003 后只补验收和路线文档，包外清单记录唯一提交、源码文件和包摘要。 |
| 单元与合成测试 | PASS（本地） | macOS arm64 的 CPython 3.11 基线 487 项通过。从冻结解包复验本机 Python 3.11 和 3.12，按日志登记可选绘图跳过。 |
| 平台与 Python | PARTIAL | 本机结果覆盖所列 macOS 环境。当前候选远端 CI 为 NOT_RUN，v1.9.0 的 Windows、macOS、Linux CI 用作历史证据。 [支持范围](../platforms/README.md) |
| 实际 IPC、集成、结果释放 | PASS（macOS 2.7.0） | T-2002 对照同一合成库的直接 IPC 和契约。冻结复核新增实跑 T-1003 和 T-1103 的同口径合成计算、失败及清理。当前 Windows 和 Linux 实际引擎尚未验收。 |
| 同口径数值与端到端计时 | PASS（T-2002 所测范围） | 四对合成情景复算核对 LCIA、贡献、清单和快照。两版计算路径和守护组件相同，配对计时记录本机波动。冻结期间计算代码保持与复核一致。 |
| 历史 CLI、Schema、迁移和回退 | PASS（本机） | 同批 30 条旧命令和 72 份产物在 v1.9.0 与候选间一致。抽查 v1.8.0，并实证旧交付、便携工作流迁移、回退及审批拒绝。 [迁移说明](migration-notes.md) |
| 路径、依赖、凭证和许可 | PASS（已审包与环境） | 复用受控源包路径及凭证审计和路径测试。查询 61 种公开 PyPI 版本组合，实际绘图及锁定 Brightway 环境无匹配，历史 Brightway 取证清单记录匹配项并标为历史用途。 |

### B 科学

| 检查 | 状态 | 依据 |
| --- | --- | --- |
| 功能单位、边界、分配、能耗、证据、背景映射和 LCIA coverage | PASS（声明的合成范围） | 复用受控合成模型、手算锚点和既有输入。三模式案例只覆盖前景，T-1003 专门跑了缺表征因子分支。 |
| 不确定性和决策的独立数值锚点 | PASS（声明的合成范围） | 固定种子实算 71 个有效样本，49 个无效样本留因。核对 142 个绝对 LCIA 和 639 条清单量，验证超时保留原因、结果释放和恢复。设计目标 18 次实算、36 项 LCIA 对上手算，最低干基产率为 5 和 6 g/批，最大用电为 2.5 和 2.0 kWh/批，按两个合成类别报告。 |
| 真实、合成、近似及情景标注 | PASS（声明范围） | 分开标注可复现的冻结模型、合成案例和条件性结论。Brightway 为独立合成算例；SimaPro 为手动指引。 |
| 不确定性及可比性边界 | PASS（声明的合成范围） | 统计结果以成功样本和已声明前景为范围，失败保留原因。BiOCl 水热用电和干基产量采用可追溯的确定性情景。 |
| 独立真实案例与第三方复验 | PARTIAL | T-902 冻结 BiOCl 模型的软件复现已留证。同批原始计量、处置边界和领域研究者及独立 LCA 审查待补。T-905 合成示例已有本机复现，独立第三方仍为 NOT_EVALUATED。 |
| 公开数据及许可 | PASS（源码范围） | 候选分发源码、文档和合成资料。真实实验文件与商业背景数据库留在受控本机。 |

### C 归档

| 检查 | 状态 | 依据 |
| --- | --- | --- |
| README、CHANGELOG、双语手册、版本及迁移说明 | PASS（候选） | T-2003 从干净包实跑使用说明。CHANGELOG 保持 Unreleased；正式引用对应 v1.9.0。发布说明草稿随本地验收保存。 |
| CFF、Zenodo 与作者角色 | PASS（现有正式记录） | 已读公开 v1.9.0 记录，核对 MIT、作者及项目负责人 Pu, Xiaoyu 和贡献者 Gu, Jing（Related person）；与仓库引用一致。 |
| 元数据与 DOI 边界 | PASS（本地） | `.zenodo.json` 保持无固定 version、doi；v1.9.0 版本 DOI 和现有概念 DOI 已核对。v2.0.0 版本 DOI 待正式归档时分配。 |
| 源码、示例、许可和包外清单 | PASS（本地） | 构建器审计提交文件；两次构建核对同一 SHA-256 和逐文件清单，干净解包复验。 |
| 公开包范围 | PASS（已审范围） | 白名单与凭证扫描覆盖归档内容。包外验收、授权库和未许可真实资料留在本机。 |
| 发布路径、归档范围与授权 | PENDING | 已核对 GitHub 上的 v1.9.0 与现有 Zenodo 概念记录。正式范围及是否通过同一手动路径延续，留待归档前核对并批准。 |

综合归档的下一项科学工作是 T-902 补齐真实计量和独立审查。候选同一提交的跨平台 CI 和实际引擎支持另以实际证据登记。 [里程碑顺序](development/ROADMAP.md)


## v1.9.0 科研软件归档

经项目方批准，此版归档覆盖压电催化 LCA 科研软件、公开文档与已验证的合成案例。软件验证包括旧版兼容、前景不确定性和环境决策的合成用例，以及 macOS openLCA 2.7.0 的指定计算对照。BiOCl 冻结模型的软件复现已有单独记录，同批实验原始计量与独立科研签审待补。

发布基线为已通过 Windows、macOS 与两项 Linux CI 的仓库快照 [abe9df4](https://github.com/William-Lebert/piezocatalysis-LCA-modeling-skill/actions/runs/46418565023)。归档提交的差异限于版本说明、引用及相应测试。可分发 ZIP 和包外 SHA-256 清单随版本提供。版本 DOI [10.5281/zenodo.24689036](https://doi.org/10.5281/zenodo.24689036) 属于既有概念 DOI [10.5281/zenodo.23813629](https://doi.org/10.5281/zenodo.23813629)。


## 历史候选验收

T-2004 冻结从 `v1.8.0` 直接升级的累积 `v1.9.0-rc.2`，以本地分支 `codex/v1.9.0-rc.2` 和源码包外 `source-manifest.sha256.json` 所载完整提交标识为准。首次维护分支 CI 发现 Windows 上的归档换行与超时测试问题。第二候选只修这两处和相关说明，开放的科研计算路径沿用第一候选。候选包括证据与交付、前景不确定性、环境决策支持和可选 openLCA 后端。范围及既有验收见[开发状态](development/DEVELOPMENT_STATUS.md)与[升级及回退](development/V1_8_0_COMPATIBILITY.md)。

状态为 **NOT_PUBLISHED**。正式软件引用仍指向已核实的 v1.8.0 归档。这次候选准备面向 GitHub 仓库更新，正式 GitHub Release 和 Zenodo 归档另行授权。路线图上的 M3 和 v2.0.0 仍须完成综合科研验收。

## A 工程

| 检查 | 状态 | 依据 |
| --- | --- | --- |
| 固定提交、边界和唯一快照 | PASS | v1.8.0 是候选的祖先。冻结清单记录提交、ZIP 和逐文件哈希。 |
| 适用单元、合成测试及跳过说明 | PASS（本机） | 按原测试入口重跑冻结解包。有绘图依赖与纯标准库环境的结果分别记录。 |
| 声明的各平台及 Python 版本 | NOT_RUN（远端） | 第一候选的 macOS 和 Ubuntu 通过，Windows 暴露跨平台问题。第二候选的维护分支及主分支 CI 另记实测结果。已有 macOS 实机验收。 |
| openLCA IPC、集成及回归 | PASS（macOS） | 2.7.0 合成库核对原生与契约 LCIA、清单、快照及超时释放。Windows 新入口真机仍待验。 |
| 同口径性能及数值 | PASS（所测本机范围） | T-2002 相同库、方法与归档的 200 项 LCIA、1,416 项贡献和 17,456 行清单逐项一致。BiOCl 初批变慢未在独立复跑重现。可选守护模式的全库摘要开销单独记录。 |
| 数据、CLI 与 Schema、迁移和回退 | PASS | 30 条历史命令和 72 份输出对比，差异限经核验的源码摘要。演示两份 v1.8.0 交付在独立目录升级和旧版回退。 |
| 缺陷、路径、秘密和授权文件 | PASS（已审范围） | 原构建器核对 ZIP 与 Git、固定守护 JAR、路径边界和凭证。当前本机绘图与锁定 Brightway 环境未匹配 OSV 公告，历史依赖记录仍标注勿用于安装。 |

## B 科学

| 检查 | 状态 | 依据 |
| --- | --- | --- |
| 功能单位、边界、分配、能耗、证据、映射和 LCIA 覆盖 | PASS（纳入的合成能力） | 按已有合成前景、清单、映射、影响方法和软件联调对照。真实资料的审查边界单列。 |
| 新增方法的独立锚点与容差 | PASS（所申报的合成范围） | T-1001 至 T-1005、T-1101 至 T-1105 和 T-2001 的验收记录分别列出抽样、绝对 LCIA、效应、阈值、循环、工程情景和多目标检查。 |
| 真实、合成、近似及情景标注 | PASS | 公开数据为合成。Brightway 仅独立合成试验，SimaPro 为手动指引。真实模型复现的细节留在授权本机。 |
| 不确定性和可比性边界 | PASS | 已验证范围为声明的前景、固定库及方法。BiOCl 缺测采用确定性情景。概率及环境优势声明需符合各自资料与审查条件。 |
| 真实案例与独立科学签审 | NOT_EVALUATED（M3 待补） | T-902 完成冻结模型的软件复现。原始计量和独立科学签审仍待完成，v1.9.0 仓库候选仅申报已验证的软件与合成范围。 |
| 资料与数据库许可 | PASS（源码范围） | 仅分发 MIT 源码、文档、模板、项目自有守护器及虚构案例。获授权的真实或商业数据留在本机。 |

## C 归档及发布

| 检查 | 状态 | 依据 |
| --- | --- | --- |
| README、CHANGELOG、双语手册、升级及版本说明 | PASS（候选） | README 正式引用为 v1.8.0。候选变更保存在 Unreleased，双语手册和升级回退已实跑。发布说明草稿在本地验收证据内。 |
| CFF 与 Zenodo 元数据、作者贡献角色 | PASS | v1.8.0 公开记录和仓库元数据已核对。保持唯一引用作者及项目负责人 Pu, Xiaoyu 和贡献者 Gu, Jing（Related person）。 |
| `.zenodo.json` 的版本与 DOI 约束 | PASS | 原元数据和测试保留，归档时按获批路径实际确认。 |
| 版本 DOI 与概念 DOI | PASS | 两者与 v1.8.0 公开记录匹配，v1.9.0 候选无独立 DOI。 |
| 源码包、示例、许可证、报告、清单及 SHA-256 | PASS（本地） | 同一提交独立构建两次，ZIP、清单及干净解包重核。 |
| 包与源码一致，公开边界 | PASS（本地） | 自动审计 ZIP 与 Git 内容，仓库跟踪路径、秘密、二进制和私有资料边界受检。 |
| 远端机制、概念归档、账号设定 | PARTIAL | GitHub 只读核对主分支及 v1.8.0 标签。已核实正式版本和概念 DOI。Zenodo 账号内的集成状态尚未核验。[官方 GitHub 归档流程](https://help.zenodo.org/docs/github/archive-software/github-upload/) |
| 用户批准发布 | NOT_RUN | 获得明确授权后才推进维护分支的远端 CI、主分支更新或正式归档。 |

## 下一步

先经用户授权，把冻结提交送入 GitHub 维护分支。核对 Windows 和 macOS 的同一提交 CI，并记录适用的 Linux 作业。达到项目发布条件才更新主分支。正式 v2.0.0 的科研验收、GitHub Release 与 Zenodo 集中归档按 [M3 执行计划](development/CODEX_PROJECT_EXECUTION_PLAN_v1.8.0_to_v2.0.0.txt) 办理。
