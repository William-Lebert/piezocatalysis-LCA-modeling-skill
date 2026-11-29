# 参数登记和分布校验（T-1001）

用现有 `uncertainty_readiness.py` 校验 `piezolca.parameter-register/1`。登记将模型量、确定性情景和概率依据放在可追溯的记录中。程序核对契约并报告缺项。概率拟合、随机抽样和 LCI／LCIA 传播留待后续任务。

## 使用

在仓库根目录运行合成案例。模型沿用现有前景参数记录，情景沿用现有单项设置字段。

    python3 piezocatalysis-lca-modeling/scripts/uncertainty_readiness.py \
      piezocatalysis-lca-modeling/assets/examples/synthetic-uncertainty/register-demo.json \
      --model piezocatalysis-lca-modeling/assets/examples/synthetic-treatment/parameters.json \
      --scenarios piezocatalysis-lca-modeling/assets/examples/synthetic-uncertainty/settings-demo.json

`--model` 指向现有 JSON 量表或模型，`--scenarios` 可选。报告包括输入 SHA-256、原模型量、转换后的数值、来源、支持域、删失、适用范围、未表示项和可继续检查的确定性设置。退出码 `0` 表示声明通过并可供方法审查，`2` 表示有可报告的证据缺项，`1` 表示输入无效。示例刻意保留未表示的背景与实测缺项，返回 `2`。老版无版本清单可继续用原命令检查。

## 缺测时继续计算

搭建合成案例时，可用已标明依据的估算值补足前景输入。把这些量标为 `scenario`，保留原缺项和估算来源。替换为实际数据时同步更新数值、单位、来源和证据类别。BiOCl 一类有明确额定条件或既定设置的案例可以沿用确定性情景。

上面的合成命令用 `settings-demo.json` 中的 1250 mg 作替代投加量。校验报告将其转换为 1.25 g。将该值及来源写入 `parameters.json` 的本地副本中的 `catalyst_dose_g`，再按[合成前景示例](../assets/examples/synthetic-treatment/README.md)运行清单缩放。手算为 10 次处理与 1.25 批制备每功能单位，制备用电为 2.5 kWh/FU。登记退出码 2 时，已通过校验的 `scenario_settings` 仍可作为确定性输入，另保留 `issues` 供后续审查。

## 登记字段

- `parameter_id` 是唯一的参数名。`bindings` 是到现有量对象的 JSON 指针，可指向 `/systems/0/foreground_inventory/0` 或前景输入的 `/dry_yield`。目标量有 `value`、`unit`、`source` 和 `evidence_class`。共享变量由同一 ID 绑定多处，标称值转换后应一致。每个模型量只接受一个登记。
- `unit` 使用明确量纲。沿用前景量和证据链的质量、体积、能耗、浓度、功率及时间换算。另支持 `uses`、`1`、`fraction` 与 `%`。逐批、每次或每功能单位的计量基准写入 `applicability`。软件保留计量基准，单位换算覆盖量纲和比例因子。
- `source`、`evidence_class`、`applicability` 和分布的 `basis` 记录依据。来源应能定位到表、记录、文献或假设说明。空值、占位符及明确的未知来源视为缺少声明。
- `support` 用登记单位下的 `minimum`、`maximum` 表示，`null` 用于无穷端点。常规端点闭合。有效模型量和确定性设置须落在支持域内。
- `censoring` 可为 `none`、`below_lod`、`below_loq`、`missing` 或 `unknown`。检出限或定量限使用登记单位的正值 `detection_limit`，并声明 `censoring_treatment`。未给出的模型量保持为空，报告标明缺测或删失。
- `uncertainty_kind` 区分 `parameter_uncertainty`、`variability`、`structural_scenario`、`database_uncertainty` 和 `measurement_error`。`unrepresented_uncertainty` 使用该类别及具体原因。`coverage` 沿用准备度已有检查项。

## 分布

| 类型 | 必需信息 | 验证 |
| --- | --- | --- |
| `fixed` | `value` 与 `basis` | 值有限、在支持域内，与已给出的绑定标称值一致。作为条件固定值使用。 |
| `scenario` | `basis` | 以支持域内的确定性设置表达假设。 |
| `unknown` | 可选 `basis` | 报告该不确定性尚未表示。 |
| `empirical` | `samples`、`sample_count` 与 `basis` | 至少两个不同的有限观测，计数一致，均在有限支持域内。各观测等权解释需符合来源。 |
| `lognormal` | 原单位 `median`、自然对数尺度 `log_sd` 与 `basis` | 两者均为正，支持域为严格正值且上端无界。 |

概率类型要求有实测或文献报告的未删失证据。实测声明至少需要两个重复。结构情景继续按选定的输入设置处理。新的截断分布、删失拟合和经验联合抽样属于后续契约扩展。

`--scenarios` 读取含 `scenarios` 的文档。每条设置使用现有的 `id`、`name`、`context_id`、`value`、`unit`、`source` 和 `evidence_class`，并可附带 `minimum` 与 `maximum`。`name` 对应登记 ID，局部模型的 `context_id` 一般为 `null`。场景设置不接受概率或权重字段。

## 共享与相关性

`dependencies` 沿用成对的 `parameters`、`relation` 和 `basis`。独立性需显式声明依据，缺失或未知关系进入报告。`correlation_groups` 可为一组概率参数给出 `id`、有序 `parameters`、`matrix`、`source`、`basis` 和 `applicability`。程序检查矩阵维度、系数、对称、单位对角线与半正定性，并核对与同一对的声明是否冲突。相关矩阵只描述登记证据，采样层还需要选择适用的联合模型。未形成联合表示的关系仍作为缺项。共用一个观测量的多处输入使用共享绑定。

背景字段检查只反映可见数据。程序将缺测、适用范围和未表示项交给方法审查，科研置信区间需独立的数据和推断依据。
