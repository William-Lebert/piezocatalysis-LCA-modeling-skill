# AN02 · synthetic batch and device readings

[双语操作 / Bilingual walkthrough](../../../README.md#多台制备设备与同批冲突--multiple-devices-and-batch-consistency)

[AN.csv](../AN.csv) contains six fictional runs. At a target of 200 mg apparent removal the selected AN02 uses 0.240 kWh for treatment. The 600 Wh oven and independent 400 Wh calciner use 1 kWh per batch. The target requires 0.1 batches, bringing the total to 0.340 kWh. The illustrative VisitorAN model scores 0.2454 synthetic points.

The files in this directory exercise a **deliberate disagreement**. The AN02 oven net and final meter readings are 900 Wh and 11.900 kWh. The initial reading stays at 11.000 kWh. AN01 and AN03 still report 600 Wh for the same oven and batch. In this case AN02 uses 0.130 kWh for preparation and 0.370 kWh in total. The model follows the selected reading, even though the underlying records disagree.

- Run the AN01–AN06 tests in `tests/e2e/workflow.spec.ts` from `website/` after building. They recreate the uploaded conflict file `AN-both.csv` with its UTF-8 BOM and CRLF endings. Its SHA-256 is `8f4733659635adef6a57599dfcf6cdcfbcd754c059ce3320277e2e965b6222c6`. File name, source text, language and original bytes affect the foreground fingerprint.
- `AN02-openLCA.xlsx` is the original result workbook from the isolated synthetic openLCA 2.7.0 model. Its SHA-256 is `69bc647cd28dc112ae6d78c0769519323dcac4b483ed34e25f8b72f24ef818e3`.
- `zh/` and `en/` hold separate `system.json` connection reports and `impact.json` calculation reports produced with the matching localized foregrounds by `foreground_links.py` and `openlca_readonly.py calculate`. Use the foreground, connection report and calculation report from the same run when attaching evidence to the workbook. Neither foreground nor report hashes are rewritten.

The synthetic score is `0.0018 × 8 + (0.240 + 0.130) × 0.5 + (10 + 0.5) × 0.002 + 10 × 0.004 = 0.2604`. These fictional factors check software behavior only. The workbook contains no licensed background dataset. Matching all seven exchanges does not establish which batch record is correct.

The extended AN02 reading also overlaps B702 by 300 Wh (11.600–11.900 kWh). The original language folders above remain available for historical inputs. Current browser tests use the regenerated `with-overlap/zh` and `with-overlap/en` reports, bound to the new foregrounds with that warning. The same isolated openLCA model and workbook still give 0.2604 synthetic points.
