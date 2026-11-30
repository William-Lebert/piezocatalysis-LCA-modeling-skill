# 配对绝对 LCIA 与排名（T-1005）

`scripts/paired_lcia.py` 比较两条路线在同一组配对经验抽样下的绝对 LCIA。输入为两份 [T-1003 结果](foreground-lcia.md)、各自关联的 T-1002 前景样本和一个比较设置。它核对抽样登记、计划、种子、观测声明、样本 ID、抽中行、参数及原始摘要。固定数据库及摘要、openLCA 版本、功能单位、服务、影响方法、类别 ID 和单位须兼容。两路线可以有各自的模型和产品系统。系统边界及科学可比性由比较设置的证据说明申报。

    python3 piezocatalysis-lca-modeling/scripts/paired_lcia.py \
      --lcia-a a-lcia.json --lcia-b b-lcia.json \
      --samples-a a-samples.json --samples-b b-samples.json --policy comparison.json

`comparison.json` 使用 `piezolca.paired-lcia-policy/1`。必填 `comparability_basis`，并在 `categories` 下为实际类别 UUID 分别声明以下字段。

| 字段 | 说明 |
| --- | --- |
| `unit` | 与引擎类别的参考单位一致。 |
| `direction` | `lower_is_better` 或 `higher_is_better`，以类别语义和证据确认。 |
| `tie_tolerance` | 该绝对单位下大于等于零的容差。 |
| `basis` | 方向及容差的证据或实验规则。 |

## 指标和区间

逐样本给出两路线绝对值及原单位差 \(\Delta=A-B\)。\(|\Delta|\leq\text{tie_tolerance}\) 记为平局。其余样本按已声明的方向判较优路线。直接计数 \(P(A<B)\) 和完全相等事件时，使用原始差值。同一类别中，如果两条路线在不同配对中各有胜出，则报告观察到排序反转。平局不计入反转。每个类别各自汇报，无跨类别总分。

每个事件按该类别的完整配对数计算比例及双侧 95% Wilson 得分区间。区间以固定模型下独立有放回的整行抽样为依据，各事件的区间为边际区间。仅在当前配对有效和数值完整的条件下解释；当计算失败可能与输出有关时，条件比例会有选择偏差。报告另外提供全体共同有效前景的最坏情况范围，设未完成的 LCIA 全支持或全不支持该事件。此范围是缺失结果的界，和 Wilson 抽样区间具有不同含义。[Wilson 1927](https://doi.org/10.1080/01621459.1927.10502953) · [Brown、Cai 与 DasGupta 2001](https://doi.org/10.1214/ss/1009213286)

无效前景、失败及缺失类别保留原因。缺失绝对值或差值为空。某个类别无完整配对时比例和 Wilson 区间也为空。退出码 0 表示存在共同有效前景且类别完整，2 表示有共同有效前景缺项或没有共同有效前景，1 表示输入或可比条件错误。

本轮覆盖合成、固定背景与边界下的前景抽样。背景及系统边界或结构情景变化需另外分析。BiOCl 的缺测用电和干基产量继续用确定性情景对照。
