# PiezoLCA 科研工作台 / Research workbench

网站是 Piezocatalysis LCA Modeling Skill 仓库内的静态应用，独立版本为 **web 0.1.0**。英文首页与中文 `zh/` 对应同一组页面。网页处理前景清单，专业引擎保持本地运行。当前发布状态见[网站验收记录](../docs/development/WEB_DEVELOPMENT_STATUS.md)。

The site prepares local Skill workflows, calculates foreground inventories, and processes local UTF-8 tables. It needs no server-side application or database. See the [approved execution plan](../docs/development/CODEX_WEBSITE_EXECUTION_PLAN_zh.txt).

## 本地运行与复验 / Build and test

From this directory in a Git checkout, use Node from `.nvmrc`, npm, Python 3.11+ on PATH as `python`, and Git with the referenced historical commits. Use the project checkout so the build can read the allowlisted root metadata and MIT examples.

```sh
npm ci
npm run dev
npm run check
npm run lint
npm test
npm run test:parity
npm run build
npm run check:links
npx playwright install chromium firefox webkit
npm run test:e2e
npm run preview
```

Linux browser hosts may need `npx playwright install --with-deps chromium firefox webkit`. On a shared Playwright installation set `PLAYWRIGHT_SKIP_BROWSER_GC=1` or choose a dedicated `PLAYWRIGHT_BROWSERS_PATH` for this project. On a scientific workstation set `ASTRO_TELEMETRY_DISABLED=1` for the Astro build tools. The compiled site has no telemetry.

The default build mounts at `/piezocatalysis-LCA-modeling-skill/`. To test domain-root hosting, set `SITE_BASE=/` for build, link checks, preview and browser tests. Rebuild with the default base before producing the Pages artifact. The site uses local CSS and JavaScript. Open it through HTTP on loopback or HTTPS for file hashes and clipboard support.

For the bilingual cancellation check, run `npm run test:e2e -- --project=firefox -g T01 --repeat-each=6` after building. Workflow tests retain Playwright traces only on failure. Download the `workflow-traces-<run>-<attempt>` artifact within seven days, extract it and run `npx playwright show-trace path/to/trace.zip` locally. Use synthetic data only. Traces can include the form and uploaded content.

构建后可用上述命令在 Firefox 各复测中英文 6 次。工作流测试仅在失败时保留轨迹。网站 CI 失败后可在 7 天内下载该次运行的轨迹产物，解压后在本地打开对应的 `trace.zip`。轨迹可能包含表单和文件内容，只用合成数据复测。

## 工作流与数据 / Using the workbench

- **Quick Audit** · Load the public campaign or a compatible local campaign JSON, edit the input, download `campaigns.json`, and run the displayed local command. Import `quality-result.json` to see each run’s reported apparent removal and evidence gaps. Review shared findings separately. The full JSON remains available below the summary.
- **Review by issue** · Select a field and status to see the affected runs. Counts include repeated findings, while each run appears once in the list of destinations. Choose a run to open its findings. **Across runs** opens the shared findings without assigning them to individual runs. The original report remains available.
- **按缺口类型核查** · 按字段和状态选择一类缺口，点击实验编号跳到相应记录。同一实验的重复缺口分别计数，定位按钮按实验去重。“跨实验核查”单列共享事项。保留逐次审查和原始 JSON。
- **Check quantity differences** · In Guided LCA or the contribution plot, inspect flagged exchanges against the foreground target. Difference = model − target. The relative difference divides this by a positive target. Missing amounts stay unchecked. On the plot page, compare the selected connection report’s SHA-256 with the digest in the calculation before interpreting quantities.
- **核查用量差异** · 在 Guided LCA 或过程贡献图查看冲突交换的原始用量、折算倍数和来源。差值为模型用量减目标用量，仅在目标为正时按目标计算百分比。缺测不算零。绘图时先核对连接报告与核算记录的摘要，文件不匹配时不展示用量诊断。
- **Continue from a run** · Open a run in the verified Quick Audit summary. If the original table is still in this tab, the run IDs match and the reported removal is positive, use **Continue to Guided LCA**. Check the row, source units, study boundary, target, dry production and catalyst uses before applying. Cancel to keep the current draft. Reapplying the same settings across languages preserves the original source annotations and file hash. Editing the JSON breaks the link to the table.
- **从实验继续建模** · 展开通过输入校验的 Quick Audit 报告。原表仍在当前标签页、编号能逐一对应且报告给出确定的正去除量时，可点“继续 Guided LCA”。应用前核对原行、单位、研究边界、目标量、干产量和催化剂使用次数。取消会保留原草稿。换语言后按原配置重新应用会保留原来源文字和文件摘要。手改 JSON 会解除与原表的关联。
- **Table to workflow** · For Quick Audit and Guided LCA, review the flagged rows before creating the input. Inspecting a flagged row leaves the selection intact. A blank power reading and a recorded zero are distinct. Recognized unit suffixes such as `volume_mL` and `power_kW` are hints. If the source or renamed column conflicts with a selected unit, correct the selection or verify it against the notebook and confirm that field separately. The preview uses equivalent quantities without rewriting the original observations.
- **表格转工作流** · 生成输入前逐项查看待核对记录。预览其中一条不会取消其他已选实验。出水高于进水、去除量为零、功率缺测和功率记录为零分别提示。列名提示不能代替原始记录。原列名或映射列名与所选单位冲突时，修正单位或逐项核实后确认。Quick Audit 导回报告后展开各实验查看证据缺口与补充建议，并单独核查跨实验事项。数值来自报告，仍需科研签审。
- **Guided LCA** · Download `case.json` and `workflow.json` into an empty `study` folder in the Skill copy. The initial read-only plan normally exits 2. Offline resume writes a fresh foreground run. If the optional gate is set, the human reviewer must supply the current approval hash and identity locally. Import `runs/foreground-1/workflow-state.json`. Run local status again before reusing saved outputs.
- **Batch** · Save all four original sample files together. The CLI verifies the manifest digests, refuses a reused output directory, and can verify the saved batch. The verification command takes the output directory as its positional argument. Preserve its terminal report.
- **计算工具** · 同体积且浓度精确时计算表观去除，并可按目标表观去除量缩放运行次数与电耗。电耗工具按实测电输入时段求和；制备工具仅对明确线性、已知数量的投入缩放。换算限同量纲。网页不推断矿化、未知电耗或废物去向。循环、取样稀释、H₂O₂ 及合格净交付水量应使用对应的核心 CLI。
- **数据工作台** · UTF-8 CSV（含 BOM）或下述网站 JSON 上限为 1 MiB、10,000 行、128 列。映射逐列确认，预览每页 20 行，行号从第一条数据起算，可翻至末页核对；确认映射后两种格式均导出全表。同一标签页切换中英文会保留导入的数据、列映射、确认状态及当前页。CSV 单元格保持文本；表格软件导出会给公式型文本加单引号。JSON 支持标量和 null，适合保留类型与原始列名。字段的原始小数精度要求高于二进制浮点或含长标识符时，请用文本单元格。清空或关闭标签页可释放内存中的研究数据。

```json
{"schemaVersion":"piezolca.web-table/1","headers":["amount","unit","qualifier"],"rows":[[null,"mg/L","below_loq"]]}
```

The table and calculation exports have website schemas. Calculator JSON reports include the full build commit in the top-level `build_git_sha` field. Calculator CSV files append the same field to every result row. CLI-compatible files are specifically named in the workflow instructions. Result import compares SHA-256 against the UTF-8 bytes of the exported source input and displays the local file's reported status. The CLI remains the verifier for output hashes and the approval record. A workflow approval does not establish independent scientific review.

### 处理用电与出水限值 / Treatment electricity and effluent limits

在数据工作台导入[合成 AA01—AA05](tests/fixtures/AA.csv)。在 Quick Audit 或 Guided LCA 匹配每次处理的用电量列 `meter_Wh` 或 `meter_kWh`，核对设备、时段和单位，排除制备用电和累计表底数。选中实验统一使用一种来源。有电表列时须明确选择电表或功率法。读数空白保留缺测，零保留为零。铭牌估算仅作情景。不同来源的记录可分开准备。

AA02 目标 96 mg，每次表观去除 24 mg，需运行 4 次。电表读数为 42 Wh/次，目标处理用电 0.168 kWh。若选择平均输入功率 120 W × 30 min，则为 0.240 kWh。两者不相加。制备用电另列。改变来源后请重新生成并核对本地报告。

在表格副本将 AA04 的 `out_mg_L` 从 4 改为 `<0.05`。按检测记录选择低于检出限（LOD）或低于定量限（LOQ），不可仅凭小于号推断。导出的出水浓度使用 `value: null`、对应的 `qualifier`、正数 `limit` 和原单位。1 L、进水 19 mg/L 时，表观去除量区间为 18.95–19 mg。区间不能用于计算唯一的目标运行次数。

Import the [synthetic AA series](tests/fixtures/AA.csv) in the data workbench. Map per-run treatment consumption in Wh or kWh. Check the equipment and time window. Exclude cumulative readings and preparation electricity. Choose one source for the selected runs. Blanks remain missing, zeros remain zero, and nameplate power is a scenario. Prepare runs with different sources separately.

AA02 removes 24 mg per run. For a 96 mg target, four readings of 42 Wh give 0.168 kWh. Average input power of 120 W for 30 minutes per run gives 0.240 kWh instead. Changing the source requires a new local report.

In a copy, change AA04's `out_mg_L` from 4 to `<0.05`. Select below detection limit (LOD) or below quantification limit (LOQ) from the laboratory record. The input keeps a null value, the qualifier, the positive limit and the source unit. With 1 L and 19 mg/L at the inlet, the apparent removal interval is 18.95–19 mg. A single run count cannot be inferred.

### 电表起止差值与实验背景 / Meter differences and experimental context

导入[合成 AC01—AC06](tests/fixtures/AC.csv)，在 Quick Audit 选择“电表 · 起止差值”，将 AC04 标为低于 LOQ，目标填 90 mg。核对起始列 `meter_start_kWh`、结束列 `meter_end_kWh`，两列也可各自使用 `_Wh`。AC02 的 12.542 − 12.500 = 0.042 kWh，每次表观去除 30 mg。导回审查报告并从 AC02 进入 Guided LCA，目标处理用电为 0.126 kWh。功率估算与净用量列不叠加。

只对同一块表的连续处理时段求差。缺测、倒读和同列映射会阻止生成差值，读数相同保留零。逐行核对换表、归零及计量范围。系统按原列名、映射名及已指定的起止列拦截误用，无法单凭数值判定任意列是否为累计读数。

实验背景识别 `pollutant`、`water_matrix`、`process_route`、`pH` 和 `catalyst_name` 及对应中文名。使用其他列名时可先在工作台重命名。背景随既有 `source` 字段进入审查和前景输入。含背景或使用差值时，此字段也会记录导入文件的 SHA-256。下载并单独保存 `experiment-context.json` 可对照同一任务的原始文件摘要、任务输入摘要与选中实验。再次导入映射表 JSON 时摘要对应此次文件。原始字节包括 BOM 和换行，格式变化也可能触发复核。手改任务 JSON 后原表关联解除。比较前独立核验处理服务是否等价，分享前检查来源信息。

Import the [synthetic AC series](tests/fixtures/AC.csv). In Quick Audit select **Meter · final minus initial**, mark AC04 below LOQ and set a 90 mg target. Map `meter_start_kWh` and `meter_end_kWh` or their `_Wh` equivalents independently. AC02 uses 12.542 − 12.500 = 0.042 kWh for 30 mg of apparent removal. Import the audit and open AC02 in Guided LCA. Three runs require 0.126 kWh. Only the chosen source counts.

Check meter continuity and treatment coverage yourself. A reset or meter change can escape detection. Missing, decreasing or duplicate input columns block subtraction. Equal readings yield zero. The guard uses original and mapped headers and assigned endpoint columns. Numbers alone cannot establish whether a reading is cumulative.

Map experimental conditions to the five headers listed above or their Chinese equivalents. Recognized values travel in existing source annotations. For these rows or paired readings, the annotations include the imported file digest. Save **experiment-context.json** to compare the original file SHA-256, task input SHA-256 and selected records for the same task. If you reopen a mapped JSON file, the digest identifies that file. The digest covers all bytes including the BOM and line endings. Editing the task JSON detaches the table. Review provenance before sharing and independently verify treatment service equivalence.

### 方案对照与连续计量 / Comparing plans and meter intervals

用[合成 AE01—AE06](tests/fixtures/AE.csv) 做 Quick Audit，AE04 选 LOQ，目标 160 mg，选择电表起止差值。导回审查报告后从 AE02 继续 Guided LCA。每次表观去除 40 mg，4 次处理用电为 4 × 0.028 = 0.112 kWh。回到 Quick Audit 改用平均功率并应用，预览变为 4 × 0.090 × (20/60) = 0.120 kWh。方案对照只比较同一原表中行号和实验编号都相同的已应用输入。独立 JSON 草稿不参与。导回新报告，点“查看审查记录”定位实验，继续交接并明确确认才替换原方案。也可以保留两份方案。PASS 只对应原来核验的输入。

映射起止读数后，页面按表内顺序提示间断和回退，按读数区间提示重叠或重复。可在工作台将电表编号列命名为 meter_id 或“电表编号”以分表核对。无编号列时假设是同一块表，有编号列但编号为空的行不参与跨行比对。核对前按计量顺序整理记录，换表、复位、实验间用电或不同批次请查原始记录。相接区间和零用量本身不算重复。提示不扣减用量，也不修改导出或代替独立核验。

With the [synthetic AE series](tests/fixtures/AE.csv), select LOQ for AE04, a 160 mg target and final minus initial meter readings. Continue from AE02 in the imported Quick Audit report to Guided LCA. Four runs use 0.112 kWh. Apply average power in Quick Audit to see 0.120 kWh beside the guided plan. The comparison requires the same source table, row and run ID. Standalone JSON drafts are excluded. Keep the two scenarios or rerun the audit, import its report and choose **Review audit run**. Confirm replacement to update Guided LCA. A PASS applies only to its own input.

Order rows by measurement sequence. With both readings mapped, the page checks for gaps and rollbacks in table order and compares positive intervals for overlap or repetition. Use a meter_id column to group meters. Without this column all rows are treated as one meter. Blank IDs in an existing ID column are skipped. Check resets, meter changes and use between runs against the original records. Touching intervals and zero consumption alone do not count as duplication. These checks leave quantities and exports unchanged and still require independent review.

### 多电表与催化剂去向 / Multiple meters and catalyst destinations

导入[合成 AF01—AF06](tests/fixtures/AF.csv)，映射起止读数。系统自动识别唯一的电表编号列，如 `meter_id`、`meter_serial` 或“电表编号”。自定义列名可手动指定。若有多个候选列，先选定一列再比较。两块表交替记录时应显示已核查 6/6。清空 AF02 的表号后显示 5/6，点“查看”定位第 2 行。未核查行不按零值处理。没有映射表号时，请确认单表假设适用。

以 135 mg 表观去除量为目标，AF04 选 LOQ，导回 Quick Audit 报告，从 AF02 继续 Guided LCA。AF02 每次表观去除 45 mg，目标对应三次。催化剂卡片按**单次干基**显示投入 300 mg、回收 180 mg、回收率 60% 和未核清 120 mg。差量不能推定为排放。回收物标记为已处置，仍需独立核实处置过程。背景连接 7/7 只覆盖映射表中的七项交换。

如需在贡献图中保留提示，先保存含两份核验报告的研究项目。导入 Excel、前景清单、连接与核算报告后，展开“在图中附上催化剂核查提示”，选项目和原表。核对通过后 PNG 和 SVG 均带提示。独立绘图不要求提供项目。

Import the [synthetic AF table](tests/fixtures/AF.csv) and map both meter readings. The workflow detects a single ID column such as `meter_id` or `meter_serial`. Select a custom column manually or choose between multiple candidates. The two alternating meters cover 6/6 rows. Remove the ID for AF02 to see 5/6 and select **Inspect** for row 2. Check the single-meter assumption if no ID column is mapped.

Choose LOQ for AF04 and a target of 135 mg apparent removal. Import the Quick Audit report and continue from AF02 to Guided LCA. At 45 mg per run this target requires three runs. The **single-run dry balance** shows 300 mg dosed, 180 mg recovered (60%) and 120 mg unaccounted for. Do not infer emissions from the difference. Confirm the treatment process for recovered material separately even when all seven listed exchanges are linked.

To annotate a contribution figure, save the project with both verified reports. After loading the workbook, foreground, connection and calculation evidence, select **Add catalyst review to the figure** and supply the project and original table. A matching review appears on PNG and SVG exports. Standalone plots still work without a project.

### 独立设备与复用依据 / Device coverage and reuse evidence

导入[合成 AG01—AG06](tests/fixtures/AG.csv)。Quick Audit 选电表起止差值，AG04 选 LOQ，目标 160 mg。添加每次处理的 `stirrer_Wh`，选择“独立计量”。AG02 反应器 32 Wh 加搅拌 8 Wh，四次共 0.160 kWh。若改用已含搅拌的 40 Wh 净用电总表，选择“总表已含”，结果仍是 0.160 kWh。研究边界外用电不计入。默认设置适用于所有选中行，单次实验的例外可在计算预览中指定。每次追加的是独立净读数，不能使用累计值、制备用电或已计入的读数。缺少任一独立用量时合计缺测。切换主表后需重新确认范围。

导回审查报告后，从 AG03 进入 Guided LCA。回收为零但有效使用 4 次时，请根据实验记录选择末次循环、历史复用记录或仅作情景假设。在相同目标下，4 次与 1 次的前驱体分别约为 0.762 g 和 3.048 g。次数由用户确认，缺测不按零回收处理。来源记录供独立审查，未核清的质量不能推断为排放。

Import the [synthetic AG series](tests/fixtures/AG.csv) in Quick Audit. Choose final minus initial, mark AG04 below LOQ and target 160 mg apparent removal. Add `stirrer_Wh` as independent. AG02 needs four runs of 32 Wh plus 8 Wh each, or 0.160 kWh. For a 40 Wh net meter covering both devices, choose **Already in main meter** to keep the same total. Exclude equipment outside the boundary. Use the run preview to override the default for individual runs. Use independent net readings in Wh or kWh, excluding cumulative readings and preparation. A missing independent reading leaves the total unknown. Confirm coverage again after changing the main source.

Open AG03 in Guided LCA from the imported audit report. For zero recovery and four effective uses, check whether this is a documented last cycle, a historical reuse estimate or an unverified scenario. At the same target, four uses require about 0.762 g of precursor and one use requires 3.048 g. Missing recovery stays unknown. Review the evidence independently and do not assign unaccounted mass to emissions.

### 每批制备与每次处理 / Batch preparation and treatment per run

将[合成 AM01—AM06](tests/fixtures/AM.csv) 导入 Quick Audit。处理主表选净值，AM05 单独选起止差，搅拌和水泵按独立通道追加。AM04 选低于 LOQ，目标填水相表观去除 160 mg。制备电表 OVEN-12 只按批计量。任意设备名不能证明所属阶段，非标准列名请手动映射。若设备跨阶段使用，请先按原始记录划分计量时段和用量。

1. AM02 每次表观去除 2 × (28 − 8) = 40 mg。四次处理共 (46 + 7 + 6) × 4 = 236 Wh。烘箱从 3.000 增至 3.500 kWh，与每批净值 500 Wh 一致。有效使用 2 次，每批干产量 10 g，每次投加 0.4 g，目标需 4 × 0.4 ÷ 2 ÷ 10 = 0.08 批。制备另计 0.040 kWh。
2. 在表格副本中只把 AM02 的 `prep_end_kWh` 改为 3.050。应提示 500 Wh 与 50 Wh 不一致。查明原因后，可将选中实验的制备来源改为起止差，或在原始记录确证后用净值 50 Wh 的副本重新核验。两条路径的目标制备用电均为 0.004 kWh。只有终值无法推算用量。起止列支持 Wh 和 kWh，保留原有净值列的 MJ 输入，缺测不填零。
3. 导回审查报告，选 AM02 进入 Guided LCA，核实复用假设后重新运行本地命令。映射表中 `activity:prep-energy` 按批折算，`activity:treatment-energy` 按次折算。仅改用起止差会保留原始差异和采用值。若旧项目曾把制备读数追加到处理或把累计值当净值，请保留原件，从原表重新映射并复验。自动核查不能发现所有不同列名下的重复抄录。

Load the [synthetic AM series](tests/fixtures/AM.csv) into Quick Audit. Use main net readings except for AM05 (final minus initial). Add the stirrer and pump as independent channels. Mark AM04 below LOQ. Set the target to 160 mg of apparent aqueous removal. Map custom preparation columns explicitly. For equipment shared between stages, first allocate the readings by recorded interval and stage.

1. AM02 removes 40 mg per run. Four runs use (46 + 7 + 6) × 4 = 236 Wh for treatment. The OVEN-12 register difference of 3.500 − 3.000 kWh agrees with the recorded 500 Wh per batch. Assuming two effective uses, 4 × 0.4 g ÷ 2 ÷ 10 g requires 0.08 batches, or 0.040 kWh for preparation.
2. In a copy, change only AM02's `prep_end_kWh` to 3.050. Check the 500 Wh versus 50 Wh warning. After checking the meter, use the register difference for the selected runs or reverify a corrected 50 Wh net record. Both give 0.004 kWh for preparation. A final reading alone cannot establish consumption. Endpoints accept Wh and kWh. Net values also accept MJ. Keep missing readings blank and measured zeros as zero.
3. Import the audit, open AM02 in Guided LCA, confirm reuse and rerun the local workflow. Check the per-batch and per-run rows in the mapping CSV. Choosing the difference retains the discrepancy and the selected amount. For older projects that reused preparation readings in treatment or used a cumulative reading as consumption, preserve the original and remap from the source table. Duplicate entries under unrelated names still need independent review.

### 混合时长记录 / Mixed duration records

[BA01–BA06 合成表](tests/fixtures/BA.csv)中，`time_min` 是仪器记录，`pause_min` 是暂停时长。导入时，唯一的 `time_basis`、`duration_basis`、“时长口径”或“时间口径”列可逐行标明 `net`（净运行时长）或 `elapsed`（总时长）。没有明确口径时默认总时长，须按原始记录核对。可用 `elapsed_min` 或“总时长_min”提供独立的分钟数。预检比较总时长与净运行加暂停，既不猜测缺失的暂停值，也不根据差异改写原始用电。手动选择优先，切换单位后仍保留。恢复历史项目时沿用已保存的口径，请核对旧选择。

1. 确认映射并进入 Quick Audit。选择待核记录 BA03，暂停 40 分钟超过总时长 32 分钟，不能将该记录用于任务输入。核查实验日志后，在本合成表副本中把 BA03 的暂停改为 8 分钟并重新导入。
2. 目标表观去除 96 mg，选择功率法和情景证据，水泵、搅拌器均独立计量。BA02 运行 30 分钟，暂停 10 分钟，单次用电为 48 × 30/60 + 6 × 10/60 + 2 + 3 = 30 Wh。待机单位从 W 改至 kW 再返回 W，目标用电仍为 0.120 + 0.096 = 0.216 kWh。
3. BA05 的 36 W 为全程平均功率。净运行 25 分钟加暂停 5 分钟得到总时长 30 分钟，待机无需另加。每次 23 Wh，目标处理和制备合计 0.1458 kWh。

Import the [synthetic BA table](tests/fixtures/BA.csv). A unique `time_basis` or `duration_basis` column can identify net and elapsed durations per run. Check the elapsed default for unspecified rows. The optional `elapsed_min` column provides a separate check in minutes. Manual selections survive unit changes. Restored projects keep their saved choices.

In Quick Audit, locate BA03. Its 40-minute pause exceeds the 32-minute run, blocking handoff. For this synthetic exercise, correct the pause to 8 minutes in a copy and import it again. Use a 96 mg apparent removal target, scenario evidence, power estimates and two independent meters for stirring and pumping. Switch standby power from W to kW and back. BA02 stays at 0.216 kWh. BA05 uses the full 30 minutes with its full-period average, giving 0.1458 kWh including preparation. Standby is already included.

### 逐实验功率与净运行时长 / Power and net running time by run

1. 导入[合成表 AZ01–AZ06](tests/fixtures/AZ.csv)，在 Quick Audit 选择逐实验功率与时长、情景证据和 96 mg 表观去除目标。搅拌与水泵各按独立分表追加一次。映射功率和暂停列后，唯一的 `power_basis` 或“功率口径”列可为每行指定全程平均功率或开机功率。后者有待机功率列时分段计算。逐行选择优先于识别结果，未识别时使用默认值并提示核对。断电须确认，不能覆盖非零待机功率。
2. 在预览中切换实验。AZ02 的开机功率为 60 W，42 分钟中有 10 分钟以 6 W 待机。单次用电为 (60 × 32 + 6 × 10) ÷ 60 + 4 + 3 = 40 Wh。AZ03 的 45 W 为全程平均功率，单次为 45 × 40 ÷ 60 + 3 + 2 = 35 Wh。混合记录中，AZ03 额外计入的待机用电为 0，实际待机已含在平均值内。分别进入 Guided LCA，均需三次，含制备后合计 0.216 和 0.205 kWh。
3. 在副本中仅把 AZ02 的 `time_min` 改成 32。实际启停相隔 42 分钟，差值等于暂停时间。从提醒定位 AZ02，确认记录已扣暂停后选“净运行时长”。合计应从未确认的 0.186 恢复至 0.216 kWh。原表不变，其他行仍按各自设置。导出映射 CSV，未解决的本次时段差异应标在处理用电行。实测电表读数不扣暂停。

Import [AZ01–AZ06](tests/fixtures/AZ.csv) into Quick Audit. Select power by run, scenario evidence and a 96 mg apparent removal target. Add the independent pump and stirrer once each. With power and pauses mapped, a unique `power_basis` or `功率口径` column can identify full-period averages and operating power with a standby column. A run-specific choice takes precedence. Check unknown labels against the default and confirm shutdown only when supported by the record.

AZ02 uses 60 W for 32 minutes and 6 W for 10 minutes, plus 4 and 3 Wh, giving 40 Wh per run. AZ03 uses a full-period average of 45 W for 40 minutes plus 3 and 2 Wh, giving 35 Wh. Its standby load is already included. Guided LCA scales each to three runs. Including preparation, the respective totals are 0.216 and 0.205 kWh.

In a copy, change only AZ02’s `time_min` to 32. Follow the warning to the preview. Confirm net running time only if the log excludes the 10-minute pause. The 42-minute window then agrees and the total changes from 0.186 to 0.216 kWh. Check unresolved timing warnings on the treatment electricity row of the mapping CSV. Meter readings retain their original values.

### 实际处理时段与间歇用电 / Treatment times and intermittent power

1. 导入[合成表 AY01–AY06](tests/fixtures/AY.csv)，从 Quick Audit 核对 `treatment_start_at` 和 `treatment_end_at`。按本案例的工艺，催化剂须全程在场。AY02 在 08:35 开始，09:20 结束，却在 09:10 回收。点提醒查看提前 10 分钟的 AY02 和下游 AY04。副本中仅改回收为 09:20，AY04 在 09:15 复用，提前 5 分钟。再把 AY04 投加改为 09:23，保留日期和偏移，重跑后两项提醒均应消失。启停时刻须有时区，核验不会回写原表。
2. 选择功率法，目标为表观去除 96 mg，证据为情景。搅拌和水泵分别按独立分表追加。AY04 的 `time_min` 为含暂停的 48 分钟，`pause_min` 是其中暂停的总分钟数，`power_W` 是开机功率。全程平均口径下的 32 Wh 比主表多 8 Wh。按本例选“开机功率 · 确认暂停时断电（0 W）”，主设备用电为 40 W × (48 − 12) min ÷ 60 = 24 Wh。加 4 Wh 和 2 Wh，每次 30 Wh。若填写的是实际全程平均功率 30 W，应保留全程平均口径，避免再扣暂停。
3. 若暂停时有耗电，映射 `standby_W` 并选择待机功率口径。5 W × 12 min ÷ 60 = 1 Wh，单次合计 31 Wh。暂停时间可选 min 或 h，待机功率可选 W 或 kW。分段模式无暂停填 0，缺测留空并补齐后再提交。主表及分表读数不再扣减。不同设备各自的间歇模式需独立核对。
4. 导回质量报告，从 AY04 进入 Guided LCA。1.5 L × (21 − 5) mg/L = 24 mg，目标折算四次。有效使用四次，按制备线性缩放，1.6 kWh × (0.24 g × 4 ÷ 4) ÷ 4 g = 0.096 kWh。断电场景合计 0.120 + 0.096 = 0.216 kWh，5 W 待机场景为 0.220 kWh。核对映射 CSV 和关联贡献图的 PNG、SVG。独立 Excel 不带项目警示。

Import [AY01–AY06](tests/fixtures/AY.csv) into Quick Audit. This synthetic protocol requires catalyst throughout treatment. Use timestamps with explicit offsets. AY02 recovery at 09:10 precedes the actual end at 09:20 by 10 minutes. In a copy, correct recovery to 09:20 to reveal AY04 reuse at 09:15, five minutes early. Correct AY04 dosing to 09:23 and repeat the review.

For AY04 select power, scenario evidence and a 96 mg apparent removal target. Add the independent stirrer and pump once each. The 48 minutes include 12 minutes off. Select operating power with confirmed shutdown. The main load uses 40 W × 36/60 h = 24 Wh. The same value follows from a true full-period average of 30 W over 48 minutes. Never reduce meter readings or a full-period average for pauses. For standby consumption, map standby power and select that basis. Use explicit zeros for uninterrupted runs. Unknown values require review.

Quick Audit pairs operating power with active duration and records standby energy separately when mapped, including zero for uninterrupted runs. Guided LCA uses one treatment exchange. Four runs at 30 Wh plus 0.096 kWh for preparation give 0.216 kWh. A 5 W standby load adds 1 Wh per run. Verify the mapping CSV and linked PNG and SVG captions. Independent Excel plots do not inherit warnings.

### 平均功率、分表与处理时长 / Average power, separate meters and treatment duration

1. 将[合成表 AX01–AX06](tests/fixtures/AX.csv)导入 Quick Audit。选择平均输入功率乘时长，证据选情景，目标为水相表观去除 96 mg。主设备不含搅拌和水泵，分别将 `stirrer_Wh` 和 `pump_Wh` 设为独立追加。若功率已经覆盖某设备，选择“平均功率已含”。铭牌情景不能替代平均输入功率。独立用电缺测会使总量缺测，实测 0 保留。
2. AX02 于 09:00 投加、09:25 回收完成，窗口为 25 分钟，记录处理 60 分钟。点全表提醒查看 AX02 的 35 分钟缺口及下游 AX04。仅当处理全程应位于两个事件之间时，这一差异才说明记录有矛盾。不同工艺请核实边界。时刻须带偏移，允许跨日，日期或时区不足时不推算缺口。工作流不会缩短原始时长。
3. 导入本地质量报告，从 AX04 继续 Guided LCA。2 L × (23 − 7) mg/L = 32 mg，每次用电 32 W × 1 h + 4 Wh + 4 Wh = 40 Wh。目标折算 3 次。按 5 次有效使用、制备线性缩放，制备用电为 1.2 kWh × (0.4 g × 3 ÷ 5) ÷ 3 g = 0.096 kWh，合计 0.216 kWh。Quick Audit 保留配对功率和时长，每个独立分表单列活动。Guided LCA 合计为一条处理用电交换，来源保留各项依据。
4. 在原表副本中只改 AX02 回收为 10:10，保留日期和偏移。AX04 在 09:40 复用，提前 30 分钟。再将 AX04 投加和回收改为 10:20 和 11:35，时间提醒消失。每轮按新表重跑，核对映射表及关联贡献图的 PNG 和 SVG。独立 Excel 不继承项目警示。AX05 的实验日期与事件日期刻意不同，实验日期仍需独立核对。

Use [AX01–AX06](tests/fixtures/AX.csv) with average electrical input and a 96 mg apparent removal target. Add the stirrer and pump only when independently metered outside the measured power. Quick Audit retains paired power and duration plus separate device activities. Guided LCA records one treatment electricity exchange with its sources. AX04 requires three runs at 40 Wh each. With five effective uses and linear preparation scaling, 0.120 kWh for treatment plus 0.096 kWh for preparation gives 0.216 kWh.

Check whether treatment should fit between dosing and recovery. AX02 reports 60 minutes in a 25-minute window. The 35-minute shortfall follows AX04 without changing the duration. Change only AX02 recovery to 10:10 with the same offset. AX04 now reuses the catalyst 30 minutes early. Move AX04 dosing and recovery to 10:20 and 11:35 and recheck the linked figures. Check the separate experiment date in AX05 manually.

### 投加与回收时间核验 / Dosing and recovery order

1. 将[合成表 AW01–AW06](tests/fixtures/AW.csv) 导入 Quick Audit，确认映射 `dosed_at` 和 `recovery_completed_at`。在全表提醒中选 AW02。投加 10:20、回收完成 09:40（均为 UTC+8），回收提前 40 分钟。AW04 复用了这批材料，也显示上游问题。即使没有复用列，同时映射两个事件也能核对同一行。
2. AW06 的投加时刻 08:40 缺时区，先列为时间待核。仅在原始记录支持时补充偏移。测试副本中填 `2026-12-23T08:40+08:00`，比 AW05 回收完成早 30 分钟。改为 `2026-12-23T01:40Z` 时实际晚 30 分钟。缺测、无效时间、同一时刻或精度不可比只提示核验。系统不推断本机时区，不用实验日期覆盖空事件。
3. 在副本中将 AW02 回收改为 `2026-12-22T10:55+08:00`，此时 AW04 投加比来源回收早 50 分钟。将 AW04 投加改为 `2026-12-22T11:05+08:00` 再核对。采用净电量、独立追加搅拌和泵，目标 96 mg。导回报告，从 AW04 进入 Guided LCA。核对映射 CSV 和关联贡献图 PNG、SVG 中本实验及上游的警示。原始 Excel 单独绘图不带实验结论。旧项目保留原始输入和报告，更新导出前请重建前景并核验。

Import [AW01–AW06](tests/fixtures/AW.csv) into Quick Audit and map both event columns. Select AW02 in the table review. Recovery completed 40 minutes before dosing. AW04 inherits the warning. The two events can also be checked without a transfer. Missing, invalid, equal or incomparable times require review. No local time zone is assumed.

AW06 lacks an offset. In a test copy, try `2026-12-23T08:40+08:00` (30 minutes early relative to AW05), then `2026-12-23T01:40Z` (30 minutes later). Changing AW02 recovery to `2026-12-22T10:55+08:00` reveals a 50-minute conflict at AW04. Try dosing AW04 at `2026-12-22T11:05+08:00`. Confirm actual times from source records.

Select net electricity, add the separately metered stirrer and pump, and target 96 mg. Continue from AW04 into Guided LCA after importing the report. Check the mapping CSV and linked PNG and SVG figures for relevant local and upstream warnings. Standalone Excel plots remain independent. Older projects retain their original inputs and reports. Rebuild and verify the foreground for updated exports.

### 回收剩余量与复用时刻 / Unallocated recovery and reuse times

1. 从数据工作台打开[合成实验 AV01–AV06](tests/fixtures/AV.csv)，进入 Quick Audit。AV04 投加 420 mg，回收 335 mg，未回收 85 mg。回收后标为已处置，映射去向合计仅 255 mg，另有 80 mg 待核对。两者不得推定为排放。确认留存可选 `retained`，留样填 `reserved_from_recovery_mg`。只有明确标记 `disposed`、映射处置量且各已映射用量已知时才检查处置后的正余额。实测零填 0，空白保留未知。
2. 从 AV02 查看 AV01 的来源时间。实验记录 14:35 和 14:00 同为 UTC+8，后者提前 35 分钟。AV05 的 12:00 UTC+8 到 AV06 的 06:30 UTC 实际晚 150 分钟。优先映射来源行的 `recovery_completed_at` 与使用行的 `dosed_at`。未映射某一事件列时，该端采用 `experiment_date` 实验记录，仅供顺序筛查。映射后缺值不回填。请核实实际回收和投加时间。
3. 时间戳填写完整日期、时分和明确偏移，例如 `2026-12-18T14:35+08:00` 或 `2026-12-18T06:35:00Z`。纯日期只与纯日期比较。精度类型混合、同一时刻、无时区或缺测时核实先后，不猜测本机时区。跨级核验只沿同批且明确的正复用量追踪。
4. 选电表净值，独立追加搅拌和泵，目标 96 mg。导回报告，从 AV04 继续 Guided LCA，核对映射 CSV 与关联贡献图中的两项提示。在副本中将 AV02 改为 `2026-12-18T16:00+08:00`、AV04 处置量改为 335 mg，两项提示解除，未回收 85 mg 仍独立显示。恢复旧项目保留原输入及报告，重新生成前景并复核后再导出更新的映射及图表。

Open the [AV sample](tests/fixtures/AV.csv) in Quick Audit. AV04 has 85 mg unrecovered and another 80 mg left after recorded disposal. Check the latter only for a recovery marked `disposed` with a mapped disposal quantity and complete mapped draws. Keep legitimate stock as `retained`, leave unknown readings blank and record measured zeros explicitly. Neither difference establishes emissions.

Map the source row’s `recovery_completed_at` and the recipient’s `dosed_at` when available. An unmapped endpoint uses the experiment record for screening only. Check actual events independently. Use timestamps with Z or a UTC offset. AV02 is 35 minutes early, while AV06 is 150 minutes later than AV05. Compare calendar dates separately. Resolve missing, equal or incomparable times manually.

Use net electricity and add the separately metered stirrer and pump. Target 96 mg and continue from AV04 into Guided LCA. Check both warnings in the mapping and linked contribution figures. Change AV02 to `2026-12-18T16:00+08:00` and AV04 disposal to 335 mg in a copy. Only the separate 85 mg loss should remain among these three findings. Rebuild and verify the foreground before exporting updated results from an older project.

### 跨级日期与回收去向 / Dates and recovery allocations

1. 将[合成表 AU01–AU06](tests/fixtures/AU.csv) 导入 Quick Audit。沿明确且有正复用量的同批来源核对完整日期。AU02 日期缺失，AU04 仍比上游 AU01 早 1 天。核对每一步的实际回收与使用时间，不能据此反推 AU02 日期。
2. 分别映射回收后处置量 `disposed_from_recovery_mg` 和可选留样量 `reserved_from_recovery_mg`，支持 mg、g、kg。按来源实验填写独立且互斥的干质量。留样指不再供本次复用分配的部分。实测零填 0，缺测留空。未映射的去向不参加计算。AU01 留存的 300 mg 中，AU02 和 AU03 分走 150 和 100 mg，另处置 100 mg，超出 50 mg。这里的差额与未回收部分分开，不能用于推断排放或直接修改清单。
3. 选择净电量并独立追加搅拌和泵，以 96 mg 表观去除为目标。导回报告，选 AU04 进入 Guided LCA。核对映射表的制备用电来源和关联贡献图。将副本中的 AU01 处置量改为 50 mg、AU04 日期改为 2026-12-12，这两项异常应解除，AU02 仍待补日期。另将 AU06 的时刻从 09:00 改为 15:00（UTC+8），解除独立的提前 300 分钟提示。旧项目保留原映射，需从原表重新映射新增去向。

Load the [AU fixture](tests/fixtures/AU.csv) in Quick Audit. AU04 predates AU01 by one day even though the intermediate run AU02 has no date. Verify each transfer separately. Map mutually exclusive dry amounts disposed or reserved from recovery in mg, g or kg. Use zero for measured zero and blanks for missing readings. Unmapped routes are excluded. AU01 allocates 250 mg to reuse and 100 mg to disposal from a 300 mg recovery. The 50 mg excess is independent of unrecovered mass.

Use net electricity with independently metered stirring and pumping. Target 96 mg apparent removal and follow AU04 into Guided LCA. Inspect the preparation electricity source and linked contribution charts. In a copy, set AU01 disposal to 50 mg and AU04 to 2026-12-12. Both findings clear while AU02 still needs a date. Change AU06 from 09:00 to 15:00 at UTC+8 to resolve its separate 300-minute timing conflict. Older projects keep their original mappings. Remap the original table to include new destinations.

### 多级复用与日期核对 / Reuse history and dates

1. 导入[合成表 AT01–AT06](tests/fixtures/AT.csv)，确认映射并在 Quick Audit 查看复用提示。AT01 回收 300 mg，AT02、AT03 分别用了 220、150 mg。点“下游 · 查看 AT04”可见 AT02 的来源有 70 mg 超额。AT04 仍是新领 60 mg、复用 180 mg、投加 240 mg。上游差额只提示，不扣库存或改变分摊。
2. 选择电表净值，独立追加搅拌和泵，目标 96 mg。导回逐次审查报告，从 AT04 进入 Guided LCA，核对前景映射 CSV 的制备用电来源。即使背景连接和用量均一致，关联此前景的贡献图 PNG、SVG 仍应保留 70 mg 警示。单独上传工作簿不推断复用关系。
3. AT06 在 2026-12-12 使用了 AT05 于 2026-12-13 回收的 200 mg。此例比较有效的 YYYY-MM-DD 日期，原值缺失时可用补录。日期不清或同日需查原始记录，不按行序判断。在副本中将 AT06 改为 2026-12-14，将 AT03 新领与复用改为 140 和 80 mg。两项警示应消失，倒序导入结果相同。

Import the [synthetic AT table](tests/fixtures/AT.csv) and open Quick Audit. AT02 and AT03 draw 370 mg from AT01’s 300 mg recovery. Select AT04 via the downstream link. The 70 mg overrun concerns its source AT02. AT04 still uses 60 mg fresh and 180 mg reused. With metered energy, separate stirrer and pump readings and a 96 mg target, follow AT04 into Guided LCA. Inspect the preparation energy source in the mapping CSV and the warning on contribution figures linked to this foreground.

AT06 predates AT05 by one day. Compare complete YYYY-MM-DD dates, including supplements for missing dates. Check the records for same-day or uncertain timing. Row order gives no evidence of timing. Change AT06 to 2026-12-14 and AT03 to 140 mg fresh and 80 mg reused. Both warnings should clear, even with rows reversed. The preview details up to three upstream findings per run and signals any overflow. Review all original findings in the full table.

### 催化剂跨实验复用 / Catalyst reuse across runs

1. 从[合成表 AS01–AS06](tests/fixtures/AS.csv)进入工作台，确认映射并打开 Quick Audit。`fresh_catalyst_mg` 记录本次实际新领，`reused_from_run` 指向一个唯一来源实验，`reused_dry_mg` 是从该来源实际投入的干质量。可用 mg、g 或 kg。实测为零填 `0`，缺测留空。AS06 新领 0 mg，复用 200 mg。支持一个来源拆给多个实验。混合多个来源时请逐笔另记并人工核对。
2. 按实验编号关联原表，行顺序不限。已映射批号时来源和去向须同批。核对来源回收量与去向，已处置、缺测、重复编号或循环引用均需复核。假设本次新领全部投用且无其他投入，比较新领量加复用量与投加量。按回收来源合计实际分配，库存只扣实际新领，情景和目标量均不参与扣减。
3. AS02 的 40 mg 新领与来自 AS01 的 280 mg 复用合计 320 mg，与 200 mg/L × 1.6 L 一致。有效使用 4 次，每次情景分摊 80 mg。单次回收 240 mg，另有 80 mg 未核清，两项数值相同但含义不同。请勿把单次审查报告的 `fresh_catalyst_g` 汇总为实际新领量。回收去向、复用和分摊依据仍需独立核验。
4. 选择情景，填写来源和制备、处理边界。用主表和制备表净值，独立追加搅拌、水泵和每批煅烧炉。目标 96 mg 表观去除量。导回本地质量报告，从 AS02 继续 Guided LCA。处理 3 次，按线性缩放分摊干催化剂 0.24 g，制备用电 0.096 kWh，处理用电 0.120 kWh。核对前景与目标映射表。提示写入已有来源文本，科学数据字段保持兼容。
5. 在副本中把 AS03 来源改为 AS01，再把 AS04 复用量改成 140 mg。点击提示定位 AS01、AS02、AS03 共用回收量超出 220 mg，以及 AS04 少记的 40 mg。另取原表，将 AS02、AS03 都指向 AS01，分别填新领与复用 180 + 140、140 + 160 mg，合计复用 300 mg，应无超量或投入差额。旧项目按保存时的映射和摘要恢复。要启用新增核对，请重新确认来源与质量列并重新生成报告。

Import the [synthetic AS table](tests/fixtures/AS.csv), confirm the mapping and open Quick Audit. Record actual fresh withdrawals in `fresh_catalyst_mg`, a single source experiment ID in `reused_from_run` and the dry mass transferred in `reused_dry_mg`. Use mg, g or kg. AS06 withdraws 0 mg and reuses 200 mg. Leave unmeasured masses blank. A single source may supply several runs. Check mixtures of multiple sources separately. Match unique IDs regardless of row order and check the batch if mapped. Review missing, disposed or circular sources. Compare fresh plus reused mass with the dose when all withdrawals are charged and there are no other inputs.

AS02 uses 40 mg fresh and 280 mg from AS01. The 320 mg dose at four effective uses allocates 80 mg per run. The 240 mg recovered leaves 80 mg unaccounted, a separate observation. Only actual withdrawals reduce stock. Quick Audit treats each campaign independently. Do not sum its `fresh_catalyst_g` as withdrawals. Independently verify recovery, reuse and allocation assumptions.

Select Scenario, describe the source and boundary, use both net meters and add independent stirring, pumping and the batch calciner. Set 96 mg apparent removal. Return the local audit report and take AS02 to Guided LCA. With linear scaling, three treatments allocate 0.24 g dry catalyst, 0.096 kWh preparation and 0.120 kWh treatment. Check the foreground and mapping CSV. Advisories use existing source text. Earlier projects reproduce their saved mappings. Remap the new fields and regenerate reports to enable the new checks.

In a copy, point AS03 to AS01 and change AS04 reuse to 140 mg. Follow the notices to the 220 mg overrun and the 40 mg shortfall. In another copy give AS02 and AS03 the same source AS01 with fresh and reused amounts of 180 + 140 and 140 + 160 mg. The split uses all 300 mg recovered without triggering either warning.

### 配液体积与逐次投加量 / Dosing volume and dry mass by run

1. 把[合成 AR01–AR06](tests/fixtures/AR.csv)导入数据工作台，确认列映射后进入 Quick Audit。奇数行记录称量，偶数行记录浓度。逐行匹配应得到 **400、360、420、300、300、270 mg**。两项都缺测时保留空值。两项都有且不一致时，在计算预览选择“本次投加量来源”，或给双来源记录指定默认值。单次选择优先。更换相关列或单位后需重新确认。
2. 在副本中把 `dose_volume_mL` 改为 `Dosing volume (mL)` 或 `V_dose_mL`。有多个候选列或列名未标明单位时，请明确选择并核对原单位。点击提示定位 AR02。先用 1.8 L 分散催化剂，按此体积定义的 200 mg/L 对应干质量 360 mg。另加 0.2 L 后处理 2 L 水。若浓度按进水体积定义才使用 400 mg。水相表观去除量仍为 2 L × (25 − 10) mg/L = 30 mg。
3. 来源填写合成实验，证据选情景，目标表观去除 90 mg。主表和制备表选净值，独立追加搅拌、水泵及每批煅烧炉。导回质量报告，从 AR02 进入 Guided LCA。3 次处理用电 0.120 kWh。有效使用 1 次并假定线性缩放时，制备需 3 × 0.360 g ÷ 1.2 g/批 × 0.600 kWh/批 = **0.540 kWh**。核对前景和目标映射表。AR04–AR06 的复用记录需单独核查。

Import the [synthetic AR table](tests/fixtures/AR.csv) and confirm the column mapping. Odd rows have a weighed dry mass and even rows have a loading. Quick Audit should export **400, 360, 420, 300, 300 and 270 mg**. A single available reading is used directly. If both are missing, the dose stays blank. If the readings disagree, choose a source in the run preview or set a preference for rows with both readings. Run selections take precedence. Recheck after remapping columns or units.

In a copy, rename `dose_volume_mL` to `Dosing volume (mL)` or `V_dose_mL`. Resolve ambiguous columns and check the units. Follow the volume notice to AR02. The loading refers to 1.8 L at dosing, giving 200 mg/L × 1.8 L = 360 mg. The other 0.2 L is added later. Using the full 2 L would give 400 mg. The treated volume is 2 L and apparent removal is 30 mg per run.

Choose Scenario and target 90 mg. Use both net meters and add the independent stirrer, pump and batch calciner. Return the local report, open AR02 in Guided LCA and check the mapping CSV. Three runs require 0.120 kWh for treatment. With one effective use and linear scaling, preparation uses 3 × 0.360 g ÷ 1.2 g per batch × 0.600 kWh per batch = **0.540 kWh**. Verify reuse in AR04–AR06 separately.

旧项目按原有整列选择与摘要恢复。要改用逐行匹配，请重新核对映射、应用输入并重跑本地程序。
Older projects retain their saved column choice and input hash. To adopt per-run matching, review the mapping, apply the input and rerun the local workflow.

### 催化剂投加浓度与同批领用 / Catalyst loading and batch withdrawals

[合成 AQ01–AQ06](tests/fixtures/AQ.csv) · [短缺情景的核算与绘图文件](tests/fixtures/aq/README.md)

1. 导入原表，确认映射后进入 Quick Audit。`catalyst_mg` 是直接称量的干质量。要试用浓度换算，在副本中用 `Catalyst loading (mg·L⁻¹)` 替换这列，依次填入 200、250、150、300、200、250。可用 mg/L、µg/L 或 g/L，也支持 `mg L-1`。原始列名和改名后的单位都会检查。若把浓度选成干质量，请改映射或更正源文件后重新核验。
2. 核对投加时的实际液体体积。默认采用进水体积，也可映射 `dose_volume_mL` 等独立列。专用体积列缺值时请补齐原记录。AQ02 为 250 mg/L × 2 L = 500 mg。浓度与称量并存时，如浓度为 350 mg/L，页面列出 500 与 700 mg，相差 200 mg。核实后选一个来源，保留原读数。原表的回收量单独核对。
3. 选择“确认每行独立新领”。B1001 三次合计 400 + 500 + 300 = 1200 mg，刚好用完 1.2 g。将这三行的 `yield_g` 都改成 1.0 后，AQ01、AQ02、AQ03 超量领用合计 200 mg。默认按每行新领试算。如有重复引用或复用，可先标为待核对，或映射实际新领量 `fresh_catalyst_mg`。完全回用填 0，缺测留空。期初库存 `batch_opening_g` 和外来补料 `batch_makeup_g` 填每批总量，同批重复值各计一次。未映射时可用量仅含已提供的来源，请自行确认库存边界。
4. 两阶段均选电表净值。独立追加搅拌、水泵和每批的 `prep_calciner_Wh`。证据选情景，目标表观去除 96 mg。导回本地审查报告，从 AQ02 进入 Guided LCA。原表与浓度表都应得到 32 mg/次，3 次处理需 0.120 kWh。有效使用 1 次，假定线性缩放，目标制备需 1.5 g ÷ 1.2 g/批 × 0.600 kWh/批 = 0.750 kWh。目标情景的 1.25 批不从实验库存扣除。
5. 用本地脚本生成前景并导回。短缺情景的映射表和已关联的贡献图会保留警示，连接与用量匹配也需复核领用记录。恢复旧项目时会核对原始文件和任务摘要。历史记录如把浓度当质量，请重新映射并运行任务。

Open the [synthetic AQ table](tests/fixtures/AQ.csv) in Quick Audit. In a copy, replace `catalyst_mg` with `Catalyst loading (mg·L⁻¹)` and enter 200, 250, 150, 300, 200 and 250. Use the actual liquid volume at dosing. The influent volume is the default. Map a separate column such as `dose_volume_mL` if needed. A blank in that column requires review. Check the original units before proceeding. With both sources present, select one if they disagree. Changing AQ02 to 350 mg/L gives 700 mg versus 500 mg weighed.

- Choose confirmed independent charges. B1001 uses 400 + 500 + 300 mg, exactly its 1.2 g yield. A 1.0 g yield in all three rows gives a 200 mg shortfall. By default each row is screened as a fresh charge. For shared or reused material, mark the records pending or map `fresh_catalyst_mg`. Enter 0 for full reuse and leave unknown amounts blank. Optional `batch_opening_g` and `batch_makeup_g` are totals counted once per batch. Check supplies missing from your table.
- Use net readings plus the independent stirrer, pump and batch calciner. Choose Scenario and target 96 mg apparent removal. Return the local report and open AQ02 in Guided LCA. With one effective use, 250 mg/L × 2 L gives 500 mg per run. Three runs deliver 96 mg using 0.120 kWh for treatment and 1.25 × 0.600 = 0.750 kWh for preparation under linear scaling. This multiplier never enters the actual withdrawal ledger.
- Import the foreground from the local workflow. A shortfall remains visible in the mapping CSV and linked contribution figures even if the model matches all seven exchanges. Recheck a historical unit conflict against the original table and rerun after correcting the mapping.

### 制备设备来源与跨阶段读数 / Preparation logs and cross-stage readings

[合成 AP01–AP06](tests/fixtures/AP.csv) · [工作簿和核算记录](tests/fixtures/ap/README.md)

1. 在数据工作台确认映射并进入 Quick Audit。处理用电选净值，搅拌和水泵按次独立追加。制备选每批净值，独立追加 `prep_calciner_Wh`。目标为表观去除 108 mg，证据选“情景”。AP02 单次去除 36 mg，三次处理需 0.108 kWh，一批制备需 0.570 kWh。
2. 在副本中只改 AP02 的制备表号为 `LAB-012`、净值为 690 Wh、结束读数为 51.890 kWh。B901 的 AP01、AP03 仍记录 `LAB-12` 和 390 Wh。核查按批号和设备列先找出不同来源，保留两种表号。即使净值相等，起止区间不同也需核对。
3. 另取原表副本，把 B901 三行制备结束读数改为 51.620 kWh，净值改为 420 Wh。处理 AP02 使用同一表号，51.590–51.620 kWh 全段重叠 30 Wh。改用 51.605 kWh 和 405 Wh 时交集为 15 Wh。相邻区间无交集。
   - 单选复核时，从原表重新开始。只把 AP01 的制备结束读数改为 51.605 kWh、净值改为 405 Wh，取消制备批号映射后选 AP02。使用净值或起止差值时都应看到 AP01 与 AP02 重叠 15 Wh。AP02 制备仍为 0.570 kWh，处理仍为 0.108 kWh。改选 AP03 时提示消失。
4. 处理选用电表时，核对两阶段的主表及独立追加设备。多通道请映射 `prep_meter_channel`、`meter_channel` 和分表通道列。未映射通道时按表号保守提示。映射后通道为空的行单列待核查。每段读数显示一组重叠对照，重复引用同一批次不会累加。交集按原始读数计算，不能直接从目标用电扣除。请复核电表归零、换表、分段加热和分摊记录。
5. 导回审查报告，从 AP02 继续 Guided LCA。核对目标映射 CSV 的制备用电来源。导入匹配的前景、连接和核算文件后，贡献图及 PNG、SVG 保留警示。旧项目恢复后会根据原表重新检查，原始任务和报告保持原摘要。要把新提示写入旧任务，请重新应用映射并运行本地流程。

Use the [synthetic AP table](tests/fixtures/AP.csv) in Quick Audit. Select net readings for both stages. Add the stirrer and pump independently per run and `prep_calciner_Wh` once per batch. Select Scenario and target 108 mg of apparent removal. AP02 requires three runs at 36 mg each, using 0.108 kWh for treatment and 0.570 kWh for preparation.

- In a copy, change the AP02 preparation meter ID to `LAB-012`, net use to 690 Wh and final reading to 51.890 kWh. Check the two B901 records for 390 Wh on `LAB-12`. A change in meter, channel or register interval for one device column requires review even at equal consumption. IDs are never merged automatically.
- In a fresh copy, end all three B901 preparation records at 51.620 kWh and set their net use to 420 Wh. The AP02 treatment interval overlaps by 30 Wh. Using 51.605 kWh and 405 Wh instead gives 15 Wh. Adjacent readings do not overlap.
- Starting from the original table, change only AP01 to 51.605 kWh and 405 Wh. Clear the preparation batch ID mapping and select AP02. Both net and difference modes flag a 15 Wh overlap with AP01. AP02 still uses 0.570 kWh for preparation and 0.108 kWh for treatment. Selecting AP03 clears the warning.
- With metered treatment, the review covers primary meters and independently added devices. Map `prep_meter_channel`, `meter_channel` and device channels for independent registers. Unmapped channels leave a possible match by ID. A blank mapped channel is flagged and skipped. Each affected interval shows one comparison. Check resets, meter changes and allocation against the original log. Overlap is measured before scaling. No energy is deducted.
- Continue from AP02 to Guided LCA. Inspect the preparation source in the target mapping CSV and the linked contribution plot using the [matching files](tests/fixtures/ap/README.md). Restoring older projects checks the table again without rewriting saved inputs. Reapply and rerun to include new notes in the foreground and exports.

### 同批物料与跨批读数 / Materials and meter intervals across batches

[AO01–AO06 合成数据](tests/fixtures/AO.csv) · [核验图表所需文件](tests/fixtures/ao/README.md)

1. 在工作台导入表格并确认映射，进入 Quick Audit。AO01–AO03 引用 B801，AO04–AO06 引用 B802。同批按各自列的单位核对干产量、前驱体和洗水。每次处理的催化剂投加量、回收量和复用假设可以不同。缺测不补零，也不按多数值改表。
2. 处理主表选净值，搅拌和水泵按次独立追加。制备烘箱按批计量，在“每批制备记录”独立追加 `prep_calciner_Wh`。目标量设 160 mg。AO02 单次表观去除 40 mg，处理 4 次共 0.180 kWh。按有效使用 2 次、每次投加 400 mg、干产量 8 g/批，需 0.1 批。制备 (500 + 300) × 0.1 = 80 Wh，合计 0.260 kWh。
3. 在副本里把 AO02 的干产量单独改为 4 g。核对 B801 的 AO01、AO03 为 8 g，AO02 为 4 g。按保留的 4 g 继续时，制备用电为 0.160 kWh，合计 0.340 kWh。请回查原始批记录，确认后再重新生成报告。
4. 同批同表同通道的相同区间只核查一次。将 B802 三行的 DRY-8 读数改为 41.200–41.700 kWh，应提示与 B801 重复 500 Wh。改为 41.500–42.000 kWh 应提示重叠 200 Wh。换为 DRY-9 或恢复首尾相接的原区间，无跨批警示。需要有效批号、表号和起止读数，净值相等不足以认定重复。多处冲突时每段展示一组对照，优先定位完全重复。请检查仪表归零、通道和共用设备的分摊，系统不会自动扣量。

Use the [synthetic AO table](tests/fixtures/AO.csv) in Quick Audit. The first three runs share batch B801, the others use B802. Review dry yield, precursor and wash water per batch. Run-specific doses, recovery and reuse assumptions may differ. Missing observations stay unknown. The selected row keeps its own quantities.

1. Choose net treatment readings. Add the stirrer and pump once per run and the calciner independently per preparation batch. For AO02, four runs deliver 160 mg of apparent removal. The treatment uses 0.180 kWh. A 400 mg dose used twice and an 8 g batch yield require 0.1 batches, adding 0.080 kWh for a total of 0.260 kWh.
2. Change only AO02 to 4 g dry yield. Check the warning against AO01 and AO03 at 8 g. Continuing with 4 g gives 0.160 kWh of preparation electricity and 0.340 kWh overall. Trace the records back to the batch log before revising the table.
3. For all three B802 rows set DRY-8 to 41.200–41.700 kWh to repeat 500 Wh, or to 41.500–42.000 kWh to overlap by 200 Wh. Identical references within one batch, adjacent intervals and distinct meters or mapped channels do not trigger a cross-batch warning. Each flagged interval shows one comparison, preferring exact repeats. Batch IDs, meter IDs and both endpoints are needed. Review resets and shared loads before allocating electricity. No amount is deducted automatically.

### 多台制备设备与同批冲突 / Multiple devices and batch consistency

将[合成 AN01—AN06](tests/fixtures/AN.csv) 导入数据工作台，确认映射后进入 Quick Audit。来源填 `AN synthetic oven log`，证据选“情景”，边界填 `Lab preparation and treatment`。目标为水相表观去除 200 mg。

1. 处理主表选净值，搅拌 `stirrer_Wh` 和水泵 `pump_Wh` 分别按次独立追加。在“每批制备记录”添加 `prep_calciner_Wh` 并选“独立计量 · 按批追加”。若制备总表已含某设备，请选“总表已含”。边界外的设备不计入。缺测的独立读数会使合计不可用，实测 0 仍计为 0。设备的净值和起止读数可用 Wh 或 kWh，配套列名应使用相同前缀。
2. 预览 AN02。单次去除 2.5 × (30 − 10) = 50 mg。四次处理需 (52 + 5 + 3) × 4 = 240 Wh。每批烘箱 600 Wh 加煅烧炉 400 Wh，按每次投加 0.6 g、有效使用 2 次、干产量 12 g/批折算为 4 × 0.6 ÷ 2 ÷ 12 = 0.1 批。目标制备用电 0.100 kWh，合计 0.340 kWh。核对本地审查报告后选择 AN02 进入 Guided LCA，导回前景，在目标映射 CSV 中核对两项用电及各自的折算基准。
3. 在副本中仅将 AN02 的 `prep_Wh` 改成 900、`prep_end_kWh` 改成 11.900。该行净值与起止差吻合，但 B701 的 OVEN-19 在 AN01、AN03 记录为 600 Wh。即使只选 AN02，核查仍覆盖原表。保留所选 900 Wh 时，目标制备为 0.130 kWh，合计 0.370 kWh。需回查批记录和电表，不能按多数行自动改值。
4. 重新生成报告和前景，按[合成模型说明](tests/fixtures/an/README.md)核对关联图。背景连接和用量均为 7/7 时，PNG、SVG 仍应保留冲突。仅上传 Excel 可独立绘图，不能据此核实原始读数。若历史项目将明确标为制备的列计入处理，请保留原件，从原表重新映射。

Import the [synthetic AN series](tests/fixtures/AN.csv) in the data workbench and confirm the mapping. In Quick Audit, use `AN synthetic oven log` as the source, Scenario as the evidence class and `Lab preparation and treatment` as the boundary. Target 200 mg of apparent aqueous removal.

1. Select main net readings. Add `stirrer_Wh` and `pump_Wh` independently per treatment run. Under **Preparation records per batch**, add `prep_calciner_Wh` as **Independent · add per batch**. Select **Already in main meter** when covered. Exclude devices outside the boundary. Missing independent readings leave the total unknown. Measured zeros stay zero. Use matching column stems for net and register readings in Wh or kWh.
2. AN02 removes 50 mg per run. Four runs consume (52 + 5 + 3) × 4 = 240 Wh. The oven and calciner consume 600 + 400 Wh per batch. With a dose of 0.6 g, two effective uses and 12 g dry yield, 4 × 0.6 ÷ 2 ÷ 12 gives 0.1 batches. Preparation adds 0.100 kWh for a combined 0.340 kWh. After importing the local audit report, continue AN02 in Guided LCA. Generate and import the foreground and check both scaling bases in the mapping CSV.
3. In a copy change only AN02's `prep_Wh` to 900 and `prep_end_kWh` to 11.900. The two readings agree within AN02. The same OVEN-19 in B701 records 600 Wh in AN01 and AN03. Selecting only AN02 still checks the full table. Keeping 900 Wh gives 0.130 kWh for preparation and 0.370 kWh in total. Resolve the disagreement against the batch and meter records.
4. Regenerate the reports and foreground. Follow the [synthetic example](tests/fixtures/an/README.md) to check linked figures. With 7/7 connections and quantities matched, both PNG and SVG should still identify the conflict. Standalone Excel plots carry no such verification. Keep the original and remap any older project that assigned explicit preparation readings to treatment.

### 通道与用电差异 / Channels and electricity conflicts

用[合成 AL01—AL06](tests/fixtures/AL.csv) 核对一次交接。主表默认选净值，AL05 单独选起止差，AL04 选低于 LOQ。添加独立搅拌和水泵，核实表号、通道列、起止列，按净用电计量。设目标为水相表观去除 120 mg。

1. AL02 的水泵记录了 40 Wh，但 (8.813 − 8.809) kWh 只有 4 Wh。每次表观去除 24 mg，目标相当于 5 次。比较净值方案 (36 + 5 + 40) × 5 = 405 Wh 和只将该行水泵改用起止差的方案 (36 + 5 + 4) × 5 = 225 Wh。制备用电 0.030 kWh 另计。核对原始记录后再选源，软件不会自动改写数值。
2. 从 Quick Audit 导回报告，选 AL02 继续 Guided LCA。按页面命令生成前景并导回，核对目标映射表的用电来源。连接、用量均为 7/7 仅说明背景模型与所选方案相符。关联前景、连接与核算报告后，过程贡献图的 PNG、SVG 保留冲突和采用值。修正来源后需重新生成对应报告。独立 Excel 不携带项目核验结论。旧项目可用原始文件还原，原有科研输入摘要保持不变。
3. 在副本中把 AL02 水泵改为 8.800–8.809 kWh、9 Wh，与 AL01 搅拌同为 L-22 的 A 通道，触发重复 9 Wh。只把水泵改为独立 B 通道，重复提示消失。多个设备可共用表号列，复用主表编号列时须分别映射主表和设备的通道。未映射通道时保守地按表号核对。已映射通道但某行为空时，该行提示漏查。务必核实仪器记录，不要用临时通道名消除提示。

Import the [synthetic AL series](tests/fixtures/AL.csv). Use net consumption for the main meter except AL05 (register difference). Mark AL04 below LOQ. Add the stirrer and pump independently using net readings. Check each ID, channel and register pair. Target 120 mg of apparent aqueous removal.

1. The AL02 pump records 40 Wh net but its register advances by 4 Wh. Five 24 mg runs require 0.405 kWh with the net value or 0.225 kWh when only this pump reading switches to the difference. Preparation adds 0.030 kWh separately. Check the log before choosing a source.
2. Import the Quick Audit report and continue AL02 in Guided LCA. Generate and import the foreground, then inspect the electricity source in the mapping CSV. Even with 7/7 links and amounts matching, the original discrepancy and the selected value remain on the contribution chart and its PNG and SVG when linked to the foreground and reports. Regenerate evidence after a change. An independent Excel file carries no project verification. Older projects still reproduce their original task inputs.
3. Copy the AL01 stirrer interval (8.800–8.809 kWh, 9 Wh) to the AL02 pump. L-22 channel A flags a repeat. An independent B channel does not. To share the main ID column, map both channels. Unmapped channels fall back to ID checks. A blank mapped channel marks the interval as unchecked. Verify channel identities against the instrument.

### 跨设备电表与主表逐次选源 / Shared meters and main readings by run

导入[合成 AK01—AK06](tests/fixtures/AK.csv)，在 Quick Audit 选择主表净用电作为默认值。添加 `stirrer_Wh` 和 `pump_Wh`，核对各自表号和起止列，选择独立计量。AK04 选低于 LOQ，目标填水相表观去除 120 mg。

1. AK01 的 K-11 用于搅拌，读数为 5.000–5.008 kWh。AK02 将同一块表移到水泵，正确读数是 5.008–5.011 kWh。在副本中将 AK02 水泵改为 5.000–5.008 kWh、净值 8 Wh，可见跨设备重复 8 Wh。改为 5.006–5.011 kWh、净值 5 Wh，可见重叠 2 Wh。改用不同表号 K-99 时不跨表提示。请按表号、实际通道与复位记录核实。缺表号或端点时不能推断跨设备重复，系统不自动调整用量。
2. 回到原表，在计算预览中将 AK01 的“本次主表读数来源”选为净用电 34 Wh，AK05 选起止差值 (8.169 − 8.133) kWh = 36 Wh。两行加上独立设备后分别为 46、45 Wh。切回“默认”可撤销该行选择。缺测不自动改用其他来源。调整后需重新确认。
3. 导回 Quick Audit 报告，由 AK02 继续 Guided LCA。每次表观去除 30 mg，处理用电 35 + 4 + 3 = 42 Wh，目标处理用电 0.168 kWh。分别保存研究项目与原表，恢复时核对两项输入及来源。

Import the [synthetic AK series](tests/fixtures/AK.csv). In Quick Audit select net consumption as the main default. Add the stirrer and pump independently, checking their IDs and register columns. Mark AK04 below LOQ and set the target to 120 mg of apparent aqueous removal.

1. K-11 moves from the AK01 stirrer (5.000–5.008 kWh) to the AK02 pump (5.008–5.011 kWh). In a copy, set the pump to 5.000–5.008 kWh and 8 Wh net for a repeated interval, or 5.006–5.011 kWh and 5 Wh net for a 2 Wh overlap. Changing the pump ID to K-99 removes the cross-meter match. Verify channels, resets and original logs. Matching requires explicit IDs and valid endpoints. Warnings never subtract electricity.
2. Reopen the original table. In the preview choose net use for AK01 (34 Wh) and the difference for AK05 (36 Wh). Totals with independent devices are 46 and 45 Wh. Choose **Default** to remove an override. Missing values never trigger a source change. Confirm again after editing.
3. Import the audit report and continue from AK02 to Guided LCA. Each run removes 30 mg and uses 42 Wh, giving 0.168 kWh for the target. Save the project and original table separately to verify both inputs on restore.

### 分表连续性与单次读数来源 / Submeter intervals and per-run sources

导入[合成 AJ01—AJ06](tests/fixtures/AJ.csv)，在 Quick Audit 选择主表净值 `meter_Wh`，目标填 120 mg，AJ04 选低于 LOQ。将搅拌和水泵设为独立追加，核对 `pump_meter_id`。主表与每台设备分别核查。缺表号、缺端点或读数回退时先核对原始记录，警示不会自动修改用量。

1. 泵表 P-A 的 AJ02 和 AJ03 重复 6 Wh，AJ02 和 AJ04 重叠 2 Wh。P-B 的 AJ05 与 AJ02 读数相同，分属不同表。AJ01 缺结束读数，泵表可核查 5/6。
2. 在副本中按合成记录更正 AJ03 的水泵净值为 3 Wh、起止值为 5.011 和 5.014 kWh，AJ04 起止值为 5.014 和 5.018 kWh。重新导入并按上述步骤映射。
3. 选择水泵默认来源“起止差值”。在计算预览中将 AJ01 的“本次读数来源”设为“净用电”，AJ05 选“起止差值”。选回“默认”可撤销该行设置。AJ02 净值 4 Wh 与实测差值 6 Wh 有冲突，本合成案例采用差值。AJ06 实测 0 Wh。仅计入选定读数，缺测不会自动切换来源。
4. 导回 Quick Audit 报告，从 AJ03 进入 Guided LCA。每次去除 36 mg，处理用电 26 + 6 + 3 = 35 Wh。按 120 mg 折算为 0.11667 kWh。原始交接数据和修正副本的摘要不同，分别保存并重新核验。

Import the [synthetic AJ table](tests/fixtures/AJ.csv) in Quick Audit. Select `meter_Wh` as the main net reading, set a 120 mg target and mark AJ04 below LOQ. Add the stirrer and pump as independent devices. Check `pump_meter_id`. Each device is screened separately by meter ID. Review missing IDs, incomplete intervals and resets against the original records. Warnings never adjust consumption.

1. P-A repeats 6 Wh across AJ02 and AJ03. AJ02 and AJ04 overlap by 2 Wh. P-B in AJ05 has the same readings as AJ02 on a different meter. AJ01 lacks a final reading, leaving 5/6 intervals screened.
2. In a copy, correct AJ03 to 3 Wh with pump readings 5.011–5.014 kWh and AJ04 to 5.014–5.018 kWh. Import and map the copy again.
3. Use **Final minus initial** as the pump default. In the preview set **Reading for this run** to **Net use** for AJ01 and **Final minus initial** for AJ05. Choose **Default** to remove an override. The synthetic log supports 6 Wh for AJ02 despite a conflicting 4 Wh entry. AJ06 records zero. A missing value never switches the source automatically.
4. Import the Quick Audit report and continue from AJ03 to Guided LCA. Each run removes 36 mg and uses 26 + 6 + 3 = 35 Wh for treatment. Scaling to 120 mg gives 0.11667 kWh. Keep the original and corrected files separate and verify each against its own digest.

### 分表起止读数与设备覆盖 / Auxiliary readings and device coverage

导入[合成 AI01—AI06](tests/fixtures/AI.csv)。Quick Audit 选择主表净用电 `meter_Wh`，目标为水相表观去除 160 mg，AI04 选低于 LOQ。将搅拌和水泵默认设为独立追加。检查水泵的表号、时段和单位后，选择净用电或起止差值。调整分表默认来源后，已单独指定的读数来源和计量范围仍保留，请复核计量范围。AI03 的 SP 是同一笔读数，仅该行将水泵标为已计入。AI05 的主表已含搅拌，仅该行将搅拌设为总表已含。

- 水泵可使用 `pump_Wh`、`pump_start_kWh`、`pump_end_kWh` 与 `pump_meter_id`。起止读数按同名、唯一成对且带 Wh 或 kWh 单位的列识别。没有净用电列时可直接选起止读数。列名不规则时先在工作台重命名，保留真实单位。缺测不按零计算，表底回退需查明原因。
- AI02 单次去除 40 mg。水泵为 (1.009 − 1.005) kWh = 4 Wh，目标用电 (27 + 7 + 4) Wh × 4 = 0.152 kWh。AI05 的 5 Wh 净读数与 6 Wh 起止差相差 1 Wh。按所选来源分别得到 0.156 和 0.160 kWh，不能把两者相加。
- 在副本中移除 `pump_Wh`，只追加搅拌，保留泵的起止列但不选用。AI02 只计入 0.136 kWh。即使模型对七项交换的连接与用量均通过，设备覆盖提示仍保留。导入匹配的前景清单、连接和核算报告后，贡献图及其 PNG、SVG 也保留提示。独立 Excel 无法说明原表是否有设备漏计。未列入原表或单位不明的设备需人工核对。

Import the [synthetic AI series](tests/fixtures/AI.csv). In Quick Audit use the main net meter (`meter_Wh`), target 160 mg of apparent aqueous removal and mark AI04 below LOQ. Add the stirrer and pump as separate devices. Check the meter, interval and units before selecting net use or the difference. Changing the device default preserves explicit per-run choices. Review coverage after a change. Count the shared SP reading only once in AI03. In AI05 only, mark the stirrer as included in the main meter.

- Use a common device name and explicit Wh or kWh units. A unique pair such as `pump_start_kWh` and `pump_end_kWh` works with or without `pump_Wh`. Check `pump_meter_id`. Rename ambiguous headers in the workbench without changing units. Missing values stay missing. Investigate any backward readings.
- AI02 removes 40 mg per run. The pump uses 4 Wh, giving (27 + 7 + 4) Wh × 4 = 0.152 kWh. AI05 has a 5 Wh net reading and a 6 Wh difference. The selected source gives 0.156 or 0.160 kWh for the target. Only one source counts.
- Remove `pump_Wh` in a copy and leave both pump readings unmapped. AI02 then totals 0.136 kWh. Both model checks can pass for all seven declared exchanges while the pump remains flagged. Matching foreground, link and calculation files carry this warning into contribution figures and their PNG and SVG downloads. A standalone workbook cannot establish experimental coverage. Check equipment absent from the table or lacking explicit units independently.

### 分表编号与单次计量范围 / Submeters and run-specific coverage

导入[合成 AH01—AH06](tests/fixtures/AH.csv)，Quick Audit 选择“每次处理用电量”列 `meter_Wh`，目标 144 mg，AH04 选 LOQ。依次添加 `stirrer_Wh` 和 `pump_Wh`，核对分表编号列 `stirrer_meter_id`、`pump_meter_id`，两台设备默认独立追加。未映射或缺失编号的读数无法按表号查重。

1. AH01 的两个 5 Wh 分属不同表，均计入。AH03 的 SP3 在同一时段为两台设备合计计量 6 Wh。点击“核对分表读数”，在水泵的“仅本次实验”中选“同一笔读数”，保留搅拌列的 6 Wh。目标用电由 0.144 变为 0.120 kWh。若有证据证明是独立通道或不同时段，可明确选择分别计入。
2. AH05 的净用电 30 Wh 已含搅拌。仅将 AH05 的搅拌改为“总表已含”，水泵仍追加 5 Wh。目标用电由 0.164 变为 0.140 kWh。AH02 仍为 24 + 6 + 5 = 35 Wh。选回默认可撤销单行设置。切换主要用电来源时需重新核对计量范围。

同次实验中，表号相同且单位换算后相等的正读数若可能重复追加，须先核实再应用。表号或数值本身不足以证明时段重合。Quick Audit 交接和项目恢复沿用原表行号及有效设置。旧项目不会自动补填新表号，重新映射后应复核报告。

Import the [synthetic AH series](tests/fixtures/AH.csv). Select net consumption per run (`meter_Wh`) in Quick Audit, target 144 mg and mark AH04 below LOQ. Add `stirrer_Wh` and `pump_Wh` as independent devices and check the two meter ID columns. Missing or unmapped IDs cannot be compared.

1. AH01 has two distinct meters reading 5 Wh each. In AH03 both columns contain the same 6 Wh reading from SP3. Review the warning and mark the pump reading as already counted for this run only. Target use changes from 0.144 to 0.120 kWh. Confirm separate channels or intervals only when supported by records.
2. For AH05 only, mark the stirrer as included in the 30 Wh main reading. The pump adds 5 Wh. Target use changes from 0.164 to 0.140 kWh. AH02 still uses 35 Wh per run. Revert to the default to remove an exception. Recheck coverage after changing the main source.

Equal positive readings on the same meter within a run require review before applying a possible duplicate. Check the interval and channel independently. Handoff and project recovery retain the source row and effective scope. Older projects keep their original mappings. Recheck the report after remapping.

### 核对电表与恢复研究项目 / Meter checks and local projects

用[合成 AD01—AD06](tests/fixtures/AD.csv) 准备 Quick Audit。AD04 选 LOQ，目标填 120 mg。AD02 净用电和起止差值均为 0.036 kWh。将副本的净用电改为 0.360 kWh，页面标出 10 倍差异。点击查看实验，核对计量时段、精度和小数点。以 AD02 的 40 mg/次计算，两种来源分别对应 1.08 和 0.108 kWh。仅按确认的来源生成输入，不自动改变记录或推定仪器误差。

在工作流展开“保存或恢复研究项目”。应用表格后可保存当前原表对应的 Quick Audit 和 Guided LCA 设置、补录、审批选项和已导入报告。保留原始 CSV 或工作台 JSON 及下载的 piezolca-project.json。新会话选入这两个文件，点击“核验并恢复”。文件各限 1 MiB。项目文件可能含实验数据，请私密保存。未应用的编辑、独立 JSON 草稿、批次任务和其他外部文件需另存。清空任务不删除磁盘文件。

每次恢复都核对原始字节、重建输入与报告的 SHA-256 关联。原表重新保存后即使只有换行不同也要用原文件，或从新表重做并重新核验。摘要只检查一致性，请仅使用可信来源的文件。更换脚本版本后请复算。补录导致输入变化时需重新导出、运行审查并导回新报告。

Prepare Quick Audit from the [synthetic AD series](tests/fixtures/AD.csv), set AD04 to LOQ and enter 120 mg. Change AD02 net electricity from 0.036 to 0.360 kWh in a copy. Check the 10× difference against the start and end readings, meter resolution and time window. The two estimates are 1.08 and 0.108 kWh for the target. Only the chosen source is used.

Open **Save or restore a research project** in Workflows. Keep the original CSV or workbench JSON alongside piezolca-project.json. Each file is limited to 1 MiB. The project includes applied Quick Audit and Guided LCA settings for that source, manual entries, the approval requirement and imported reports. Store it privately. Keep independent JSON drafts, unapplied changes, batches and external artifacts separately. Clearing tasks leaves downloaded files on disk.

Select both files and choose **Verify and restore**. Use trusted files. Hashes check consistency of source bytes, reconstructed inputs and reports. Changes to the source, including line endings, require the original file or a fresh audit. Rerun after changing an input or switching script versions.

### Quick Audit 实验记录与补录 / Completing evidence

用[合成 AB01—AB05](tests/fixtures/AB.csv) 选择每次电表用量，AB04 选择低于 LOQ，目标填 100 mg。导回 Quick Audit 报告，展开 AB03，点“补录实验信息”。确认补录与计算预览都指向 AB03，按合成对照输入 29 Wh。重新确认、下载并运行本地审计后，缺口从 9 项降至 8 项。补录使用映射列的 Wh 或 kWh，只填该行的空白读数。核对原始电表记录，无读数时留空。已有读数（含 0）只读，切换实验不会缩小整表审计范围。更改列或单位后请重新核对，旧补录不会按新映射解释。用新报告进入 Guided LCA 时沿用该行读数和来源。

For the [synthetic AB series](tests/fixtures/AB.csv), select per-run meter readings, mark AB04 as below LOQ and set the target to 100 mg. Import the Quick Audit report, expand AB03 and choose **Fill evidence gaps**. Check that the editor and preview both show AB03. Enter the synthetic reading of 29 Wh. Confirm, download and rerun the audit locally. The gap count falls from 9 to 8. Use the mapped unit (Wh or kWh) and fill only missing readings supported by the meter log. Leave unknowns blank. Existing values including zero are read-only. Reviewing a row keeps all selected runs in scope. Check entries again after changing the column or unit. The new mapping cannot reinterpret earlier edits. Guided LCA carries the reading and its source forward from the reviewed run.

用[合成 Y01—Y05](tests/fixtures/Y.csv)确认列映射后进入 Quick Audit。核对本次未使用的列。可选列包括实验地点 `geography`、日期或时段 `time_scope`、校准记录编号 `calibration`、催化剂干基回收量 `catalyst_recovered_mg`（也可选 g、kg）和去向 `final_recovered_destination`。留存用 `retained` 或 `stored`，已处置用 `disposed`，未知用 `unknown` 或空白。实测为零填 0，缺测留空。实测回收量不能推定有效使用次数，处置去向也不能替代独立的处置映射核查。

保留同一标签页的原表，导回本地报告后展开对应实验，选择“补录实验信息”。核对来源列并按记录补齐空项。补录默认沿用回收量列单位，可选 mg、g、kg。提交前核对换算预览。导出沿用该列单位，并在来源中保留录入值和单位。选择补录行不会缩小审查范围。取消可返回原报告。输入改变后重新下载 `campaigns.json`、执行本地命令并导回新报告。校准编号不表示校准已核实，科研签审仍需独立完成。

[合成 Z01—Z05](tests/fixtures/Z.csv) 故意保留一条超量记录。选择平均输入功率与时长复验。单次干基、无中途补投时，Z05 投入 400 mg、回收 0.460 g，预检提示超出 60 mg。选择“核对回收量”，按合成对照填 360 mg 后重新提交。原表不变。Z04 补录 185 mg 后按 0.185 g 导出，重跑缺口从 10 项降至 9 项。真实记录请先核实干湿基、单位及补投情况。确有补投须改用能记录补投的循环模型。

After mapping the [synthetic Y series](tests/fixtures/Y.csv), check the excluded columns. Quick Audit accepts `geography`, `time_scope`, `calibration`, dry `catalyst_recovered_mg` (also g or kg), and `final_recovered_destination`. Use retained or stored, disposed, or unknown. Leave missing mass blank and use 0 for an observed zero. Recovery never sets effective uses or confirms a disposal mapping.

Keep the table in this tab. After importing the local report, open a run and choose **Fill evidence gaps**. Review the mapping and fill blanks from your records. Recovered mass defaults to the mapped unit. Select mg, g or kg and check the conversion preview. Exports use the mapped unit and retain the entered quantity and unit in the source. The run picker preserves the audit scope. Cancel to retain the report. After changing inputs, download `campaigns.json` again, rerun the local command and import its new report. Calibration IDs do not establish verification. Scientific review remains independent.

The [synthetic Z series](tests/fixtures/Z.csv) intentionally exceeds the single-run dry mass balance with no additional dosing. Select average input power and duration for this check. Z05 loads 400 mg and reports 0.460 g recovered. Choose **Review recovered mass** to inspect the 60 mg excess. For this fixture, correct it to 360 mg and run the audit. The original table stays intact. Enter 185 mg for Z04 to export 0.185 g. Repeat the audit to reduce the gap count from 10 to 9. For actual experiments check the dry basis, units and dosing records first. Use the cyclic model when additional catalyst was supplied.

## 绘图来源核对 / Checking plot sources

Quick Audit 可用 `volume_L` 作为共同体积。若另有 `effluent_volume_L`，前一列表示进水，也可用 `influent_volume_L`。请分别选择原单位。出水列一旦选定，每条记录都需要正数，空白不会回填为进水量。用[合成 X 系列](tests/fixtures/X.csv)复验，X03 水相表观去除量为 2 L × 25 mg/L − 1.8 L × 10 mg/L = 32 mg。请核对取样、补水和其他流失。体积不同时保留在 Quick Audit，不能直接进入等体积 Guided LCA。

Quick Audit uses a common `volume_L` by default. Map `effluent_volume_L` separately to use `volume_L` or `influent_volume_L` as the inlet. Each side accepts L, mL or m3. A mapped volume must be positive. Review withdrawals and make-up water before interpreting the aqueous mass difference. Guided LCA accepts equal volumes only.

从工作台或 Quick Audit 进入 Guided LCA 时，核对所选行的 `effective_uses`（含首次使用，情景假设，至少为 1）。缺失时显示默认值 1，无效时须手填。更换行或来源列后重新读取该行。手动覆盖会标注在输入来源中。循环记录条数不能直接证明有效使用次数。

Guided LCA reads `effective_uses` for the selected row as a scenario assumption including first use. Review the explicit default of 1 when missing. Correct invalid values before applying. The precursor preview assumes linear scaling. Use the local foreground run for the final values.

用同版本的 `foreground_links.py` 重新生成连接报告。模型用量按产品系统参考量和处理过程参考产出折算。单一路径制备过程按模型中干催化剂的实际需求除以制备参考产量折算。网站与已核验前景逐项对比，相对容差 1e-9，绝对容差 0。V21 的 1 service 对应 96 mg 表观去除量是本例的人工约定。核对其他模型时请先确认服务定义和目标规模。旧报告、参数公式或多路径等缺少可靠折算依据的行保留未核验状态。

Recreate the report with the matching `foreground_links.py`. Optional `model_reference`, `model_amount` and `model_unit` fields describe the product system's configured demand and fixed exchanges. The treatment factor is system demand divided by its reference output. Direct preparation scales from the linked dry catalyst input divided by the preparation reference output, with unit conversion. The comparison uses verified foreground values. Legacy reports and unsupported quantities remain unchecked. Confirm service equivalence manually.

导入任务 JSON 后核对文件名、总数和前六个编号。修改输入会移除文件标记。绘图时可直接选择 openLCA 结果 Excel，或展开“核对背景连接”依次选择下列文件。文件仅在本标签页读取。图件包含核验状态，分享 SVG 前请检查其中的过程信息、功能单位、UUID 和文件摘要。

For bar, radar and rose charts, you can plot a standalone Excel workbook or expand **Check background links**. Select three UTF-8 JSON files, each up to 1 MiB, from the same study.

1. The original `runs/foreground-1/foreground.json`. Keep the bytes unchanged.
2. The `foreground_links.py` report from the target mapping and product system.
3. The JSON output of `openlca_readonly.py calculate` including contributions. Keep zero rows when exporting the Excel workbook.

Use the same filled CSV twice. Run `foreground_links.py --mapping target-mapping.csv` with the system, port and output arguments, then append `--foreground-mapping target-mapping.csv` to your usual `openlca_readonly.py calculate` command. Keep the original JSON bytes. Changes to either the inspected model or report encoding require fresh evidence. Historical U02 fixtures lack this binding and intentionally show an unverified snapshot. The tests also exercise a synthetic binding in memory without rewriting those files.

核对用量时，两次使用同一份已填写的映射表。先按[本地核对指南](../piezocatalysis-lca-modeling/references/openlca-workflow.md)生成连接报告，再在原有 `openlca_readonly.py calculate` 命令末尾加 `--foreground-mapping target-mapping.csv`。保留原始 JSON 字节。若模型或映射有变，请重新生成报告、核算结果和 Excel。历史 U02 文件缺少绑定摘要，原文件回放显示模型未核验。

The category UUIDs in Impacts, Direct impact contributions and the calculation JSON must match one-to-one, in any order. A category listed only in Impacts prevents a source match even when the plotted values agree.

The check compares the foreground digest and exchange keys, system UUID between reports, workbook system and method names, reference amount and unit, category and process IDs, units, totals and individual contributions. The relative tolerance is 1e-9 with zero absolute tolerance. A report can agree with a workbook and still flag unresolved exchanges. Check the user-declared service, database identity and model quantities manually. Quantity comparisons cover the selected snapshot only. Digital signatures and scientific approval are separate. The upstream tree and multi-workbook trend are labelled unverified. Review SVG metadata before sharing.

影响结果表、直接贡献表和核算 JSON 的影响类别 UUID 须一一对应，顺序不限。即使当前图中的数值一致，任何一方多列或漏列类别也不能判为来源相符。

可用[合成 U 系列](tests/fixtures/u/README.md)复验。两组共用 `foreground.json`。漏连组选择 `U02-incomplete.xlsx`、`baseline.json`、`impact-baseline-1.json`，完整组选择 `U02-openLCA.xlsx`、`system.json`、`impact-system-1.json`。切换工作簿会重新核对当前报告。单独导入、清除证据或来源文件无法匹配时不会沿用原有连接计数。来源文件能匹配但用量有差异时，同时显示当前连接数与差异项。桑基图与跨工作簿折线图标为未核验。

After building, run `npm run test:e2e -- source.spec.ts` for the bilingual cold-start, local Quick Audit and plot checks. Repeat the import with `npm run test:e2e -- source.spec.ts --project=chromium --project=firefox -g U01 --repeat-each=4`.

## 科学依据与维护 / Scientific maintenance

The golden fixture records source SHA-256 values and public inputs. `python scripts/science-fixtures.py` recomputes the reference using the checked-out Python implementation. After a reviewed scientific change, regenerate with `--write` and review the fixture diff. Numeric tests use exact integer and status checks and a relative tolerance of eight binary64 epsilons for non-integer reference results. The synthetic service anchor is 150 mg at 15 mg/run, or 10 runs and 1 kWh for a 0.1 kWh/run input.

- `src/lib/science/`, `src/lib/workflows/`, `src/lib/io/` contain the browser contracts.
- `src/lib/metadata.ts` reads selected public fields at build time. `src/components/References.astro` and the pinned source links define the scope of the public evidence.
- Current manual and changelog links use the checked-out build SHA. On Pages, the validation page links to the matching core and website CI runs. Publication requires successful main push runs for both workflows. Local builds use workflow run lists filtered by the full SHA. An unpublished commit may have an empty list. Historical evidence keeps its original source revision and citations follow the archive metadata.
- `python scripts/resource-links.py` reports current HTTP observations. Review changes before updating `src/content/resource-checks.json`. Inspect upstream terms before introducing new data.
- `npm run check:links` checks both languages, static resource links, project subpaths, historical source targets, public file extensions and initial homepage JS. `dist/third-party.txt` contains dependencies and distributed licence notices. Publication includes only `dist/`.
- Future local pairing (WEB-700) and queued cloud execution (WEB-800) require their own project design and authorization. The current interface is the documented file handoff.

## 部署与回滚 / Pages operations

1. 经授权将此网站分支推到指定远端并开 PR。核对网站 CI 和现有四个核心作业的同提交记录。按项目保护规则单独批准合并。
2. 首次公开需批准仓库 Settings → Pages → Source → GitHub Actions，并在 `github-pages` 环境限定默认分支与适用审批人。PR、push 和普通构建都不会自主部署。
3. 获得发布授权后，在 `main` 上手动执行 **Publish research website**，选中 `publish`，在必填的 `authorized_sha` 中粘贴维护者授权的完整 40 位提交 SHA。工作流先比对授权值、实际检出和事件提交，再核对该 SHA 在 `main` 上的核心与网站 push CI。四个核心作业及网站 `web` 作业均须成功。检查通过后才复跑网站验收、构建并上传 `website/dist`。若检查失败，查看 `verify` 作业的原因；分支发生更新时需按新的提交重新验收和授权。
4. 登记环境返回的真实 URL、commit、部署 ID 和时间。访问 HTTPS 首页、中文深链、样例文件、未知路径和 404 返回链接；下载样例与原始字节对比。
5. 回滚时对有问题的提交执行 `git revert`，走同一评审及验证流程并重新授权部署。首次上线前无网站历史部署可恢复。需停止服务时，获准后在 Pages 设置中取消发布；恢复时从通过验收的默认分支提交重新派发。历史核心标签、Release 和 Zenodo 记录独立保留。

[GitHub Pages 官方自定义工作流说明](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

### Plotting an openLCA result

Open **Plot results from openLCA Excel** in the workflow or data workbench. The chart opens in a new tab so your draft or imported table stays available. Choose the native openLCA 2.7 workbook (up to 1 MiB, 1–80 processes), its **Direct impact contributions** sheet and an impact category. Keep Calculation setup and Impacts in the workbook. The tool matches category identity and unit, checks the direct contribution sum against Impacts, and keeps negative and zero values. Blank or non-numeric contributions require checking the original export. The complete chart and its underlying table are processed in the browser. Download PNG for raster output or SVG for editable labels and embedded source and build identifiers.

The downloadable N17 workbook is an original synthetic example from openLCA 2.7.0. Its six processes include two zero direct contributions and total 0.116448 synthetic points for the 90 mg service. The example's SHA-256 is pinned in the site artifact check.

From that page select **Compare treatment targets in a line chart**. Export each amount from the same model, keeping Calculation setup and Impacts, and select the workbooks together. Enter mg of apparent removal per reference unit from the functional unit definition. Check that database versions, parameters and connections match across exports. The chart reads each impact total independently and breaks the line at a missing result. **Load the N17 example** compares 0.5, 1 and 2 services at 90 mg/service. The source table, PNG and SVG use the same target ordering.

Choose **Explore an upstream contribution Sankey** to read the **Upstream tree** Excel export from the openLCA 2.7 contribution tree. Each ribbon represents a contribution to one indicator at the selected process. Follow a process button in the table to explore its suppliers. The diagram uses a shared magnitude scale for positive and negative subtotals. Blank cells, zero, and any unresolved balance remain visible in the table. The N17 example is an independent native export from the same synthetic model used by the bar and line charts.

On **Process contribution plot**, select **Load N17 radar example** to open a synthetic four-category openLCA export. For your own workbook use the same sheets as the bar chart. Radar axes show the selected process's direct contribution divided by each category's Impacts total. Choose 3–8 categories with nonnegative contributions and positive totals. Compare one or two processes on a fixed 0–100% scale. The sample markers are fictional.

Select **Rose chart** for a single category. Each process has the same angular width in workbook order. Sector area encodes absolute contribution, hatched sectors indicate negative values, and zero values keep their position. Expand **Plot data and source** to inspect the source values. Both plots support PNG and SVG downloads.
