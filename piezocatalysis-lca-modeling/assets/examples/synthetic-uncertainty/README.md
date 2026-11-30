# 不确定性准备检查与合成联合抽样

T-1002 的 [前景抽样示例](../../../references/foreground-sampling.md) 复用相邻逐循环案例。三条虚构配对记录可逐项手算，其中一条故意触发质量检查。

T-1001 的[参数登记和分布校验](../../../references/parameter-register.md)可绑定现有模型量，检查有依据的分布和相关性，并保留缺测场景为确定性设置。本目录的 register-demo.json 和 settings-demo.json 使用相邻 synthetic-treatment 示例的前景量。

```sh
python3 piezocatalysis-lca-modeling/scripts/uncertainty_readiness.py \
  piezocatalysis-lca-modeling/assets/examples/synthetic-uncertainty/readiness-demo.json
python3 piezocatalysis-lca-modeling/scripts/synthetic_joint_uncertainty.py \
  piezocatalysis-lca-modeling/assets/examples/synthetic-uncertainty/joint-demo.json
```

第一个命令使用原版无版本清单整理参数单位、证据、来源、地域、时间、重复数、检测限、分布及变量关系声明；缺项返回退出码 2。模板在 `assets/templates/uncertainty_readiness.template.json`。`background_uncertainty_reviewed` 表示已检查，`background_uncertainty_represented` 表示所定义的分析范围内背景不确定性已被模型表示，不能互相代替。边界或方法未检查应保留为 false。固定参数要有依据，报告会标识其未参与不确定性传播。检查通过只代表声明字段齐全供方法复核，程序不评判分布参数是否有效、不自动识别所有相关变量，也不证明数据充分。

第二个命令仅接受 `purpose: synthetic_validation_only`，以明确列出的有限联合状态做演示，整组抽取参数及其预先给定响应。示例的两个虚构状态是 `(power, duration) = (1, 2)` 与 `(2, 1)`，各占 0.5；响应 `power * duration + power` 分别为 3 和 4，因此总体解析均值 3.5、总体标准差 0.5。种子 37、10,000 次抽样，结果记录样本均值、样本标准差、状态次数、分位数、前半段均值、输入哈希和 Python 版本。前半段与全部结果相近只是诊断，不是收敛证明。分位数是所假定模型输出分布的分位数，不是实验置信区间。

这不是 openLCA 原生蒙特卡洛功能，也不是给真实实验推断概率的通用抽样器。参数、概率和响应都是合成演示；应先以实测重复、校准、文献和相关性证据为依据，分别处理情景、测量误差、背景、模型结构及方法不确定性。若变量有共同来源或质量平衡约束，应显式定义联合分布，不能为了简便默认独立。当前本项目只读 guard 未开放 `result/simulate` 和 `result/simulate/next`；[openLCA 官方 IPC 说明](https://greendelta.github.io/openLCA-ApiDoc/results/simulate.html)介绍原生模拟的调用机制，但本示例没有调用该接口或证明原生模拟的随机种子可控性。

T-1004 的 [全局敏感性示例](../../../references/global-sensitivity.md) 使用四个可枚举的相关输入点，核对联合 Shapley 份额和独立方法的适用边界。
