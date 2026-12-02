# PZC, PC and PPC foreground comparison / 三种催化模式前景对照

This fictional example compares piezocatalysis (PZC), photocatalysis (PC) and piezo-photocatalysis (PPC) for **100 mg of apparent aqueous removal**. It uses identical laboratory boundaries, influent, batch volume, catalyst recipe and reuse assumption. Only effluent concentration and active device power vary. The comparison covers foreground quantities and electricity. Apparent removal measures concentration change in the liquid phase. Mineralization, impact categories and environmental rankings require separate evidence.

## Reproduce / 复验

From the Skill directory with Python 3.11 or 3.12, run the following command. It writes JSON to stdout. Use a fresh file for any saved report.

```sh
python assets/examples/synthetic-mode-comparison/run_case.py
```

The runner rebuilds the fictional foreground using the existing `experimental_foreground.py` model. It reuses `scenario_comparability.py` to check context before building, including the type of functional unit. It returns the input SHA-256 values, context checks, each full foreground and the per-activity energy totals. It reports `LCIA NOT_RUN` and `independent_reproduction NOT_EVALUATED`. An optional input path can point to a modified copy of the scenario table for testing. To exercise the gate, add `"context": {"functional_unit_type": "catalyst_production"}` to the PPC row and keep the displayed functional-unit caption. The output reports the mismatch and exits 2 before calculating any case.

本例的共享设定来自[合成前景 Case A](../synthetic-foreground/case-a.json)，差异取自 [scenarios.json](scenarios.json)。设定为 1 L/轮、进水 20 mg/L、运行 60 min、干基 5 g/批、投加 1 g/轮、有效使用两轮、制备用电 2 kWh/批。所有值都是教学情景。出水与进水采用相同体积。采用连续折算轮次表示同一服务量，实际排产需另定整数批次。

## Data dictionary / 数据字典

| Input | Unit | Meaning |
|---|---|---|
| `id` | Text | PZC, PC or PPC case identifier |
| `effluent_mg_per_l` | mg/L | Fictional aqueous effluent concentration |
| `ultrasound_w` | W | Scenario mechanical-input device electricity demand |
| `light_w` | W | Scenario lamp electricity demand |
| `shared_context` | Declared fields | Common functional unit, boundary and comparison context. Database and method identifiers describe a fictional context. |
| `context` | Optional overrides | Case-level context declarations for demonstrating the compatibility gate |

Zero device power explicitly marks that device as inactive. Each active device shares the 60-minute duration. A missing measurement requires a separately identified scenario assumption. Electricity in kWh sums preparation and treatment flows per functional unit.

## Hand checks / 手算锚点

| Case | Apparent removal (mg/round) | Treatment rounds/FU | Synthesis batches/FU | Preparation (kWh/FU) | Ultrasound (kWh/FU) | Lamp (kWh/FU) | Total (kWh/FU) |
|---|---:|---:|---:|---:|---:|---:|---:|
| PZC | 10 | 10 | 1 | 2 | 1 | 0 | 3 |
| PC | 8 | 12.5 | 1.25 | 2.5 | 0 | 0.75 | 3.25 |
| PPC | 16 | 6.25 | 0.625 | 1.25 | 0.625 | 0.375 | 2.25 |

For PPC, (20 − 4) mg/L × 1 L gives 16 mg per round. A 100 mg functional unit takes 6.25 rounds. Catalyst demand is 6.25 g divided over two effective uses, or 0.625 synthesis batches at 5 g/batch. Preparation uses 1.25 kWh. Ultrasound and lighting use 0.625 and 0.375 kWh. These values are per functional unit.

An independent reviewer can record the source commit, Python version, both input digests, the context gate and the hand checks above. A saved JSON can be inspected offline. Rebuilding it recalculates foreground flows only. LCIA would require a reviewed database, mapped flows and a method before running an actual engine. Any conclusion about catalyst performance or superiority requires a real, aligned experimental comparison.

## Reproduction record / 复验记录

Use a clean unpacking of the source release. Save the normal and incompatible-context runs separately, including stdout, stderr and exit status. Copy the scenario table before applying the incompatible functional-unit declaration described above.

从干净的源码解包目录执行。正常和功能单位类型不兼容的两次运行分别留存标准输出、错误输出和退出码。负例在情景表副本上改动。

| Record / 记录项 | Expected evidence / 应附证据 |
| --- | --- |
| Source and environment / 来源与环境 | Commit or source archive SHA-256, operating system, Python version and exact commands / 提交或源码包 SHA-256、操作系统、Python 版本及命令 |
| Input identity / 输入标识 | Both digests from `input_sha256` for each run / 两次运行各自的两项输入摘要 |
| Hand check / 手算对照 | Removal, treatment rounds, preparation batches and electricity by activity and total for all three cases / 三模式去除量、处理轮次、制备批次、分项及合计用电 |
| Context and deviations / 可比性与差异 | Exit 0 for the common context, exit 2 and empty `cases` for the mismatch, plus any unexplained differences / 同口径退出 0，不兼容退出 2 且 `cases` 为空，另列未解释差异 |
| Independent review / 独立复验 | Reviewer, date and conclusion based on their own run / 独立复验者、日期及其本人运行所得结论 |
