# 单参数环境盈亏平衡（T-1101）

`scripts/break_even.py` 计算同一功能单位和影响类别下的绝对差 \(\Delta(x)=I_{\mathrm{candidate}}(x)-I_{\mathrm{reference}}\)。它复用既有情景可比性检查。指定类别方向后，报告哪些已复算条件下候选较优、较差或在容差内等值。

## 运行

先用 [单参数复算](openlca-workflow.md) 中的 `parameter_sensitivity.py` 计算固定参照和候选点。用 `reference_case` 选参照及 `candidate_cases` 选实际复算点。参照可以是原模型基线或另一个固定情景。选择待验证的参数值时，另提交一个候选情景，保留独立的结果 ID。

    python3 piezocatalysis-lca-modeling/scripts/break_even.py threshold-spec.json \
      --openlca-report oat.json

输入为 `piezolca.break-even-spec/1`。提供两个 `cases` 声明，字段沿用 [情景比较](calculation-and-qa.md) 的可比性检查。功能单位、方法和数据库等声明须相同。OAT 模式还核对实际报告中的系统、功能单位数值及 UUID、方法 UUID、类别及单位和参数覆盖。参数单位以原 OAT 运行声明为准。

| 字段 | 内容 |
| --- | --- |
| `parameter` | `name`、`unit`、OAT 的 `context_id`（全局参数用 null）、`domain` 两个端点及 `domain_source`。可提供 `evidence_range` 和 `evidence_source`。 |
| `category` | `id`、`unit`、`direction`（`lower_is_better` 或 `higher_is_better`）、`direction_source`。 |
| `analysis` | `kind` 为 `piecewise_affine` 或 `discrete_integer`，以及 `delta_tolerance`。连续方案另需 `knots`、`shape_source` 和 `parameter_tolerance`。 |
| 声明绝对结果 | 没有 `--openlca-report` 时用 `reference_amount`、`result_source` 和 `evaluations`。每点给 `value` 与 `status`。成功点给 `amount`，失败点给 `reason`。 |

## 有效域与核对

连续方案依赖机制或其他证据证明每段仿射。结点覆盖全域，每段需有两端及算术中点，段内所有提供的观测值须用绝对 LCIA 容差与弦线核对。若任一检查不满足，报告计算未完成、保留失败或缺项依据。通过的数值检查只验证已提供的点，形状证据仍决定连续域结论的适用性。分段求解容差内等值点、异号交点、多个交点及等值段。可分别复算估计位置与两侧，报告保留残差、两侧绝对量和真实计算 ID。中点按 `lo + (hi - lo)/2` 计算，规格中的点坐标应一致。

整数循环方案评估整个声明网格，各点以固定参照比较。相邻整数改变优劣时，报告切换区间。如两个整数均未达到绝对差容差，则该切换不产生一个可执行的整数等值点。

有效域和有证据的范围分别声明。超出证据范围的点、区间或全域结论标出 `extrapolation`。证据范围缺省则标为未知。退出码 0 为已在声明范围完成分析，2 为缺点、失败或形状检查未通过，1 为规格或可比性错误。BiOCl 缺测继续采用有来源的确定性情景。
