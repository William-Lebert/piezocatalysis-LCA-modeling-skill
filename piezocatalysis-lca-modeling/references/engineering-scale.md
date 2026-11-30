# 实验室至中试／工程放大（T-1104）

`engineering_scenarios.py` 在原工程情景规格中支持可选的 `scale_up`。模板仍由每个情景的 `input` 指定，原文件只读。为情景声明 `stage`（`laboratory`、`pilot` 或 `engineering`）、`reactor`、`source` 与 `bindings`。参数沿用 `name`、`value`、`unit`、`category`、`basis`、`source` 及可选 `measured_range`。名义容量、热交换、传质和能源结构都可以作为输入声明，是否改动前景取决于是否有支持的显式绑定。

| 操作 | 规则 |
| --- | --- |
| `quantity` | 写入 `target` 指定的已有数量对象，取 `parameter` 名对应的值，按已有单位规则换算。可用于干基批产量、制备投入、清洗水与废水、再生用电。 |
| `power_from_density` | 显式取 `density`（W/L 或 kW/m3）与 `working_volume`（体积量），将 (P=\rho_P V) 写入已有循环活动的 `power`。时长继续使用模型原值。 |
| 无绑定 | 沿用模板数量。没有参与绑定的参数保留来源，作为设计声明。 |

每项绑定填写 `source`。允许目标为 `/dry_yield`、制备活动的 `quantity`、循环活动的 `quantity`、`power` 和 `duration`。处理功能单位、实验去除数据及边界通过各自来源输入，不由放大关系推定。旧 `input_pointer` 用于核对预填写的数量，同一参数不能同时由新绑定写入。工作体积由显式输入决定，名义容器大小不代替工作体积。洗水和废水分别声明。

超出观测范围的参数和由其派生的数量标为 `scenario`。原 `basis` 继续保留，范围内的实验数据声明和由其换算的量分别可标为测量或计算。有效前景和绑定前后保存在报告的 `scale_up`，材料化后的 SHA-256 取键排序、UTF-8、紧凑分隔、无尾随换行的 JSON 字节。无绑定改写时沿用原输入文件 SHA-256。量纲关系 (P=\rho_P V) 仅适用于已申报工作点，项目不会据其推定传质、催化效率、产率或其他放大规律。

## 固定模型真实复算

在指定单一停止点和全部已映射前景活动的情况下，使用已有[循环复算规格](cycle-lifetime.md)及[本机 openLCA 绑定](foreground-lcia.md)。

    python3 piezocatalysis-lca-modeling/scripts/engineering_scenarios.py engineering-spec.json \
      --output-dir RESULT --openlca-binding binding.json --lifetime-spec lifetime.json \
      --workspace WORKSPACE --database NAME

同一批复算使用固定产品系统、功能单位、边界、同一影响方法及固定电力映射。换电网、FU 或边界与基准不符的情景保留待单独复算理由。所有可计算点需覆盖完整前景周期与固定末端去向。输出保留分组清单、绝对影响、结果 ID 和同类别差值。有些情景无法计算时仍写报告，退出码为 2，原命令及完整复算退出码为 0。该入口用合成单过程验收，真实工程和背景模型仍需单独审查。BiOCl 缺测继续按确定性情景。
