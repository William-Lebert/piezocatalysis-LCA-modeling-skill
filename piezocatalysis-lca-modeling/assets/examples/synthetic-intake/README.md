# Synthetic intake / 合成实验记录接入

All sources and readings in this example are fictional. 所有原始记录和数值均为合成数据。

Run from the repository root. Choose a new output directory each time.

```bash
python3 piezocatalysis-lca-modeling/scripts/real_case_intake.py \
  piezocatalysis-lca-modeling/assets/examples/synthetic-intake/exact-intake.json \
  --output-dir /tmp/piezolca-intake-exact
python3 piezocatalysis-lca-modeling/scripts/evidence_chain.py \
  /tmp/piezolca-intake-exact/evidence.json \
  --foreground /tmp/piezolca-intake-exact/foreground.json \
  --inventory /tmp/piezolca-intake-exact/inventory.csv \
  --manifest /tmp/piezolca-intake-exact/inventory.csv.manifest.json
```

`foreground-template.json` describes the campaign structure and target units. The observation sheet fills each quantity with the single record marked `selected=yes`. Keep repeats in the sheet as `selected=no` and give a reason for the chosen record. A JSON pointer in `target` identifies the quantity. Water volume and concentration share the campaign, cycle and sampling event ID for their respective influent or effluent role. The volume represents the experimental stream, so enter the batch volume instead of the instrument aliquot volume.

For a tabular export made from a separate raw file, register the original in `raw_records` and set `original_id` and `original_locator` on the exported row. `meter-log.csv` illustrates this route. Both source hashes are recorded. Check the cited instrument cell against the export during review. Leave both fields blank to refer to the observation CSV itself. The generated `evidence.json` keeps paths to these original files. Keep access to them when rerunning the audit.

For a meter energy total, enter `metered_energy` and use an energy quantity. For power and time, declare `metered_input_power`, `instrument_reading`, or `rated_power`, and `elapsed_runtime` or `specified_runtime`, as appropriate. Estimated direct energy uses `estimated_energy`. Use a single energy accounting route per activity and retain instrument identifiers in the observation file.

## Synthetic hand checks

Use the source record IDs in `exact-observations.csv` to recompute these values. The functional unit (FU) is 65 mg of apparent aqueous pollutant removal. Compare the campaign report and the `per_functional_unit` inventory within an absolute tolerance of 1e-12 in the unit shown for this synthetic exercise.

| Check / 核对项 | Independent calculation / 手算 |
| --- | --- |
| Pollutant mass, cycle 1 (R09–R12) | `1 L × 20 mg/L − 0.9 L × 0 mg/L = 20 mg`. R12 is an explicit zero. |
| Pollutant mass, cycle 2 (R20–R23) | `1.2 L × 15 mg/L − 1.1 L × 5 mg/L = 12.5 mg`. Keep `R-repeat` as an unselected replicate. |
| Campaign removal and FU scale (R02 and both cycles) | `20 + 12.5 = 32.5 mg/campaign`. `65 / 32.5 = 2 campaigns/FU`. |
| Dry catalyst balance and preparation (R01, R03–R08, R17–R19) | `1 g + 0 g = 1 g` loaded and recovered in both cycles. `1 / 5 = 0.2 batches/campaign` and `0.4 batches/FU`. The retained catalyst has no credit in this example. The inventory has `4 g/FU` precursor and `0.8 kWh/FU` preparation electricity. |
| Power–time energy, cycle 1 (R13–R14) | `0.12 kW × 0.5 h = 0.06 kWh/campaign`, so `0.12 kWh/FU` for `ultrasound-1`. |
| Meter energy, cycle 2 (R24) | Read `meter-log.csv`, data record 1, `reading_wh`. Match `90 Wh` to R24, then `0.09 kWh` to `/cycles/1/activities/0/quantity` in the foreground, and `0.18 kWh/FU` to `ultrasound-2` in the inventory. The audit binds that row to the inventory and its manifest. |

## Negative cases / 负例

Use a local copy for any changes and a fresh output directory for each run.

| Case | Expected result |
| --- | --- |
| Import `gaps-intake.json` | Cycle 1 below LOD contributes 19.55–20 mg. Cycle 2 below LOQ contributes 16.35–18 mg. The combined range is 35.9–38 mg. Exact removal and the FU scale remain unavailable. The missing runtime stays null and the inventory amounts are blank. |
| In the exact case, set only R14 (runtime) or R01 (dry yield) to `missing` and clear its value | The FU scale remains 2. Missing runtime affects only `ultrasound-1`. Missing yield affects preparation amounts. `ultrasound-2` still has `0.18 kWh/FU`. |
| In the exact case, set R08 (cycle 1 recovery) to `missing` and clear its value | The unaccounted catalyst amount remains unknown and the continuity warning remains visible. |
| Set R12 to `below_lod` with a blank value and zero limit | Intake exits 1 and creates no output directory. |
| Set R08 to 1050 mg recovered, or set R18 to 1100 mg loaded in a separate run | Intake exits 1 for excess recovery or inconsistent cycle continuity respectively. Neither case creates an output directory. |

Run `python3 -m unittest discover -s tests -p test_real_case_intake.py -v` from the repository root to exercise the anchors, the negative cases and the evidence audit with the existing fixtures. Fill the [review record](../../templates/qa_checklist.template.md#real-case-review-record) before applying the intake protocol to authorized real records.
