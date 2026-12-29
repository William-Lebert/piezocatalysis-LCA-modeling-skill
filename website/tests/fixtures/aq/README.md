# AQ02 · synthetic catalyst withdrawal check

[双语操作 / Walkthrough](../../../README.md#催化剂投加浓度与同批领用--catalyst-loading-and-batch-withdrawals) · [Original data](../AQ.csv) · [Upload builder](../../aq-fixtures.ts) · [Browser test](../../e2e/workflow.spec.ts)

The browser test uploads `aqUpload(true)` as `AQ.csv` with UTF-8 BOM and CRLF. It replaces dry mass with an equivalent loading column and sets all three B1001 yields to 1.0 g. Use `AQ synthetic records` for the source, `Lab preparation and treatment` for the boundary, Scenario evidence, independent fresh charges, net readings, independent stirrer, pump and calciner, one effective use and a 96 mg apparent removal target.

- Actual B1001 withdrawals are 400, 500 and 300 mg. The 1.0 g batch is 200 mg short. This deliberately inconsistent case tests whether a warning survives the workflow.
- AQ02 targets three runs at 500 mg catalyst per run. The assumed preparation scale is 1.5 batches. Treatment consumes 0.120 kWh and preparation 0.900 kWh. Only the 1.2 g reference case gives 0.750 kWh for preparation.
- The fictional score is 0.0036 kg × 8 + 1.020 kWh × 0.5 + 7.2 L × 0.002 + 6 L × 0.004 = 0.5772. No scientific inference should be drawn from these synthetic factors.

[AQ02-openLCA.xlsx](AQ02-openLCA.xlsx) is the unmodified workbook from the isolated synthetic AQ shortfall model. For the updated browser downloads, `foreground_links.py` and `openlca_readonly.py calculate --foreground-mapping` checked that model again in openLCA 2.7.0. The [Chinese](zh/) and [English](en/) report pairs bind the respective foreground SHA-256 and connection report. The browser verifies the workbook, warning and both image downloads. The tests require no licensed background data.

中文和英文报告分别对应各自的前景文件。连接与用量均为 7/7，仍需回查 B1001 的 200 mg 差额。此合成示例只检验计量和证据传递，不能作为真实影响评价或独立科研签审。
