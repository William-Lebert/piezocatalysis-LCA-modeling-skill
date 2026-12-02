# 前景联合样本的 LCIA 复算（T-1003）

`scripts/foreground_lcia.py` 读取 [T-1002 前景样本](foreground-sampling.md)，使用 macOS openLCA 2.7.0 的本机 IPC 对每个有效样本提交一次计算。整批固定产品系统、数据库、功能单位和影响方法。共享及相关输入沿用同一个抽样记录，输出保留样本 ID、行号、种子、输入摘要、数据库摘要和绝对 LCIA。

| 后端 | 当前支持范围 |
| --- | --- |
| 逐样本 openLCA 复算 | 已验证单过程、无分配、无上游链接的参数化模型。仅传播配对前景量。 |
| 固定线性响应模型 | 本轮使用独立手算验证引擎。两套合成表征因子仅用于复验。 |
| openLCA 原生 Monte Carlo | 未验证。 |

合成系统的一个参考产品单位对应 100 mg 表观污染物去除。九项有量纲的前景活动映射到九条虚构的基本输出流，由过程参数直接赋值。源前景的活动方向仍用于校验。绑定文件定义 `system_id`、`process_id`、`unit_id`、`flow_property_id`、`method_id`、服务与功能单位，以及活动 ID 对应的参数、流 UUID、原单位和方向。计算前核对产品系统引用、过程参数和每个类别所需的表征因子。计算后核对实际清单量与影响类别及单位。启动和结果释放沿用[现有本机 IPC](openlca-workflow.md)。

## 运行和复验

先按 [T-1002 说明](foreground-sampling.md) 生成 `foreground-samples.json`。在已安装 openLCA 2.7.0 的 Mac 上，从仓库根目录用一个尚不存在的输出目录运行合成验收。

    python3 tests/integration_foreground_lcia.py foreground-samples.json --output engine-acceptance

脚本生成隔离的合成工作区、两个方法绑定、逐项 LCIA 对照和失败证据。对已核对且处于关闭状态的合成数据库，可使用候选入口。

    python3 piezocatalysis-lca-modeling/scripts/foreground_lcia.py foreground-samples.json \
      --binding engine-acceptance/binding.json --workspace engine-acceptance/workspace \
      --database synthetic_joint > lcia.json

退出码 0 表示所有样本均成功复算，2 表示报告已生成并含无效前景或计算失败，1 表示请求或运行环境无法完成整批报告。无效前景保留上游原因。失败记录包含阶段和原因，LCIA 字段仅在该样本结果通过核对后写入。缺表征因子时复算预检失败，超时使用既有清理逻辑。

配对 LCIA 和全局敏感性使用同一个样本台账校验。如果成功样本提供了 `result_id`，则该 ID 必须为非空字符串，且在本份结果中只对应一个样本。发现冲突时，诊断会列出两个样本编号。省略该字段的历史输入仍可读取。

## 结果解释

合成验收固定种子 37、120 次尝试及停止点，以绝对容差 1e−12 或相对容差 1e−10 对照每项实际 LCIA。已知离散支持域用于核对样本频数加权平均，另报告成功样本前半段和全段的均值供诊断。该固定验收规模仅用于确定性极限及手算一致性检查。不同测量证据、方法或分布须另定样本量及收敛判据。

汇总的 2.5%、50%、97.5% 分位数仅基于成功样本。报告同时给出尝试数、无效前景数、失败数和成功数，以便判断条件统计在何种范围有效。背景不确定性未表示。缺测 BiOCl 水热用电和干基产量仍按确定性设置对照。
