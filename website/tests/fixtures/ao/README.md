# AO02 · synthetic review of batch records

[Walkthrough / 双语操作](../../../README.md#同批物料与跨批读数--materials-and-meter-intervals-across-batches)

The browser test in `tests/e2e/workflow.spec.ts` reconstructs `AO-review.csv` from [AO.csv](../AO.csv) using a UTF-8 BOM and CRLF. Only AO02 changes from 8 g to 4 g dry yield. All B802 rows reuse the B801 oven interval of 41.200–41.700 kWh. The uploaded file SHA-256 is `9ee9bb2a7beb172408b4054acd743eb4091518f27abb31b7335a9c8e9d546c49`.

AO02 requires 4 × (36 + 6 + 3) Wh of treatment. With two effective uses, the 4 g record scales preparation to 0.2 batches. The model uses 2.4 g precursor, 0.6 L wash water, 8 L each of feed and effluent, and 0.180 + 0.160 kWh. These inputs deliberately retain the unresolved observations.

- `AO02-openLCA.xlsx` is an original result export of the isolated fictional VisitorAO model in openLCA 2.7.0. Its SHA-256 is `290f70ddfaf76a0dc5d122ae625a448a9d6707e5d064e2e54d4679b1396eec42`.
- The same synthetic model was recalculated using the new localized target mappings. Each language folder contains `system.json` from `foreground_links.py` and `impact.json` from `openlca_readonly.py calculate --foreground-mapping`. The tests check the exact foreground SHA-256 and linked workbook. No licensed background data is included.
- The fictional score is 0.0024 × 8 + 0.340 × 0.5 + 8.6 × 0.002 + 8 × 0.004 = 0.2384. The 7/7 checks only compare the selected foreground with the model. They do not validate the batch log or establish an environmental result.

本例的 4 g 干产量和重复使用的 500 Wh 区间均为故意设置的冲突。中英文测试用原生合成模型工作簿核对两种警示。分值仅供软件回归。
