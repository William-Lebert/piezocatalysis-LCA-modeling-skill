# 有限输入分布的全局敏感性（T-1004）

`scripts/global_sensitivity.py` 分析同一功能单位、数据库与影响方法下的绝对响应，每个影响类别单独计算。保留现有局部分析入口，按证据选择方法。

| 分析 | 入口 | 适用条件 |
| --- | --- | --- |
| 单变量局部变化 | `parameter_sensitivity.py` | 用 openLCA 在指定基线分别重算单个参数的改动。 |
| 已知贡献的单变量变化 | `sensitivity_report.py` | 按有证据的加和或替换关系，在基线附近对比绝对结果。 |
| 有限独立输入 | `global_sensitivity.py` 的 `independent` 设计 | 所有输入组合都有响应，联合权重精确分解为各输入的边际权重。输出一阶和总效应 Sobol 指数，两者之差反映涉及该输入的交互。 |
| 有限相关或配对输入 | `global_sensitivity.py` 的 `paired` 设计或 T-1003 输出 | 保留联合行和权重，输出按条件方差分摊的 Shapley 效应。相关输入可分享响应信息。 |

统一使用 \(v(S)=\operatorname{Var}(\operatorname{E}[Y\mid X_S])/\operatorname{Var}(Y)\)。独立设计的一阶和总效应分别取 \(v(\{i\})\) 和 \(1-v(-i)\)。联合输入的 Shapley 效应为各输入加入不同子集时新增解释方差的加权平均。恒定响应的归一化指标为空。输出标记固定量以及观测范围中一一对应的输入对。这样的并列份额表示共同变化下的方差分摊，单个参数的因果作用仍需独立证据。[Owen 2014](https://doi.org/10.1137/130936233) · [Song 等 2016](https://doi.org/10.1137/15M1048070)

## 已声明的有限设计

从仓库根目录运行下面的相关合成例。

    skill=piezocatalysis-lca-modeling
    python3 "$skill/scripts/global_sensitivity.py" \
      "$skill/assets/examples/synthetic-uncertainty/global-paired-demo.json"

输入为 `piezolca.global-sensitivity-design/1`，声明 `source`、响应 `scope`、`input_law`、参数名和类别单位。每个 `support` 行列出完整的数值参数、绝对结果和正整数相对权重。最多六个参数。固定同一输入点必须有相同的响应。独立设计若缺组合或权重不分解即停止。合成例中同号概率为 0.75，模型为 Y = X，X 和 Z 的 Shapley 效应分别为 0.875 和 0.125。有限完整枚举是在声明分布下的精确量，抽样置信区间留空。

## T-1003 已复算的配对样本

    python3 "$skill/scripts/global_sensitivity.py" lcia.json \
      --foreground-samples foreground-samples.json --condition-on-valid

`foreground-samples.json` 必须为这份 T-1003 结果绑定的原始 T-1002 抽样报告。入口核对原始摘要、种子、样本编号、行号、参数、功能单位和影响类别单位；未解决的计算失败会拒绝分析，需先复算。提供 `--condition-on-valid` 才可排除物理无效的前景。原因和样本 ID 随报告保留。退出码 0 表示生成报告，1 表示输入或假设未通过。

以原抽样中成功的完整联合行为单位做 1000 次有放回重抽，固定种子 17。每个类别报告有效重抽次数和 95% 百分位区间，至少 950 次非零方差才给区间。区间描述当前观察到的支持域内、条件于前景有效的抽样波动。它不包含实验测量、背景、结构情景或未观察到的状态。对于共线输入，重复抽样可能总给相同份额；这反映支持域结构，不能给出独立参数效应的实验置信区间。[Efron 1979](https://doi.org/10.1214/aos/1176344552)

只有确定性情景的 BiOCl 缺测参数继续用逐情景比较。有限设计需具备已声明且可追溯的概率或权重来源。
