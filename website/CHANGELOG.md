# PiezoLCA web

## Unreleased · 混合时长记录预检

工作流识别各实验的净运行或总时长口径，切换单位后保留选择。预检按行核对独立总时长，定位并拦截暂停超过总时长的记录。历史项目按保存的选择恢复。

The workflow reads net or elapsed time per run and preserves the selection across unit changes. Preflight checks separately recorded elapsed times and blocks rows whose pauses exceed the total duration. Saved projects retain their original choices.

## Unreleased · 逐实验功率口径与净运行时长

混合记录可逐行核对全程平均功率、开机功率和待机用电。启停时长差恰好等于暂停时提示用户确认净运行时长，避免重复扣减。映射表在处理用电行标注本次时段异常。保留旧项目的原始摘要核验。

Review full-period averages, operating power and standby consumption per run. When the duration discrepancy matches a pause, confirm whether the recorded time already excludes it. The mapping table places local timing warnings on treatment electricity. Saved projects retain their original digest checks.

## Unreleased · 平均功率已含分表的边界核对

平均功率与运行时长推算的用电恰好等于已含分表合计时允许交接。超额仍会拦截。快速审查与引导建模在每次生成时复用当行的分表核对结果，编辑后重新核对。间歇模式按运行段和待机段的用电之和核对。

Included device readings may equal the energy calculated from average power and duration. Any excess still blocks handoff. Quick Audit and Guided LCA reuse the device review within each row and check again after edits. Intermittent operation uses the sum of active and standby energy.

## Unreleased · 实际处理时段与间歇用电

工作流可核对实际启停、投加、回收和下游复用时刻。全程平均功率沿用原时长，开机功率按运行时间计算，暂停可确认断电或映射待机功率。关联贡献图保留时间警示及映射暂停列后仍未解释的电表差异。

The workflow checks treatment start and end times against dosing, recovery and downstream reuse. Operating power can be paired with active duration and a separate standby load. Full-period averages and meter readings retain their original basis. Linked figures carry timing warnings and unresolved meter differences for pause-mapped records.

## Unreleased · 平均功率与独立分表、处理时间窗口

主设备采用平均输入功率时，可追加独立计量的辅助设备。工作流核对投加至回收的可用时长，提示来源及下游复用实验，保留记录值。旧项目仍按原摘要核验。

Average input power can now be combined with independent device readings. The workflow flags treatment durations longer than the dosing-to-recovery interval, including in downstream reuse and linked figures. Original readings and saved project digests are preserved.

## Unreleased · 单行审查的投加量复用

快速审查、引导建模和电表提示在同一次审查中复用每行的投加量。单选时仍检查其他行的来源冲突，保留投加与回收时间警示。修改表格或映射后重新核对。

Quick Audit, Guided LCA and meter notes reuse each dose reading within a review. Selecting one run preserves checks for conflicting sources in other rows and warnings about dosing and recovery times. Edits start a new review.

## Unreleased · 投加与回收时间核验

同时映射投加和回收完成时刻后，工作流按实验核对先后。全表区分时间倒置与信息不足，可定位来源及受影响的复用实验。映射表和关联贡献图保留警示。旧项目按原摘要恢复，科研计算及导出字段不变。

The workflow checks dosing and recovery within each run. The table review distinguishes reversed events from unresolved times and links to affected runs. Mapping exports and linked figures preserve these warnings. Existing project digests, calculations and export fields remain compatible.

## Unreleased · 回收剩余量与复用时刻

已标为处置的回收料有去向未核清时提示剩余量。工作流可按带时区的时间戳比较来源与复用记录，支持分别映射回收完成和投加时刻。关联贡献图和映射表保留提示。科研计算、导出字段及原项目摘要验证保持不变。

Workflows flag unallocated mass after recorded disposal and compare time-zone-aware reuse records. Recovery completion and dosing times can be mapped separately. Linked contribution charts and mappings carry the warnings. Calculation rules, export fields and saved input verification are unchanged.

## Unreleased · 跨级复用日期与回收去向

工作流可跨过缺日期的中间实验核对复用顺序，按回收来源核对复用、处置与留样的合计。前景映射与关联贡献图保留异常提示。原有清单计算和导出字段不变。

Workflows check dated endpoints across undated transfers and compare reuse, disposal and reserved samples with each recovery. Linked contribution figures and foreground mappings carry warnings. Inventory calculations and export fields are unchanged.

## Unreleased · 版本与引用

首页和关于页从正式归档引用读取版本与 DOI。关于页单独链接当前提交的引用文件，并说明如何引用尚未归档的软件。

The home and project pages pair each version DOI with the archived release. The project page links to citation metadata at the build commit and explains how to cite a build awaiting archival.

## Unreleased · 多级催化剂复用与实验日期

下游实验可追溯上游复用异常，关联的映射表和贡献图保留警示。按来源编号核对完整日期，定位提前复用。同日或日期不明时提示查证。保留旧项目摘要、任务字段和科研计算。

Downstream runs now carry upstream reuse findings through the mapping table and linked contribution figures. The workbench checks dates by source ID and flags early reuse. Same-day or uncertain dates need supporting records. Saved input digests, task fields and calculations are preserved.

## Unreleased · 单选实验的物料核对

Quick Audit 和 Guided LCA 生成单条任务或重建提示时，无批号和复用关联的实验只读取所选行的新领量。库存、复用和回收核对共用本次投加量换算，仍检查其他行的投加来源冲突、同批领用及跨实验复用。

When preparing a single run or rebuilding its review notes, Quick Audit and Guided LCA read only that run’s fresh withdrawal if there are no batch or reuse links. Stock, reuse and recovery checks share dose conversions within each review. Checks across runs still flag conflicting dose sources, batch withdrawals and shared recoveries.

## Unreleased · 跨实验复用与催化剂干质量

按来源实验编号汇总回收料的实际分配，定位超量复用和投入差额。计算预览、Quick Audit 与 Guided LCA 分列显示实际新领、投加和每次情景分摊。保留实测零值、缺测和已有任务格式。原项目按保存时的映射恢复。

Trace reused dry catalyst by source run, check split recoveries and flag a mismatch between recorded inputs and the dose. The preview, Quick Audit and Guided LCA distinguish actual withdrawals, full doses and per-run scenario allocations. Measured zeros, missing values, task formats and saved mappings are preserved.

## Unreleased · 配液体积与逐次投加量

识别英文配液体积列和原始表头，按实验提示配液与进水体积的差异。Quick Audit 和 Guided LCA 逐行采用有效的称量或浓度记录，支持单独选择来源。预览、领用、回收核对与导出使用同一选择，保留缺测、原始单位和历史项目摘要。

Quick Audit and Guided LCA recognize more dosing volume headers and flag differences from the influent volume. Each run can use weighed dry mass or loading at dosing. The preview, withdrawal and recovery checks and task exports use the same choice. Missing values, source units and saved project hashes are preserved.

## Unreleased · 催化剂投加浓度与批次领用

Quick Audit 和 Guided LCA 支持用投加浓度与实际配液体积换算干质量，防止把 mg/L、mg·L⁻¹ 或 mg L-1 当成 mg。称量和换算不一致时列出差额并要求选择来源。按批号核对新领量、干产量、期初库存和外来补料。目标情景与复用假设不扣减库存。原始科研字段、核心计算及导出结构不变。

Quick Audit and Guided LCA convert catalyst loading and dosing volume to dry mass, guard against incompatible source units and require a choice when the measurements disagree. Batch checks compare fresh withdrawals with available dry material independently of target scaling. The mapping CSV and linked contribution figures retain unresolved warnings. Existing scientific calculations and export fields are unchanged.

## Unreleased · 同批制备来源与跨阶段用电核对

同批同设备列的表号、通道或起止区间变化会提示复核。选用电表核算处理用电时，网站按同表读数核对制备和处理阶段的交集，支持映射制备主表通道。Quick Audit、Guided LCA、目标映射和已关联的贡献图保留警示。旧项目按原摘要恢复。用电不自动扣减，科研公式和导出字段不变。

Quick Audit and Guided LCA flag inconsistent meter sources within a preparation batch and overlapping preparation and treatment readings. Map the preparation meter channel when using independent registers. Target mappings and linked contribution figures retain the warnings. Earlier projects keep their original input hashes. Calculations and export fields are unchanged.

## Unreleased · 同批物料与制备电表跨批核验

Quick Audit 和 Guided LCA 按批号核对干产量、前驱体和洗水，按制备电表及通道查找跨批重复和重叠区间。单选实验时，若已映射制备批号，或两阶段的电表读数可供核对，仍会检查全表。其他情况下只读取所选行的制备用电。关联前景的贡献图及导出保留警示。旧项目按原始文件和任务摘要恢复，重新应用时写入新提示。未改计算公式及科研 JSON、映射 CSV 的字段。

Quick Audit and Guided LCA compare dry yield, precursor and wash water within each batch and flag duplicate or overlapping preparation readings across batches on the same meter and channel. For a single run, preparation checks still cover the full table when a batch ID is mapped or the two stages have meter intervals to compare. Otherwise they read preparation energy for the selected row only. Linked contribution figures and downloads retain the warnings. Previous projects restore using their original file and input digests. Reapplying the mapping adds the new notes. Calculations and JSON and CSV schemas are unchanged.

## Unreleased · 多台制备设备与同批用电核对

旧项目可以恢复含有未映射 `fan_wh`、`fan_kwh` 等列的原表。工作台按保存时的规则重建设备覆盖提示并核对原表与输入摘要。重新应用映射时，仍按新版规则识别不同大小写的 Wh 和 kWh。

Older projects now reopen when the original table has unmapped columns such as `fan_wh` or `fan_kwh`. The workbench reconstructs the saved coverage note and checks both table and input hashes. Reapplying the mapping still recognizes Wh and kWh regardless of case.

在 Quick Audit 和 Guided LCA 中，按批汇总独立计量的制备设备，并列显示目标处理、制备和合计用电。按批号、设备读数列及已映射的表号与通道比对全部实验。同批出现不同用量时，标出实验编号和原始选择，关联前景的贡献图及 PNG、SVG 保留提示。科研 JSON、映射 CSV 和缩放公式保持不变。

Quick Audit and Guided LCA now sum independently metered preparation equipment per batch and show treatment, preparation and combined electricity at the target scale. The workbench checks all runs sharing a batch and device, using the mapped meter and channel when present. Disagreements identify the runs and their selected readings, including on linked contribution charts and exported PNG and SVG files. Scientific JSON and CSV formats and scaling formulas are unchanged.

## Unreleased · 项目导航

移除中英文开发者名录、个人主页和旧入口。项目页继续提供引用信息和贡献入口。

Removed the team directory, individual profiles and legacy links in both languages. The project page retains citation and contribution links.

## Unreleased · 制备电表核验与分阶段计量

恢复仅映射制备净用电且带电表编号或批号的旧项目时，工作台会核对原表和旧输入的 SHA-256，保留原输入与报告的关联。重新应用映射后，新输入仍包含编号。

When restoring an older project with only a net preparation reading and a meter or batch ID, the workbench verifies the original table and input hashes and preserves the report’s link to the saved input. Reapplying the mapping includes the IDs in the new input.

方案对照会提示有效使用次数改变引起的目标制备用电差异。仅使用每批净值时，快审和引导建模均保留已映射的电表编号与批号。

The plan comparison flags changes in target preparation electricity when effective uses change. Both workflows retain mapped meter and batch IDs when only the net batch reading is used.

Quick Audit 和 Guided LCA 分开核对每批制备和每次处理的用电。制备净值与起止差不符时列出相关实验、电表、批次和采用值，拦截累计值误选及制备读数重复追加。支持按所选来源预览目标用量、保存项目和核对方案。计算公式、科研 JSON 字段及目标映射 CSV 列保持原样。

Quick Audit and Guided LCA separate preparation per batch from treatment per run. Compare net use with the preparation register difference, identify affected runs and batches, and preview the selected source at the target scale. The workbench blocks cumulative readings used as consumption and prevents adding preparation readings to treatment. Scientific formulas, JSON fields and mapping CSV columns are unchanged.

## Unreleased · 用电警示和多通道电表核验

Quick Audit、Guided LCA 和背景核验会保留电表净值、起止差值与实际采用值。即使用量与模型一致，关联前景的过程贡献图及其 PNG、SVG 仍提示用电差异。主表和设备可映射通道，在同一表号下区分独立通道。保留原有计算、科研文件格式、旧项目恢复和独立 Excel 绘图。

Quick Audit, Guided LCA and background review retain the net reading, register difference and selected value. Contribution charts linked to the foreground carry electricity warnings into PNG and SVG even when model amounts match. Map channels for main and auxiliary meters to distinguish independent registers on one instrument. Calculations, scientific file formats, legacy project restore and standalone Excel plotting are unchanged.

## Unreleased · 跨设备电表与主表逐次选源

Quick Audit 和 Guided LCA 会按相同表号提醒主表和附加设备间的重复或重叠读数，显示涉及的实验、设备和电量。计算预览可逐行指定主表净用电或起止差值。项目恢复、方案对照及导出沿用所选来源。保留旧项目和科研文件格式。

Quick Audit and Guided LCA now flag repeated or overlapping intervals across device columns sharing a meter ID. Choose net use or the difference between main readings per run. Project restore, plan comparison and exports respect that choice. Existing projects and scientific file formats remain supported.

## Unreleased · 分表连续性与逐实验读数选择

Quick Audit 和 Guided LCA 按设备及电表编号提示跨实验重复、重叠、间断、回退和缺测。每次实验可沿用设备默认来源，也可单独选择净用电或起止差值。研究项目保留单次选择，已有 JSON 和 CSV 字段继续记录实际采用的读数和用量。

Quick Audit and Guided LCA flag repeated, overlapping, interrupted, reversed and incomplete meter intervals by device and meter ID. Each run can inherit the device default or select net use or the difference between readings. Projects retain overrides. Existing JSON and CSV fields identify the reading used and the resulting consumption.

## Unreleased · 分表起止读数与设备覆盖

Quick Audit 和 Guided LCA 可核对附加设备净用电与起止差值，按指定来源计入一次。未映射的设备读数随现有来源字段传递到目标映射表、连接核验和有来源依据的贡献图。连接与用量均为 7/7 时仍单列提示。

Quick Audit and Guided LCA compare auxiliary net consumption with the difference between meter readings and count one selected source. The existing source field carries pending device coverage into target mappings, link review and verified contribution figures, even when both model checks show 7/7.

## Unreleased · 分表查重与逐实验计量范围

Quick Audit 和 Guided LCA 支持映射附加设备表号，提示同一实验中可能重复计入的读数。可按实验确认共享读数、独立通道或总表已含的设备。项目恢复保留逐行设置，原有用电量和来源字段继续用于导出。

Map auxiliary meter IDs and review possible double counting in Quick Audit and Guided LCA. Each run can override the default coverage for shared readings, separate channels or equipment already metered. Project recovery retains these choices. Exports use the existing quantity and source fields.

## Unreleased · 多设备计量与复用依据

Quick Audit 和 Guided LCA 区分独立追加、总表已含及研究边界外的设备用电。预览和导出只计算一次，按原字段记录来源。零回收且复用时可核对依据并比较单次使用的前驱体需求。研究项目保留选择。

Quick Audit and Guided LCA distinguish independent device readings, equipment covered by the main meter and out-of-scope loads. Previews and exports count each selected load once and record its source. For zero recovery with multiple uses, review the reuse basis and compare precursor demand with a single use. Saved projects retain these choices.

## Unreleased · 回收量单位和干基质量守恒

Quick Audit 按回收量列单位导出补录值，保留输入来源。单次无补投实验在提交前检查干基回收超量，按行显示投入、回收和超出量。可在副本中修正超量记录。独立核验要求不变。

Quick Audit converts manual recovery entries to the mapped unit and preserves their source. Before submission, the dry mass check identifies runs where recovery exceeds the dose, shows the excess and allows a correction without editing the original table. Independent review remains required.

## Unreleased · 回收记录与实验信息补录

Quick Audit 接收催化剂干基回收量、去向、实验地点、日期或时段和校准编号。表格准备页提示未使用的列，审查结果可按实验返回原表补录。实测零和缺测分别保留，补录后仍需本地复核。有效使用次数、校准核实与处置映射保持独立。

Quick Audit now maps recovered dry mass, destination, location, study period and calibration ID. Review unused columns and fill gaps by run before repeating the local audit. Observed zeros remain distinct from missing data. Reuse assumptions, calibration verification and disposal mapping remain separate.

## Unreleased · 模型用量诊断和证据分类

Guided LCA 和过程贡献图可追溯用量偏差，绘图页可对照连接报告的完整 SHA-256。Quick Audit 按字段和状态索引缺口，定位实验并单列跨实验事项。保留原计算、核验容差和导出格式。

Guided LCA and contribution plots now trace quantity differences to their source. The plot page shows both connection report digests. Quick Audit groups findings by field and status, with shortcuts to affected runs and separate shared findings. Calculations, matching tolerances and exports are unchanged.

## Unreleased · 模型来源与进出水体积

Quick Audit 可分列记录进出水体积，预检定位体积不同的实验。Guided LCA 仍仅支持等体积。贡献图核对核算结果中的连接报告摘要，旧报告或不匹配的报告在页面、PNG 和 SVG 中保留警示。仍可单独导入 Excel。

Quick Audit can use separate water volumes and identifies affected runs before export. Guided LCA still requires equal volumes. Contribution charts check the calculation against the exact connection report. PNG and SVG retain warnings for missing or conflicting evidence. Standalone Excel plotting remains available.

## Unreleased · openLCA 计算设置核对

Contribution plots and target comparisons now reject a repeated setting label in the same row of Calculation setup, even if the values agree. If an earlier workbook lists Amount twice, check the original export before using its chart.

过程贡献图和目标比较会拒绝 Calculation setup 同一行中重复出现的所需标签，即使两处数值相同。若旧工作簿一行列出两次 Amount，请核对原始导出后再使用图件。

## Unreleased · 计算器草稿与语言切换

Conversion, electricity and removal calculators keep entries made while the page is loading. Switching languages preserves the source, boundary, units and unconfirmed selections. Editing the removal example before startup keeps it as a draft until you calculate.

换算、用电和去除量计算器会保留页面加载时填写的数据。切换语言后，来源、边界、单位和未确认状态保持不变。加载期间修改去除量示例时保留草稿，点击计算后再生成报告。

## Unreleased · openLCA 影响表头核对

Contribution plots and target comparisons reject duplicate result or category columns in Impacts, even when both values agree. Check the original export if a previous chart used duplicate columns.

过程贡献图和目标比较会拒绝 Impacts 表中重复的结果、类别标识、名称或单位列，即使两列数值相同。若旧图使用了重复列，请核对原始导出表后重新绘图。

## Unreleased · 有效使用次数与模型用量核对

Guided LCA reads the selected row’s `effective_uses` assumption and previews precursor demand. Workflow and chart checks flag quantity differences even when every selected provider is connected. Excel-only plotting remains available.

Guided LCA 沿用所选实验的有效使用次数假设，可修改并预览前驱体需求。工作流和绘图分别显示连接与用量的核对结果。单独上传 Excel 仍可绘图。

## Unreleased · 首次导入与绘图来源核对

Workflow input and downloads wait for startup. After a local JSON import, check the filename, record count and IDs. Direct contribution charts can now compare the workbook with foreground, connection and calculation files. PNG and SVG show the check status. Excel alone still works. A category listed only in Impacts now prevents a source match.

工作流初始化完成后才开放文件选择和下载。导入本地任务 JSON 后可核对文件名、记录数和编号。过程贡献图支持核对前景清单、连接报告与核算结果。PNG 和 SVG 均标注核对状态，仍可单独导入 Excel。仅在 Impacts 表中出现的影响类别也会触发来源不匹配。

## Unreleased · 取消 Guided LCA 草稿替换

When a replacement is unconfirmed, an inline message points to the required checkbox. Cancel returns focus to the original Quick Audit run. The verified report, Guided LCA draft and approval setting are preserved.

未确认替换时，页面在必选框旁提示并聚焦该框。取消后焦点回到原实验的交接按钮，保留核验报告、Guided LCA 草稿和审批设置。

## Unreleased · 从 Quick Audit 继续前景建模

Review water and electricity records across selected rows, locate missing observations by run, and prepare Guided LCA from a traceable audit row. Reapplying the same table settings after a language switch keeps the input bytes and verified report. Foreground results identify missing power or duration when the verified inventory documents the cause.

逐行核对水量、浓度与用电，按实验定位跨实验缺测项，从可追溯的审查记录继续 Guided LCA。切换语言后用同表同配置重新应用，保留输入字节和已核验报告。前景清单通过摘要校验后，按原始记录说明功率或时长缺测。

## Unreleased · 跨单位等浓度核对

The table preview and Guided LCA compare concentrations in decimal units before rounding. Equal concentrations at equal water volumes give zero apparent removal. Source values and units stay in the downloaded input.

表格预览和引导建模先按十进制对齐浓度单位。等体积下进出水浓度相等时，表观去除量为零。下载的输入保留原数值和单位。

## Unreleased · 工作流单位核对与逐次实验审查

Check unit conflicts and preview the first selected record before preparing a task. Quick Audit now groups reported apparent removal, evidence gaps and follow-up suggestions by run. Shared findings and the original JSON remain available.

从表格准备任务时可核对来源单位冲突并预览首条选中记录。Quick Audit 按实验列出报告中的表观去除量、证据缺口和补充建议，单列跨实验事项，保留完整 JSON。计算公式与导出格式不变。

## Unreleased · 多过程配色

Within one workbook, bars, rose sectors and radar profiles now use the same colour for each positive process contribution, including SVG and PNG downloads. The first six colours stay unchanged and up to 80 process columns have distinct swatches. Upstream trees use node identity within their own file.

同一工作簿内，柱状图、玫瑰图和雷达图按过程列统一正贡献配色，SVG 与 PNG 下载沿用屏幕颜色。保留原六色，最多 80 个过程列不重复用色。上游树按该文件的节点标识配色。

## Unreleased · 绘图配色

Five charts share a print-oriented palette. Bars and rose sectors retain the same positive process colours within a workbook, even when their display orders differ. Radar profiles retain distinct markers and line styles.

五种图表采用统一的白底配色。柱状图与玫瑰图中的正贡献按工作簿过程列分配颜色，重新排序后仍可对照。雷达图保留不同的标记和线型。

## Unreleased · 计算器与批次示例

Submitting an invalid calculation focuses the field and explains the error beside it. The batch workflow now offers a ZIP containing the manifest and its three example inputs. All four individual downloads remain available.

提交计算时，焦点会移到有误的输入框或选项，旁边显示原因。批次工作流可一次下载含清单和三个案例的 ZIP，也可逐份下载原文件。

### 双语计算器

Switching languages within a calculator keeps its draft, units and result in the current tab. Both homepages open the editable worked example showing how 1 L and a concentration change from 20 to 5 mg/L give 15 mg of apparent removal.

四个计算器在同一标签页切换语言时保留输入、单位和结果。首页“查看计算过程”直接展示表观去除量的代入式。修改参数后，点击“计算”即可得到新的结果与代入式。

## 科研工作台界面

The bilingual overview plots the synthetic influent and effluent on a common concentration scale and links to the matching calculation. Workflow inputs and local commands sit side by side on wider screens. Equations, parameters and numeric results use distinct layouts in both color schemes.

双语首页的合成浓度图与表观去除计算器共用示例输入。首页提供归档版本 DOI。工作流在桌面并排展示输入与本地命令，在手机上依次排列。

## 0.1.0 · 2026-12-06 · local deployment candidate

Bilingual static workbench with Quick Audit, Guided LCA and offline batch handoffs. Four foreground tools handle exact apparent removal, metered energy, linearly scaled preparation and same-dimension conversion. Files can be mapped and exported locally. Resource, learning, citation and validation pages distinguish archived software from the current development version.

首个网站候选覆盖双语工作流、前景清单计算、本机数据整理与证据导航。网站单独版本化，核心软件归档沿用原 DOI。
