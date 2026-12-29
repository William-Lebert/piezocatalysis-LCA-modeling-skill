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

A13 checks for explicit treatment and separation coverage on each attempt. Keep the native pair for traceability. Use the audited difference only when `operating_difference_permitted` is true. Background suitability, measured savings and environmental rankings require separate evidence. The test below exercises the audit in the source checkout. No new command is exposed.

~~~sh
python -B -m unittest discover -s tests -p test_treated_water_service.py -v
~~~
