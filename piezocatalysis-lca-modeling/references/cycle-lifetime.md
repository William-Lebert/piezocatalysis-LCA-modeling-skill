# 催化剂寿命与循环优化（T-1102）

`scripts/cycle_lifetime.py` 比较同一表观去除功能单位下的多个停止轮次。它用现有 [循环前景构建和服务核对](calculation-and-qa.md) 重建每个候选前缀，再用[固定参数化 openLCA 绑定](foreground-lcia.md)逐点复算。绑定限单过程、固定方法和带完整表征因子的模型。报告状态保存各点条件、实际清单、绝对 LCIA 及结果 ID。

    python3 piezocatalysis-lca-modeling/scripts/cycle_lifetime.py lifetime-spec.json \
      --foreground cyclic-model.json --binding binding.json \
      --workspace WORKSPACE --database NAME

输入规格为 `piezolca.cycle-lifetime-spec/1`。前景文件含按实际或申报顺序排列的循环，准备活动、补充、装载、回收、进出水观测和各轮活动均沿用原结构。再生消耗放在实际执行它的轮次。每个停止点从第一轮重新按累计表观去除缩放。

| 字段 | 内容 |
| --- | --- |
| `lifetime` | `kind` 为 `finite` 或 `right_censored`，同时提供 `observed_cycles`、`source` 和 `evidence_class`。有限寿命是声明的最大有效轮次；右删失表示最后一个观测点没有给出寿命终止。 |
| `criterion` | 每轮最低表观去除量 `value`、质量 `unit`、`source`、`evidence_class`。须大于零。 |
| `stops` | 拟比较的轮次数及各停点自己的 `terminal`，含 `destination`（`disposed` 或 `retained`）、`route`、`source` 和 `evidence_class`。留存按原构建器无抵扣规则。 |
| `loss_fate` | 仅在干基未回收质量有依据被完全收集并送处置时，声明其 `destination` 为 `disposed`，并填写 `route`、`source` 和 `evidence_class`。假设标为 `scenario`。 |
| `groups` | 以引擎活动 ID 为键，组内列出 `activity_ids` 和可合并依据 `source`。仅合并同单位、方向且同等表征的项。处置组另填 `fate_route`，与申报处置路线一致。末端干料的成员 ID 为 `final-recovered-catalyst`，已收集损失为 `collected-dry-catalyst-loss`。 |
| `category_rules` | 每个引擎类别 UUID 的 `unit`、`direction`、`tie_tolerance` 和 `source`。方向为 `lower_is_better` 或 `higher_is_better`。绝对并列容差按该类别单位声明。 |

运行前核对每轮装载是否等于上一轮回收与本轮补充之和，终点核对初装加总补充等于末端回收和累计未回收。每个终点的末端量单算，逐轮回收量仅表示轮间循环。未回收的流向需补充证据或注明情景假设。已声明的收集处置分开进入清单，避免和末端剩余重复计入。发生再生或新增运营负担时应将其列入原活动。空组的结构性零仅表示该次停止没有发生相应活动。

前景服务以区间下界和上界评估。删失区间跨过标准时保留待定，确定通过但仍缺精确去除量时保留区间、跳过需要精确缩放的 LCIA。缺少循环数据、流向、数值或有效计算的点保留原原因。退出码 0 表示已得到结果且无未解决的候选，2 表示有不可用候选或无有效计算，1 表示请求无效。

分别报告观测窗口和含已声明后续情景两组的**条件最优**，仅比较给定且成功复算的停止点。超出最后观测轮次的点标为 `scenario_beyond_observation`，声明有限寿命以外的点标为不合格。报告各类别与并列点。观察窗口内的末端路线仍可能是假设；目前分析范围为给定有限网格与终点处理，寿命分布和背景不确定性未纳入。BiOCl 缺测仍使用确定性情景。
