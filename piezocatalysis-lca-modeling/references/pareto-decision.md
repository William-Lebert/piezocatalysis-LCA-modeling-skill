# 多目标筛选与成本／前瞻情景（T-1105）

`pareto_decision.py` 读入同一批[工程情景实际复算](engineering-scale.md)。它核对源报告 SHA-256、有效前景摘要、案例及计算结果 ID、单位、功能单位与边界。电网与基准不一致、缺少绝对 LCIA、或越出共同比较边界的候选保留原状态或原因。适用范围为同一固定库、系统及影响方法。

    python3 piezocatalysis-lca-modeling/scripts/pareto_decision.py decision-spec.json \
      --engineering-report engineering-report.json > decision-report.json

输入规格 `piezolca.pareto-spec/1` 含 `engineering_report_sha256`、`functional_unit`、`system_boundary` 和 `objectives`。每个目标单列 `id`、`kind`、`unit`、`direction`（`minimize` 或 `maximize`）及 `direction_source`。至少两个目标，其中至少一个 `lcia` 目标需要匹配引擎 `category_id` 与参考单位。

| 可选目标 | 同一口径和来源 |
| --- | --- |
| `cost` | `basis` 给出币种 `currency`、`price_year`、`discount_rate`、带值和单位的 `scale` 及 `source`。成本单位写为相应币种/FU。 |
| `prospective` | `basis` 给出 `horizon_year`、`technology`、`electricity_source` 及 `source`。前瞻数值标为 `scenario`。 |

`supplemental_values` 按案例 ID 和目标 ID 提供已有的绝对 `amount`、`unit`、`basis`、`functional_unit`、`system_boundary`、`source` 和 `evidence_class`。各值沿用同一目标口径。缺失来源、数值、单位或口径的目标在相应视图保留原因。情景假设单列。

各视图独立比较所选指标全部有效的案例。每个候选在所有选定指标都不差且至少一项严格更好时支配另一候选。按提交的数值精度判断并列。双方各有严格优势则记录权衡及其类别。非支配只针对该视图实际可比较的候选。并列保留原方案及数值。

报告先给环境指标，再分别给纳入有来源成本和前瞻情景的条件视图。原指标保持各自的数值和单位，算法无加权总分。输入是已给出的成本和前瞻值，应用范围为比较与追溯；真实 TEA、折现求值、币种年换算和未来电网复算另行完成。BiOCl 缺测仍采用确定性情景。

退出码 0 表示各视图全部可比较，2 表示部分或全部候选有缺项且原因已输出，1 表示规格、来源链接或可比性信息无效。

## LCIA 目标筛查

在原规格中可选填 `lcia_targets`。键为已声明的 LCIA 目标 ID，值含同一功能单位下的绝对 `amount`、匹配的 `unit` 和阈值依据 `source`。方向沿用该目标的 `direction`。例如 `climate` 已声明为 `minimize` 时，以下设定筛查小于或等于 2 的结果。示例阈值为演示设定。

```json
{
  "lcia_targets": {
    "climate": {"amount": 2, "unit": "kg CO2 eq", "source": "Fictional design assumption"}
  }
}
```

`lcia_target_screen` 逐类别保留比较符、阈值、绝对结果和结果 ID。最小化用 `<=`，最大化用 `>=`，按提交精度包含等号。所有已声明目标均达标时，方案为 `meets_targets`。任一已知目标超限时为 `outside_targets`。其余有缺项的方案为 `unresolved`，逐类别保留原原因。各状态计数反映已提交的确定性方案。原 Pareto 视图、退出码和旧规格输出继续适用。
