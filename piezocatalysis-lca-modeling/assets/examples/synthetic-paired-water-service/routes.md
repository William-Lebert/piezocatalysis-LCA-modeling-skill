# One PC/PPC study, five requests / 同一组处理水记录，五种问法

A13 合成案例。两侧都要求四环素浓度不高于 3 mg/L，观测窗为 130 min。边界从反应开始到分离结束。只核查指定问题。
These fictional records use a common tetracycline threshold and time window. Preparation electricity and life-cycle impacts remain unevaluated.

## Replay / 复跑

把[清单](paired-batch.json)、[PC](paired-batch-pc.json)、[PPC](paired-batch-ppc.json)、[基点规格](screen-base.json)和[范围规格](screen.json)按原名复制到空目录。表内每条命令前加 `python3 -B /path/to/scripts/piezolca.py`，替换成已核准的实际路径。用 G38 准备一次合成结果。其余行分别读取已有 `paired-results`，不串行执行五个请求。

Copy the five linked inputs unchanged to a fresh directory. Prefix each command with the approved Python interpreter and Skill entry point. For this exercise only, use G38 once to prepare a saved batch. In a real verification request, ask for the existing files if absent. Never regenerate them to make the check pass.

| ID | 中文 | English | CLI arguments in order / 参数顺序 | Cite from final JSON / 引用字段 |
| --- | --- | --- | --- | --- |
| G37 | 帮我看还缺哪些记录。 | Check my evidence gaps. | `verify-batch paired-results --evidence` | `summary.cases` · `summary.comparability.pairs` |
| G38 | 只算这两批水的运行前景。 | Calculate foreground flows only. | `preflight-batch paired-batch.json` → `batch paired-batch.json --output-dir paired-results` → `verify-batch paired-results --evidence` | `summary.cases` · `summary.lcia_status` |
| G39 | 同一出水要求下哪个更省电？ | Compare electricity per qualifying cubic metre. | `screen-pair paired-results --spec screen-base.json` | `source.pair_id` · `checks.criterion_mg_per_l` · `baseline.direction` · `baseline.ppc_minus_pc_kwh_per_m3` · `claims` |
| G40 | 多少水量会让结论反过来？ | Find the break-even volume. | `screen-pair paired-results --spec screen.json` | `screen.status` · `screen.break_even` · `screen.continuous_reversal` · `claims` |
| G41 | 复核交付包，别重新算。 | Verify the delivery without rerunning the study. | `verify-delivery paired-results/PPC/delivery` | `status` · `verified_files` |

**Evidence / 证据**　按 `pair-1` 和案例 ID 取值。`summary.cases` 中分别查 `PC` 和 `PPC`，下文的 `route` 属于对应案例。筛查时用 `source.pc`、`source.ppc` 回查运行号 `SYN-PC-01`、`SYN-PPC-01` 和输入摘要。两种语言共用同一份结果和引用。Match by ID, not array position. Use the [routing rules](../../../references/task-routing.md#paired-water-service) before quoting a value.

### G37 · Evidence gaps / 查缺

- 两路均记录了终端样品、合格净量和运行用电。制备用电未核算，两份交付仍待审查。Both routes document terminal quality, qualifying net volume and operating electricity. Preparation electricity remains unevaluated and both deliveries require review. Check `route.water_batches`, `route.operating_metering_status`, `route.preparation_electricity_kwh_per_m3` and `delivery_status`.
- 缺分离后终端样品时，先补取样与质控记录。保留已知 1.00 kWh，合格量未知。If PPC lacks the terminal sample, check its collection and quality records. Retain the meter reading. Cite `terminal_reason=terminal_quality_undetermined` and the pair's `not_evaluated` status.
- 仅有清单时只做 `preflight-batch paired-batch.json`。With inputs alone cite `cases` and `failure_count`. Matching bytes cannot establish service eligibility.

### G38 · Operating foreground / 运行前景

- PC 为 1.20 kWh / 1.00 m³ = 1.20 kWh/m³。PPC 为 1.00 kWh / 0.80 m³ = 1.25 kWh/m³。制备未计，LCIA 未运行。For each route divide `route.operating_electricity_kwh` by `route.qualifying_water_m3`. Check `route.operating_electricity_kwh_per_m3`. Preparation is excluded here and LCIA is `NOT_RUN`.
- 缺 PPC 文件时，预检退出 2。引用 `cases` 中 PPC 的 `reason`，不创建结果目录。If the PPC file is missing, stop at preflight. Restore the original bytes and repeat preflight before building in a fresh directory.

### G39 · Same service / 同等服务

- 在上述合成条件下，PC 每立方米合格水少用 0.05 kWh。The synthetic operating difference, PPC minus PC, is +0.05 kWh/m³. PC uses less per qualifying cubic metre despite its higher total. Cite the two totals and volumes in `baseline.pc` and `baseline.ppc`. 仅限运行用电，不代表实测节能或环境优势。Neither measured savings nor environmental superiority follows.
- 若 PC 要求 3 mg/L、PPC 要求 2 mg/L，报告 `not_comparable` 并列出冲突，不报差值或持平点。Different thresholds block comparison. Cite `issues` and the two criteria. Withhold the difference and break-even point even on exit 0.

### G40 · Reversal / 反转

- 固定 PPC 总电量 1.00 kWh，持平净量为 1.00 / 1.20 = 5/6 m³，约 0.8333 m³。按未舍入的持平点判断，0.80 m³ 时 PPC 强度较高，0.85 m³ 时较低。The assumed 0.78–0.86 m³ range at 1.00 kWh spans the 5/6 m³ threshold. PPC uses less per qualifying m³ above it. Treat absolute differences up to 10⁻¹² kWh/m³ as numerical ties. Check `screen.break_even.at_baseline_electricity` and `screen.domain.source`. 现场可行性仍待验证。On-site feasibility remains unverified.
- 未给范围时用基点规格，只报解析条件。范围无来源时也不评价稳健性。Without a range, `screen.status=not_requested`. With unsupported bounds, `screen.reason=domain_source_unverified`. Neither establishes robustness or probability. 离散组合不插值。Keep [paired points](screen-points.json) intact.

### G41 · Delivery only / 只复核

- PPC 单例交付的 5 个文件摘要相符，仍待人工审查。Five PPC files match their expected hashes. Check `hashes_match` and `delivery-manifest.json` for the retained `review_required` status. This says nothing about the whole batch or scientific approval.
- 若 `artifacts/inventory.csv` 被不同字节替换，退出 1，保留错误，不覆盖交付。If the inventory differs, cite stderr and stop. For a request about the whole batch instead, use `verify-batch paired-results`. Rebuilding check values internally creates no new study.

**Defect replay / 缺陷复验**　只在一次性副本中操作。缺文件和交付损坏按原摘要拒绝。模拟另一份有效输入时，先删去 PPC 的 `terminal_deliveries[0].sample`，或单独把 `service.criterion.value` 改为 2。分别以新原件摘要建新清单，更新规格的清单摘要后另建批次。Never rebind a damaged delivery. For a new synthetic input only, hash the new bytes, create a separate bound manifest and specification, and prepare its own result before the read-only request.
