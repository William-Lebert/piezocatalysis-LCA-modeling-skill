# 逐循环合成案例 / Synthetic cycle campaigns

三个文件均为虚构输入，与真实实验无关。`constant.json` 对应原有 `synthetic-foreground/case-a.json` 的两次恒定性能循环；`variable-exact.json` 和 `variable-censored.json` 描述同一组三次变化循环，只将最后一次精确出水 3 mg/L 改为低于定量限 3 mg/L。以仓库根目录运行：

```sh
python3 piezocatalysis-lca-modeling/scripts/cyclic_foreground.py \
  piezocatalysis-lca-modeling/assets/examples/synthetic-cycles/constant.json \
  --inventory-csv /tmp/cyclic-constant.csv
python3 piezocatalysis-lca-modeling/scripts/cyclic_foreground.py \
  piezocatalysis-lca-modeling/assets/examples/synthetic-cycles/variable-exact.json \
  --inventory-csv /tmp/cyclic-variable.csv
python3 piezocatalysis-lca-modeling/scripts/cyclic_foreground.py \
  piezocatalysis-lca-modeling/assets/examples/synthetic-cycles/variable-censored.json
```

导出路径和同名 `.manifest.json` 必须不存在。CSV 每行标注**每个处理功能单位**基准，配套元数据记录功能单位、缩放方式和哈希；新旧文件的映射交接方式见 `assets/examples/synthetic-handoff/README.md`。本开发版的批次／单次缩放入口会拒绝带有该标记的清单；v1.3.0 及以前的已安装缩放器不具备此检查。检测限、缺失值或净去除不为正时，不生成精确缩放；CSV 如包含空金额不会通过现有清单校验。

恒定案例每轮表观去除 10 mg，两轮共 20 mg，初装 1 g、不补加、干产率每批 5 g。目标 100 mg 需 5 组、总计 1 批制备、2 kWh 制备电和 1 kWh 超声电，与旧模型在相同边界及均匀复用条件下相同。这里整组结束时回收的催化剂均送处置，明确分配完整初装量；不是每次处理后都处置。

变化案例三轮去除为 10、8、9 mg，共 27 mg；补加 0、0.1、0.2 g，加初装 1 g 共 1.3 g；终回收 0.5 g，未解释的回收差合计 0.8 g。目标 54 mg 对应两组、0.52 制备批，处置最终回收物 1 g，再生试剂 0.1 g、再生电力 0.1 kWh。第二轮入水 1 L、20 mg/L、出水 2 L、6 mg/L，按进出水质量差 20−12=8 mg 计算；不能默认体积相同。低于定量限版本第三轮为 9—12 mg，整组为 27—30 mg，没有精确缩放。

用 `catalyst_mass_basis` 声明全部初装、补加、装载和回收数据采用同一 `dry`、`wet` 或 `unknown` 基准；只有 `dry` 可直接与干产率计算制备批次。湿基或未知基准需要先获得依据并转换，程序不会把它们当成干质量。允许明确的水量变化但不能据此认定污染物矿化。未解释的催化剂损失只作为待查质量差，不自动生成废物流。最终回收去向为 `disposed` 时单独输出回收物处置清单；`retained` 不输出处置、也不自动给予回收抵扣；`unknown` 给出待核提示。整组分配初装及所有补加量，并允许按功能单位比例重复整组，是清晰的分摊假设。过程、清洗和处置活动来源及代理映射需另行审核。

`activity_id` 跨制备和各循环必须唯一；同一个 `overlap_group` 只能有一个纳入项。初装、补加和最终回收物必须使用专门字段，已标为 `is_catalyst` 的普通活动会被拒绝；同一循环的重复流名会警告，但程序无法识别所有不同名称或未标注的重复测量。填报者应避免同时录入总表电量和分项、催化剂补加及其重复清单。每项测量记录单位、来源和证据类别；未知值填写 `null`，不能填零替代。模板在 `assets/templates/cyclic_foreground.template.json`。

## 批次复验 / Batch reproduction

在 `piezocatalysis-lca-modeling/` 目录运行，选择一个尚不存在的输出目录。批次清单使用 `piezolca.foreground-batch/1`，`cases` 中每例填写 `id`、相对清单目录的 `input`、原始文件的小写十六进制 `sha256` 和 `license_note`，可选填 `mapping_scope`。ID 使用字母、数字、下划线或连字符，以字母或数字开头，忽略大小写后保持唯一。复跑使用原始清单。

Run from the Skill directory and choose a fresh output directory. Each batch entry declares an identifier, a manifest-relative input, the input file's original lowercase SHA-256, and its license note. An optional `mapping_scope` records the declared mapping context.

```sh
python -X utf8 scripts/piezolca.py batch assets/examples/synthetic-cycles/batch.json --output-dir batch-demo
```

`summary.json` 记录逐例结论、输入摘要、交付校验、纳入电量和可比性。通过的案例目录保留前景输入、报告、清单和可校验的交付；退出码 0 表示各例均完成，2 表示有个别案例失败，1 表示清单或输出目录无法使用。恒定案例为 100 mg/FU、3.00 kWh/FU，变化精确案例为 54 mg/FU、1.74 kWh/FU。变化删失案例仍可交付，未知用电为 `null`。两个不同的功能单位会出现在 `not_comparable` 的原因里。批次的 LCIA 状态为 `NOT_RUN`。

The summary records each outcome and the comparability check. Exit 0 means every case completed, 2 means one or more cases failed, and 1 means the manifest or output could not be used. The 100 mg and 54 mg cases report 3.00 and 1.74 kWh per respective functional unit. The censored case retains unknown electricity as `null`. The batch records LCIA as `NOT_RUN`.

失败记录保留清单声明的 `expected_input_sha256`。成功读取输入时还保留实际字节的 `input_sha256`，读取失败时省略该字段。/ Failed cases retain the declared `expected_input_sha256`. The `input_sha256` field records the observed bytes when the input could be read.

新批次有失败时，先写出 `batch-failures.json`，并在摘要的 `failure_records_sha256` 中保存其校验值。校验时对照独立记录和摘要，并拒绝仍有案例产物的失败记录。旧批次没有独立记录时，失败原因和实际输入摘要仅有原摘要的记录依据。/ New batches with failures retain `batch-failures.json` and bind it to the summary by `failure_records_sha256`. Verification checks both records and rejects a failed case with saved case output. Older batches retain failure reasons and observed digests in the summary alone.

失败后，先按清单核对并恢复输入，再用原清单和新的输出目录复跑。输出目录若会包含清单声明的输入，批次在写出文件前退出。/ To retry, restore the inputs matching the manifest and run the original manifest with a fresh output directory. The batch exits before writing files if the output directory would contain a declared input.

批次清单副本或结果摘要写出失败时，程序清理此次创建的产物并退出 1。单例失败时，批次仍保留其余结果和逐例记录。/ A write failure in the batch manifest copy or summary rolls back the new batch artifacts and exits with status 1. Case-level failures retain the remaining results and the per-case records.

Ctrl-C 中断退出 130。清理失败时，标准错误会同时记录原错误和未能清理的路径，残留目录视为未完成批次。/ Ctrl-C exits with status 130. If rollback fails, standard error includes the original reason and the paths that could not be removed. Treat the remaining directory as an incomplete batch.

批次在完整写出摘要后才将它就位为 `summary.json`。用 `verify-batch` 只读核对已有批次，检查清单副本的 SHA-256、逐例记录及成功案例的交付。批次目录中的输入快照须符合清单声明，清单 CSV 及其元数据须与已校验的交付副本字节一致。前景报告使用已核验的输入快照在内存中逐字段核对。/ The batch moves the complete summary into place as `summary.json`. Use `verify-batch` for a read-only check of the manifest copy's SHA-256, case records and successful case deliveries. The batch input snapshot must match the manifest, and the inventory CSV and its metadata must match the verified delivery copies byte for byte. The foreground report is checked field by field against the report derived in memory from the verified snapshot.

```sh
python3 piezocatalysis-lca-modeling/scripts/piezolca.py verify-batch /path/to/batch-output
```

摘要中的功能单位、系统边界、清单行数、用电汇总、计入清单的未知量计数、警告和可比性结论以已校验的前景报告与批次清单为依据重新核对。未知用电保留为 `null`。/ Summary functional units, system boundaries, inventory row counts, electricity totals, counts of included rows with unknown amounts, warnings and the comparability assessment are checked against the verified foreground reports and batch manifest. Unknown electricity remains `null`.

退出 0 表示批次完整。退出 2 表示批次记录完整且有已登记的失败案例。退出 1 表示无法确认完整性，报错会指出异常。强制终止可能留下暂存文件和已完成的单例。/ Exit 0 indicates a complete batch. Exit 2 indicates a complete record with reported case failures. Exit 1 reports an integrity check failure. Forced termination can leave staged files and completed individual cases.

The inventory `evidence_class` describes the underlying activity input, not an assertion that the per-functional-unit amount was measured directly. The exported amount is calculated using the functional-unit allocation and can depend on other recorded inputs. / 清单中的 `evidence_class` 描述原活动输入的证据类别，并不表示每功能单位数量为直接实测；导出数量经过功能单位分配计算，还依赖其他记录的输入。

### Recording the final catalyst destination

Set `final_recovered_destination` to `disposed`, `retained` or `unknown`. For a known route, add a `final_recovered_fate` object with `route`, `source` and `evidence_class`, for example:

```json
{
  "final_recovered_destination": "disposed",
  "final_recovered_fate": {
    "route": "Fictional incineration of collected dry catalyst residue",
    "source": "Synthetic terminal fate worksheet, row 1",
    "evidence_class": "scenario"
  }
}
```

Use a dry catalyst mass to map disposal and regenerate the paired inventory and manifest. In the `constant` case, 1 g is recovered per campaign and five campaigns provide the functional unit. The disposal line is 5 g per functional unit, equivalent to 0.005 kg in a kg-based dataset. Assign `final-recovered-catalyst` to a reviewed waste treatment mapping through the existing assignments CSV. Check the actual openLCA reference waste, input direction, mass unit, geography and route. Record every proxy's rationale and potential bias. A wet or unknown mass basis leaves this dry-basis amount unavailable. Retention makes no disposal demand or credit, and unaccounted cycle losses remain separate from the recovered mass.
