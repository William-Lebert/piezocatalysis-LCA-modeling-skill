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

These JSON files provide fixture data and expected values for future tests. The current application continues to use its existing mass-based input and output formats.
