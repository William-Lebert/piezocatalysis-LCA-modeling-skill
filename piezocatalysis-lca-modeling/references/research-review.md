# Research review / 统一科研核验

Run from the Skill directory. 在 Skill 目录运行。默认离线，输出 JSON 到标准输出。

```sh
python scripts/piezolca.py review --experiments assets/examples/synthetic-quality/synthetic-campaigns.json
```

In this synthetic example look for the missing dry yield and the effluent result below the quantification limit. Read the campaign ID, field, qualifier, limit, unit and source under `sections.experiments.non_exact`. Consult `issues` for fully absent fields and other gaps. The qualifier counts cover recorded entries only.

示例含干基产量缺测和出水浓度低于定量限的记录。按批次和字段定位原件，核对测量依据及限值。整项未填的字段还要查 `issues`。未报道时可另列有依据的确定性情景，不自动补零、赋予概率或生成置信区间。

## Saved results and optional IPC / 保存结果与可选联调

```sh
python scripts/piezolca.py review --calculation calculation.json
python scripts/piezolca.py review --experiments campaigns.json --calculation calculation.json \
  --port 8080 --foreground-mapping target-mapping.csv --flow-id "$FLOW_UUID"
```

Replace filenames, port and flow UUID with your authorized inputs. Use the original output of `openlca_readonly.py calculate`. For supplier checks the calculation must have used `--foreground-mapping`. For factors it must include `--include-total-flows`. Select either live check or both. Repeat `--flow-id` for additional flows. The command reads an existing localhost server and never requests a calculation. Confirm the active database, version, system model and applicability independently. Keep local reports private if they include licensed metadata.

将示例文件、端口和流 UUID 换为实际输入。计算文件来自 `openlca_readonly.py calculate`。供应方核验要求原计算带 `--foreground-mapping`，因子核验要求原计算带 `--include-total-flows`。两项可以单独选用，多个流重复提供 `--flow-id`。确认本机 IPC 已打开对应数据库，仅查询已有实体。报告可能包含受限元数据，请按许可保存。

Hotspots recheck signed process amounts even when a saved flag says they match. A mismatch, near-zero total or mixed signs hides percentages. Each category needs a nonblank text unit. An invalid label stays in the evidence with `unit_missing`. A factor comparison requiring that label is blocked.

热点分析按原始贡献重新求和。合计不符、总量接近零或正负贡献并存时不显示占比。类别单位须为非空白文本。无效值原样保留，计算分项标记 `unit_missing`，依赖该单位的因子比较会被阻断。单位文本有效仍需另核物理含义。

| Section / 分项 | Interpretation / 解释 |
|---|---|
| `experiments` | Independent campaign audit. No inferred link to the calculation. 实验与计算并列展示，须另核同批原件、功能单位和系统边界。 |
| `calculation` | Reconcile absolute impacts per category, relative tolerance 1e-6, absolute tolerance 0. 按类别复核贡献和，零总量须精确相抵，缺少贡献时保留未知。 |
| `providers` | Rebuild the selected connection report and compare its digest to the calculation. CSV row numbers count records including the header. 按记录号和交换键核对方向、单位、供应方和参考交换。连接摘要不符时阻断关联。摘要覆盖连接报告，不能证明每个 CSV 字段或整个数据库未变。 |
| `factors` | Check requested flows against reported categories in the current method. Follow the zero-based `check_index` into `checks`. 核对当前因子，区分未出现在清单、未找到因子、显式零和多重匹配。当前定义不能证明计算时的历史因子或方法全覆盖。 |

`piezolca.research-review/1` records SHA-256 for each file read. Exit 0 means a report was generated, including any review items. Exit 2 with JSON indicates a blocked section. Keep independent findings. Invalid invocation can produce stderr only. Unrequested checks remain `NOT_EVALUATED`. A section-level `PASS` applies only to that check. No aggregate score or scientific approval is issued.

逐文件 SHA-256 对应实际读取的原始字节。退出 0 仍须核对待审事项。退出 2 且有 JSON 时查看 `BLOCKED` 分项的原因和建议，保留其他分项。命令参数错误时可能只有标准错误。未请求的项目保持 `NOT_EVALUATED`。总报告仅为 `REVIEW_REQUIRED` 或 `BLOCKED`，不替代签审。
