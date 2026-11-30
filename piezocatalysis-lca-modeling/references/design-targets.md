# 能耗、产率及环境设计目标（T-1103）

`scripts/design_targets.py` 用同一个固定循环前景与 openLCA 方法反推单项物理目标。每次选择一个停止轮次和一个变化量。每个候选点重建原前景，并将每类别的绝对 LCIA 与该类别目标比较。复用[循环前景复算](cycle-lifetime.md)与[T-1101 求解器](break-even.md)。

    python3 piezocatalysis-lca-modeling/scripts/design_targets.py design-spec.json \
      --foreground cyclic-model.json --lifetime-spec lifetime-spec.json \
      --binding binding.json --workspace WORKSPACE --database NAME

`lifetime-spec.json` 只有一个观察窗内的停止点。绑定沿用 T-1102 的固定单过程结构及类别方向。设计规格为 `piezolca.design-target-spec/1`。

| 字段 | 内容 |
| --- | --- |
| `parameter.kind` / `unit` | `dry_yield` 用 g/批，`unit` 写 `g`，严格大于零。 `preparation_electricity` 用 kWh/批，`unit` 写 `kWh`，大于等于零。 |
| `parameter.activity_id` | 用电模式须指定一个以批用量记录的制备能耗活动。 |
| `parameter.domain` / `source` | 申报的两个物理域端点及情景依据。可给出 `evidence_range` 与 `evidence_source`。 |
| `check_points` | 可选的物理值列表。用估计的阈值与两侧作复算核查。端点及求解坐标的中点自动计算。 |
| `targets` | 对每一个绑定类别填写同一 FU 下的绝对 `amount`、类别 `unit` 与目标依据 `source`。方向由循环规格中的 `category_rules` 提供。 |
| `delta_tolerance` / `coordinate_tolerance` | 前者为绝对 LCIA 容差，后者核对阈值复算位置，单位为 1/g 或 kWh。 |

固定鲜催化剂与每批投入后，制备清单随干基产率倒数缩放。产率模式在 1/Y 坐标下核对仿射响应，再映回 g/批。用电模式在固定产率下只改一项制备用电，直接使用 kWh/批坐标。每条响应都核对端点、中点和已给的其它点。阈值报告保留物理值、实际复算 ID、残差及物理值较低和较高一侧的观测。

在声明的有效域内，各类别分列可接受区间、最低可接受产率或最高可接受用电。全域满足时报告该域的边界，域内不可达时目标值为空。引擎失败或仿射核对不符时保留原因，状态为待定。超出证据范围标为外推。多个类别同一参数的可行区间若无重叠，报告目标冲突；区间差低于设定的数值分辨率时保留待定。同一参数的区间交集只适用于该参数切片，产率与用电同时变化需另行建模。

退出码 0 表示域内分析完成，包括已确定不可达或冲突，2 表示复算或响应检查仍待定，1 表示输入无效。BiOCl 缺测继续采用确定性情景。
