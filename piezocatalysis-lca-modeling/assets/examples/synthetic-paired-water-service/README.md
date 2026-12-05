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
