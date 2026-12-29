# AP02 · synthetic batch records and stage boundaries

[双语操作 / Walkthrough](../../../README.md#制备设备来源与跨阶段读数--preparation-logs-and-cross-stage-readings)

The [browser tests](../../e2e/workflow.spec.ts) rebuild three uploads from [AP.csv](../AP.csv) via [apUpload](../../ap-fixtures.ts) with a UTF-8 BOM and CRLF. Use the exact filenames below, source `AP synthetic preparation records`, boundary `Lab preparation and treatment`, scenario evidence and 108 mg of apparent removal. Use the original column names. Each folder has its own unmodified openLCA 2.7.0 workbook and localized pairs of `system.json` and `impact.json`.

| File | B901 preparation record | Flag | Prep + treatment in kWh | Fictional score |
| --- | --- | --- | --- | --- |
| [code.csv](code/) | AP02 alone changes to LAB-012, 51.200–51.890, 690 Wh | AP01 and AP03 retain LAB-12 and 390 Wh | 0.870 + 0.108 | 0.5415 |
| [late.csv](late/) | All three LAB-12 rows end at 51.620, 420 Wh | AP02 overlaps by 30 Wh | 0.600 + 0.108 | 0.4065 |
| [early.csv](early/) | All three LAB-12 rows end at 51.605, 405 Wh | AP02 overlaps by 15 Wh | 0.585 + 0.108 | 0.3990 |

AP02 uses 1.5 L × (32 − 8) mg/L = 36 mg per run. Three runs use 3 × (30 + 4 + 2) Wh and one batch of catalyst (3 × 600 mg with one effective use and 1.8 g dry yield). The calciner adds 180 Wh per batch. The synthetic model uses 0.003 kg precursor × 8 + total kWh × 0.5 + 5.25 L water × 0.002 + 4.5 L effluent × 0.004.

The first two workbooks are original exports from the AP walk-through. Their isolated fictional models were checked again against the annotated foreground. The 15 Wh test used a new isolated synthetic model. For each language, `foreground_links.py` and `openlca_readonly.py calculate --foreground-mapping` generated the linked reports. The browser checks the foreground SHA-256, calculation and workbook binding, seven exchanges, SVG text and exported PNG against the rasterized SVG. Only these synthetic fixtures are included. No licensed background data is required to run the tests.

三个目录分别对应表号冲突、重叠 30 Wh 和重叠 15 Wh。冲突有意保留，示例分值只用于回归。连接与用量各 7/7 只说明所选前景与合成模型一致，实际计量边界仍需人工核对。
