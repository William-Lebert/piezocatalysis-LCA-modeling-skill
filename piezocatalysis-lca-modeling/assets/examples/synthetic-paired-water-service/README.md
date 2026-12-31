# PC and PPC paired fixture for A6–A7 / PC 与 PPC 配对合成验收案例

[Observations](observations.json) and [expected results](expected.json) are hand-check fixtures for v2.4.0. They use fictional values and stable IDs for the shared preparation and influent stock, the two runs, and the terminal deliveries. The 3 mg/L threshold is a fixture value. Both routes use the same sampling schedule while the reactor is active and the same five-minute interval between first confirmation and shutdown. The terminal sample is collected after separation, before delivery.

## Hand checks / 手算锚点

| Mode / 模式 | Last unmet–first confirmed / 观测跨越区间 | Reactor stop / 停机 | Separation end / 分离结束 | Net delivered / 净交付 | Operating electricity / 运行电量 | Per delivered m³ / 每交付 m³ |
| --- | --- | --- | --- | --- | --- | --- |
| PC | 105–120 min | 125 min | 130 min | 85 mL | 0.080 kWh | 941.1764705882353 kWh/m³ |
| PPC | 90–105 min | 110 min | 115 min | 85 mL | 0.085 kWh | 1000 kWh/m³ |

- The PPC sample at 90 min is 3.5 mg/L. At 105 min it is 3 mg/L. The crossing is bounded by those observations. Use the readings through the 110 min shutdown and add separation through 115 min. The lamp contributes 0.036 × 110 / 60 = 0.066 kWh, ultrasound adds 0.014 kWh, and separation adds 0.005 kWh. PC has the same lamp power for 125 min, contributing 0.075 kWh, plus 0.005 kWh for separation.
- Each route records 100 mL of influent, 10 mL of sampling loss including the terminal sample, 5 mL retained in separation equipment, and a directly measured net delivery of 85 mL in the fixture. The balance checks the direct reading. Use 85 mL once as the denominator, equivalent to 0.000085 m³ and 85% of initial water. For PPC, 0.085 / 0.000085 = 1000 kWh/m³.
- For `A7-influent-only`, copy the PPC run and replace its complete `water_quantities_ml` object with `replace_water_quantities_ml`. Retain 0.085 kWh. Net delivery, delivery fraction, and intensity stay unknown.

PPC 在 90 min 超出合成阈值，105 min 首次确认满足，110 min 实际停机，115 min 完成分离。90–105 min 是由测点界定的跨越区间。PC 按相同判定和停机规则保留自身时间。分别保留试验内采样和交付前确认样，实际计量用电覆盖至各自分离结束。

两路均以独立记录的 85 mL 净交付量为分母。100 − 10 − 5 = 85 mL 用于核对水量平衡。只有 100 mL 进水已知时，电量仍可记录，交付量、交付率和用电强度为未知。该案例的强度只覆盖处理与分离用电，科研归档中的 BiOCl、前景全边界和 LCIA 分别需要相应证据。

## Run the operating foreground / 复算运行前景

From the repository root, evaluate the versioned [PPC input](treated-water-ppc.json) with the standalone entry point.

```sh
python piezocatalysis-lca-modeling/scripts/treated_water_foreground.py \
  piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/treated-water-ppc.json
```

The JSON report carries the input SHA-256, preparation batch, influent stock, run and water-batch IDs. The `direct` rule checks exact observations and applicable detection or quantitation limits. The `interval` rule uses both endpoints of an explicitly reported measurement interval. Recorded electricity includes the declared treatment and separation activities. Qualifying net volume uses the measured final delivery once. Missing or failed terminal quality, or unknown delivery volume, leaves the intensity empty with the reason in the corresponding terminal record.

此入口核算一条路线的运行前景及可选的制备分配。每个水批按顺序记录处理及返工，终端记录引用该水批最后一次处理及分离后的出水样。原取样和分离损失供水量平衡复核，实测净交付量用于归一化。原质量功能单位按既有入口运行。

## Rework and terminal delivery / A8–A9 返工与终端交付

[Rework observations](rework-observations.json) and [expected results](rework-expected.json) reuse the PC and PPC study context and the fictional 3 mg/L threshold. A8 uses its own two 1 m³ influent batches per route. First attempts each use 1 kWh through the end of the recorded activities. Only the second PPC batch has a rework attempt, using another 0.5 kWh on the same water. A terminal record links to that batch's last attempt and records the confirmed net volume when available.

| Case / 案例 | PPC operating electricity / 累计用电 | PPC qualified net delivery / 合格净交付 | PPC kWh/m³ |
| --- | ---: | ---: | ---: |
| A8 Both batches delivered / 两批均交付 | 2.5 kWh | 2 m³ | 1.25 |
| A8 Second batch confirmed undelivered / 第二批确认未交付 | 2.5 kWh | 1 m³ | 2.5 |
| A9 Zero delivery / 确认零交付 | 2.5 kWh | 0 m³ | Unknown |
| A9 Unmeasured terminal volume / 终端量缺测 | 2.5 kWh | Unknown | Unknown |

PC is the paired control at 2 kWh and 2 m³. The PPC denominator counts each water batch's terminal delivery once, and its initial influent stays 2 m³ after rework. For the missing-volume case, keep the known 1 m³ as a subtotal and leave total delivery and intensity unknown. For confirmed zero delivery, record zero as the qualified volume and retain the full energy record.

每个对照从同一基础记录副本开始。按原始 ID 应用 `attempt_overrides` 或 `delivery_overrides` 中的字段，再追加 `additional_deliveries`。重复交付 ID、同一水批存在两份终端记录、跨路线或跨水批返工、返工引用成环均应拒绝。判定原因和预期结果保存在对照文件中，供 v2.4.0 接入时复验。

## Preparation and metering / A10–A11 制备与计量

- `preparation.batches` lists each `preparation_batch_id`, sourced `dry_yield`, and batch-level `activities`. Each entry in `preparation.charges` links a unique `charge_id` to a preparation batch, its `first_attempt_id`, and sourced `dry_mass`. List charges used in each attempt's `catalyst_charge_ids`. Reuse repeats the same ID in a later attempt. A declared empty list records an attempt with zero linked charges, while an omitted list leaves the route's charge coverage uncertain.
- For A10, 0.05 g of fresh catalyst from a 0.20 g dry batch is allocated 25% of the batch's 8 kWh, or 2 kWh. The same charge serves both 1 m³ water batches. At 2 m³ delivered, its preparation intensity is 1 kWh/m³. A missing dry mass leaves its allocation empty and retains the original batch reading and available operating rows.
- Set `required_metering_devices` to the required device scopes within an attempt. Each included energy activity declares the scopes it measures in `covers`. Use separate IDs for distinct measurement periods when needed, so a total meter's coverage is the union of its constituent scopes. The coverage status describes those declared scopes.
- For A11, the 1.2 kWh total already covers the 0.8 kWh lamp and 0.4 kWh ultrasound readings. It enters the inventory once, with both submeter readings retained for review. A full set of disjoint submeters can supply a missing total. Unresolved overlap leaves full electricity unknown alongside any independent known subtotal. A measured zero and a missing reading have separate representations.

复用时沿用投加编号，补充新的干基催化剂时另建编号。缺少干产量、实际投加量或必要表计时，输出保留有来源的读数、可分配活动及相应缺项。运行与制备各自报告，覆盖判定依据输入声明。原有合成输入可继续运行。

```sh
python -m unittest discover -s tests -p 'test_treated_water*.py' -v
```

## Paired batch and research delivery / A12–A15 配对批次与科研交付

[The versioned batch](paired-batch.json) binds the [PC route](paired-batch-pc.json) and the [PPC route](paired-batch-ppc.json) by their original SHA-256 digests. Run from the repository root with Python 3.11 or 3.12 and a fresh output directory.

```sh
python piezocatalysis-lca-modeling/scripts/piezolca.py batch \
  piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/paired-batch.json \
  --output-dir paired-results
python piezocatalysis-lca-modeling/scripts/piezolca.py verify-batch paired-results
python piezocatalysis-lca-modeling/scripts/piezolca.py verify-delivery paired-results/PPC/delivery
```

For A13, PC uses 1.2 kWh to deliver 1 m³. PPC uses 1.0 kWh to deliver 0.8 m³. The results are 1.20 and 1.25 kWh/m³, so PPC minus PC is +0.05 kWh/m³ of declared operating electricity in the synthetic case.

Batch `/2` uses explicit `pairs` with `pc` and `ppc` case IDs. Use `null` for a missing side or an empty list for an unpaired batch. Routes supply matching `influent_conditions`, `confirmation_rule`, `observation_window_min`, and `evidence_scope` alongside the service fields. Valid scopes are `synthetic`, `scenario`, `observed`, and `fitted`. A numerical difference requires a compatible service, confirmed qualifying water within the window, and complete declared operating metering for both routes. A fitted endpoint alone leaves the difference empty. Evidence scope remains attached to the comparison. Independent scientific review and LCIA are separate.

For `observed` pairs, a `scenario` or `proxy` value in terminal net delivery or counted electricity leaves the difference `null`. This also applies to a power or duration input used to calculate counted electricity. The route values and sources remain available. Use `scenario` on both routes to compare declared assumptions under a compatible service. A batch can verify as `complete` while a pair lacks sufficient evidence for a difference.

若声明为 `observed`，终端净交付量、计入的用电量或其功率与时长使用情景值或代理量时，配对差值为 `null`，保留单路线计算与来源。比较明确的情景假设时，两路均声明 `scenario`。批次核验为 `complete` 表示保存产物完整，配对差值仍须满足证据要求。旧批次如保存了此类 `observed` 差值，核验会报告摘要不一致。用原清单和新目录复算可保留旧产物并生成修正结果。

批次 `/2` 的 `summary.json` 保存配对、运行电量分子、合格净交付分母、实际停机点和比较范围。单例 `delivery` 保存带来源的原输入、前景报告、清单、清单元数据和交付文件摘要。被改动的阈值、净交付、报告或配对差值会在只读重建时被发现。单例输入缺失时，批次保留正常案例并返回 2。补回原输入后用原清单和新输出目录复跑。旧批次和旧科研交付仍可按原格式核验。

## S28-03 · Service checks / 同等处理服务核对

The [internal audit](../../../scripts/treated_water_service.py) reads a complete, verified `/2` batch by pair ID. The seven existing CLI operations and their outputs are unchanged. The public input for this check is `paired-batch.json`. Keep its 1 m³ and 0.8 m³ deliveries separate from the earlier 85 mL timing example.

| 证据位置 | 核对方法 |
| --- | --- |
| `batch-input.json`、`summary.json`、`cases[].input_sha256` | 固定原始字节摘要，按配对 ID 找到两个案例及各自的运行号。核验覆盖整批，任一案例失败就停止。 |
| `route.functional_unit`、`route.context` | 保留处理水类型、污染物、质量基准、进水条件、原水和制备批号、终端位置、确认规则、时限及系统边界。浓度按原生规则精确换算。`foreground-report.json` 中的 `service.criterion` 保留原值、单位和来源。 |
| `route.water_batches[]` | 核对交付前终端样品及实耗时间。等于时限的有效样品可用。反应器停机、拟合终点和未确认水质不能代替合格交付。 |
| `water_batches[].attempts[].metering` | A13 的每次尝试需明确覆盖 `treatment` 和 `separation`。先用原生计量规则判定重叠及缺测。若删去必需范围，或其他设备名称无法证明这两项覆盖，保留原生记录并标为 `required_scope_unverified`。 |
| `route.operating_electricity_kwh`、`route.qualifying_water_m3` | 合计返工及失败尝试的用电，每批合格净水仅计一次。按总用电除以正的总合格量复核强度。实录零值保留，未知量留空。 |
| `comparability.pairs[]`、`lcia_status` | 保留原始问题和许可。新增核对只能收紧资格。制备缺测保持空值。通用背景检查只投影已有字段，缺少数据库或方法时不可据此前景量做环境排名。 |

A13 checks for explicit treatment and separation coverage on each attempt. Keep the native pair for traceability. Use the audited difference only when `operating_difference_permitted` is true. Background suitability, measured savings and environmental rankings require separate evidence. The test below exercises the audit in the source checkout. The screen-pair command below uses this audit.

~~~sh
python -B -m unittest discover -s tests -p test_treated_water_service.py -v
~~~

## S28-04 · Operating electricity screening / 运行用电持平与反转

[screen.json](screen.json) 和 [screen-points.json](screen-points.json) 是项目许可下的公开合成情景，均绑定原始 [A13 清单](paired-batch.json)。在源码根目录运行下列命令。用新的输出目录，逐步核对退出码。预检或批次失败时先停下，保留原件。已有完整批次可以直接从核验步骤开始。

Run from the source root with a new output directory. Stop on failed preflight or an incomplete batch. The last two commands independently verify the full batch and emit UTF-8 JSON to stdout. Save a copy outside the batch if needed.

~~~sh
S=piezocatalysis-lca-modeling/scripts/piezolca.py
A=piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service
python3 -B "$S" preflight-batch "$A/paired-batch.json"
python3 -B "$S" batch "$A/paired-batch.json" --output-dir paired-results
python3 -B "$S" verify-batch paired-results --evidence
python3 -B "$S" screen-pair paired-results --spec "$A/screen.json"
python3 -B "$S" screen-pair paired-results --spec "$A/screen-points.json"
~~~

| 核对项 / Check | 结果与限制 / Expected evidence |
| --- | --- |
| 原始配对 / Baseline | PC 为 1.20/1.00，PPC 为 1.00/0.80。Δ = E/V − I = +0.05 kWh/m³，正号表示 PPC 单位用电较高。I 为 PC 强度，E 和 V 为 PPC 总运行用电和合格净水量。 |
| 持平 / Break-even | 固定 1.00 kWh 时需 5/6 m³，较原量增加约 33.33 L。固定 0.80 m³ 时需 0.96 kWh，在给定矩形之外。若 I 为零且 E 为零，所有正净量持平。仅一者为零时没有正净量解。 |
| 闭矩形 / Rectangle | E ∈ [0.98, 1.02] kWh 和 V ∈ [0.78, 0.86] m³。四角范围约为 [−0.060465, +0.107692] kWh/m³。两侧都可达，边界仅触零不算反转。固定任一量时将其上下限写成相同的值。 |
| 离散点 / Paired points | p1 和 p2 约为 +0.056410 和 +0.014286 kWh/m³。只计算所列点，禁止拼接和插值。即使另给的离散点出现两种方向，也不能据此断言已列持平点。 |

Supply a UTF-8 `piezolca.pair-screen-spec/1` with the selected `pair_id` and the SHA-256 of the original `batch-input.json` bytes. An optional `domain` must use either a closed rectangle with `all_combinations_allowed` set to the JSON boolean `true`, or a nonempty list of paired points with unique IDs. Use finite JSON numbers in kWh and m³, E ≥ 0 and V > 0. Keep the original baseline even outside the domain. A supplied source documents an assumption. Physical feasibility still needs independent evidence.

- 成功审查返回 0。先看顶层 `status` 和 `claims`，再看 `screen.status`。仅 `evaluated` 且允许运行比较时可使用基点差值。`not_comparable` 或 `not_evaluated` 时，差值与持平条件均为空。已声明但缺一侧的配对保留缺项原因。无范围时仅报原量和解析条件，缺少依据时范围不予评价。
- 规格、摘要、配对 ID 或批次无效返回 1，参数错误返回 2，中断返回 130。失败时丢弃残缺输出。`source` 绑定清单、批次摘要、规格和两侧原始输入的 SHA-256。研究记录不可混用不同假设的报告。
- `baseline.native_ppc_minus_pc_kwh_per_m3` 保留有资格的原生浮点差值。基点与情景均按总量的十进制表示复核方向，绝对值不超过 10⁻¹² kWh/m³ 记 `numerical_tie`。`break_even_reachable` 按域内是否满足 E = IV 判定。金标复算的绝对和相对容差为 10⁻¹² 与 10⁻⁹。以上数值容差不代表仪器误差。
- 区间顺序、持平与方向按规格中的原始十进制数判定。报告中的坐标可能因浮点显示而相同。复核临界值时请保留原规格并核对 `source.spec_sha256`。
- The original decimal inputs determine interval order, break-even and direction. Displayed coordinates can round to the same number. Keep the original specification and check `source.spec_sha256` when reviewing boundary cases.
- `screen.points` 给出矩形各异角点或全部离散点，`minimum` 和 `maximum` 标明对应组合。`both_signs_reachable` 和 `continuous_reversal` 分别表示两向可达与连续穿越。无依据的范围不能推断稳健性或概率。情景结果不证明实测节能或生命周期优势。制备缺测留空，LCIA 未运行。

## S28-05 · Which record to check first / 先核对哪份记录

沿用上面的 `screen-pair`。先读 `status` 和 `issues`，再读 `recommendation_status`。`recommendations` 按补证目的分级。数字相同表示并列，数组先后没有额外含义。请先调取原始记录，确认无法核实后再安排测量。

| priority | 何时给出建议 | 如何复核 |
| --- | --- | --- |
| 1 | `QUALIFICATION_REQUIRED`。处理服务冲突、终点、时限、交付或计量证据不足 | 只提示核对原件，`before` 和 `after` 留空。缺终端样品时，即使电量已知也无法核算每立方米合格水电耗。核实分离后的终端取样时间、质控和浓度。无法核实时按相同条件重新取样，保留原有失败记录。 |
| 2 | `CONDITIONAL`。原区间同时允许正负差值，核定某个量后全区间严格同向 | 读取 `field`、`fixed_value` 和 `unit`，将该变量上下界都设为已核验基点值，保持另一范围不变。重跑后对照 `after`。 |
| 3 | `CONDITIONAL`。固定后只缩小给定范围 | 比较 `before` 与 `after`。区间触及零或数值持平不能认定严格同向。 |

**手算**　取 PC 强度 I = 1.20 kWh/m³，PPC 电量 E 和合格净量 V。Δ = E/V − I，表中差值均为 kWh/m³。以下为合成情景，固定值来自已核验的 PPC 路线总量。每行只改一个变量。

| 输入 | 原区间 | 固定 V = 0.80 m³ | 固定 E = 1.00 kWh | 优先核对 |
| --- | --- | --- | --- | --- |
| [G33](screen.json) | [−0.060465, +0.107692] | [+0.025, +0.075] | [−0.037209, +0.082051] | 交付台账中的分离、取样及未交付损失 |
| G34 | [−0.039506, +0.116456] | [−0.025, +0.100] | [+0.034568, +0.065823] | 处理、分离与返工的表计记录 |

复跑 G34 时，另存 [screen.json](screen.json) 的副本，只将 `domain` 内电量和水量分别设为 `[0.94, 1.04]` 和 `[0.79, 0.81]`，来源写 `PL-S28 G34 synthetic bounds`。清单与配对绑定保持原值。若只能确认区间，使用实际区间重跑。例如电量下限为 0.98 时，净量上限必须低于 0.98/1.20 m³ 并留出数值容差，才能保证 Δ 严格为正。

`evidence_ref` 中 `#/…` 指向本报告，`相对文件名#/…` 从已核验批次根目录打开，斜杠后为 JSON 字段或从 0 开始的数组下标。通过 `source` 核对原始输入摘要、配对及运行号。交付内 `artifacts/foreground.json` 保留原件字节。水批和尝试按 ID 关联。以 `formula` 和固定值重算时，核对范围来源、未固定变量和数值容差。换件、修改范围或撤回证据均要重新运行，不沿用上一次的建议。

**适用范围**　仅在明确允许独立组合的矩形内固定某一变量，且该值落在自身给定范围、能缩小区间。未给范围、缺少范围来源、只有[受限组合](screen-points.json)或没有可收窄的变量时，对已合格配对返回 `NOT_EVALUATED` 和空列表。测量成本、预算与误差模型未知，不能据此估计最优投入、统计显著性或环境优劣。

For an ineligible pair, inspect the original service records before requesting new measurements. For an eligible pair, compare the two conditional intervals with the supplied independent rectangle. Priority 2 resolves a sign change and priority 3 narrows the interval. Equal priorities are ties. Keep listed pairs intact. Rerun with actual bounds and the current evidence. No cost or probability model is assumed.
