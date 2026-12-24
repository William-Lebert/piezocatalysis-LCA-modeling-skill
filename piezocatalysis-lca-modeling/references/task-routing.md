# Task routing and resumable records / 任务路由与恢复

Choose the smallest route matching the request. Preserve raw inputs and choose new output paths. A request for only one operation can use its existing script directly. The stage record below is optional and records only files the agent actually lists: it is not an orchestrator, a mandatory questionnaire, or automatic scientific approval.

## Quick Audit / 快速审查

For an experiment CSV, a parameter JSON, an LCI or model specification, inspect what is actually supplied. Use `validate_inventory.py` for a compatible inventory, `validate_model_spec.py` for its structural subset, `evidence_chain.py` for explicitly linked normalized CSV and cycle foreground, `experimental_quality.py` for cycle observations, and `piezocatalysis_checks.py` or `domain_review.py` for relevant declarations. Use `uncertainty_readiness.py` when an uncertainty inventory exists. Report units, sources and evidence, FU and boundary, energy and materials, catalyst losses, uncertainty gaps and blocking items; label anything without inputs as `NOT_EVALUATED`. Do not infer an LCIA result.

Preserve missing quantities and censoring qualifiers. Flag misclassified or inconsistent evidence with its source locator so a researcher can resolve the original record. Do not silently relabel a value as a measurement.

## Guided LCA / 引导建模

Use the stages that the question needs. Reuse a prior artifact only after its relevant inputs, declared stage records and scientific assumptions have been checked. The status examples below are workflow-level summaries, not changes to existing script JSON schemas.

| Stage (state key) | Minimum input and automated check | Output and human gate |
|---|---|---|
| Intake (`intake`) | Copied records and research question; for a cyclic apparent-removal case use `real_case_intake.py` with explicit observation records | Input list or normalized observations, inventory and evidence audit; check original locators, sample roles and permissions. |
| Evidence (`evidence`) | Foreground plus normalized sources; `evidence_chain.py`, `experimental_quality.py` | Evidence report; check original cells, qualifiers and origins. |
| Goal and scope (`scope`) | Defined service, FU and boundaries; `domain_review.py`, `piezocatalysis_checks.py` | Scope and domain checks; confirm service quality, exclusions and endpoints. |
| Foreground LCI (`foreground`) | Batch or per-cycle observations; `experimental_foreground.py` or `cyclic_foreground.py` | Inventory and applicable manifest; check mass loss, treatment performance and cycle assumptions. |
| Background mapping (`mapping`) | Inventory and manifest, available database; `inventory_handoff.py`, `mapping_review.py` | Candidates and pending decisions; review provider, geography, unit and proxy rationale. |
| Model validation (`validation`) | Mapping and accessible existing system; `cycle_model_plan.py`, `mapping_coverage.py` | Preflight and selected links/factors; independently confirm unresolved connections and model scope. |
| Software execution (`execution`) | Defined calculation context, method and runnable system; `openlca_readonly.py` | Absolute results with declared evidence and coverage limits. Record any conditional scope. Writes require separate authorization. |
| LCIA QA (`lcia_qa`) | Calculation plus applicable links/factors; `result_coverage.py`, `lcia_coverage_matrix.py` | Review contributions, reconcile totals and audit selected flow–category factor pairs against the calculated LCIA method. |
| Sensitivity (`sensitivity`) | Explicit parameters, assumptions and uncertainty evidence; `parameter_sensitivity.py`, `scenario_suite.py`, `sensitivity_report.py`, `uncertainty_readiness.py` | Clearly distinguish recalculation, scenario and additive approximation; review correlations and absent distributions. |
| Reporting (`reporting`) | Existing checked outputs; `research_delivery.py` and plotting tools | Delivery and method draft; scientific conclusions require independent human review. |

`PASS` means the stated automatic check passed, `WARNING` means a non-blocking issue, `REVIEW_REQUIRED` requires a human decision, `BLOCKED` means a prerequisite is missing or invalid, and `NOT_EVALUATED` means the check was not performed. These labels do not prove the truth of measurements, suitability of proxies, full method coverage, or comparability. Existing script-specific statuses must retain their documented meanings rather than being automatically promoted to `PASS`.

For a combined diagnosis of available evidence, use [review](research-review.md). Start offline. Only select a port for explicitly requested live checks. Keep missing, censored, absent and explicit zero results separate. Retain independent sections when another section is blocked. Delivery-only requests stay offline.

Finish the analysis through the reporting stage when evidence is incomplete. Use these outcomes for the affected calculation or claim:

| Available evidence | Action and report |
|---|---|
| Defined functional unit, boundary, authorized runnable model and valid calculation inputs. Primary records, links or factors are incomplete. | Run the available model as a conditional result within its recorded coverage. Store the model version, input sources, proxies, omitted flows and unresolved coverage. Preserve warnings and qualify every affected category or claim. |
| A missing value has a documented proxy, a physical bound or supportable alternatives. | Record the source, unit, role, applicability and possible bias. Use an explicit assumption, bound or separately named scenario. Keep unknown quantities and observed values separate. |
| A required quantity or setting is undefined and has no defensible representation. | Mark that dependent result `BLOCKED`. Continue the available evidence, foreground, sensitivity, or delivery steps. Include the reason and affected scope in the final report. |

Report statistical confidence intervals only when the data and inference justify their interpretation. For other numerical ranges, label the basis as a measurement bound, a detection-limit bound, a simulation percentile conditional on declared distributions, or a sensitivity range from named scenarios. Keep unquantified uncertainty visible when evidence cannot support a range. Give an evidence-based confidence judgment for each principal claim, stating the main gaps and whether tested assumptions change it. Numerical reproducibility checks apply to the specified model and setup. Scientific review covers its applicability to the claimed outcome.

Before comparing systems, run `scenario_comparability.py` on the declared contexts. Incompatible functional units block rankings and charts that present the scenarios as comparable. Report individual results on their declared bases. Matching contexts still require human review before a scientific ranking.

For `apparent_pollutant_removal` or `treatment_service`, use the documented pollutant name in each case. If any case includes `pollutant`, all cases need a matching non-placeholder declaration. The check compares the names as text. Confirm the chemical identity and mass basis from the study records. If every case omits the field, the standalone report marks pollutant identity as unchecked and keeps the legacy context decision.

For optional help extracting literature, prioritizing measurements or screening a large set of scenarios, follow [ML-assisted LCA](ml-assisted-lca.md). Record whether the method reduces time or uncertainty against an appropriate baseline before using its output in a conclusion.

## Research Delivery / 科研交付

For organizing existing records use `research_delivery.py assemble` and `verify`; see `assets/examples/synthetic-delivery/README.md`. Assembly requires the existing foreground, inventory and inventory manifest. If one is missing, report the assembly as blocked and request the existing file. Preserve missing optional materials as gaps, including missing LCIA. Assembly and replay may rebuild offline checks from saved inputs. Do not start an LCA engine or generate replacement results during delivery. Hash verification covers file integrity. Keep pending scientific review visible.

## Single Tool / 单工具调用

For a named operation, use its existing script and ask only for its required inputs. For example, batch energy needs power and duration in the supported units. Additional stages require a separate request.

## Routing examples / 路由示例

| Representative request | Tool and input | Expected gate |
|---|---|---|
| “Check these cycle observations for missing measurements and incorrect evidence labels.” | `experimental_quality.py` with the supplied campaign JSON. | Keep missing yield and below-LOQ observations visible. Ask the researcher to check suspect classifications against the original source. Mark absent LCIA as `NOT_EVALUATED`. |
| “Help compare catalyst production with pollutant removal. The functional-unit captions are identical and provider selection is pending.” | `scenario_comparability.py` with both declared contexts, including the unit types. Use the relevant foreground or mapping checks for supplied inputs. | Different functions block ranking. A pending provider decision blocks dependent calculation. Text matches and preflight checks do not approve the study. |
| “Package the existing inventory and results. Do not recalculate.” | `research_delivery.py assemble` and `verify` with the existing artifacts. | An absent required artifact blocks assembly. An absent optional LCIA result stays a gap. Preserve pending review and do not launch an engine. |
| “Calculate batch electricity at 0.08 kW for 2 h.” | `piezocatalysis_calculations.py energy --power-kw 0.08 --time-h 2`. | Report 0.16 kWh for the stated inputs. No model, database, mapping or follow-on calculation is needed. |

## Optional stage state / 可选阶段状态

`workflow_state.py` records hashes of **explicitly specified** existing input/output files and earlier stage-record files. `record` creates a new state file exclusively and refuses an already-stale upstream record; `check` recursively detects changed or missing declared files and returns `BLOCKED`. It does not discover unlisted dependencies, version changes, incorrect assumptions or scientific approvals. Include relevant code, configuration, database metadata and upstream state as inputs where applicable; record only files you are entitled to use and do not publish private paths. Database label files cannot prove the contents of an ecoinvent database. Legacy state stores absolute local paths. To migrate verified legacy records or start a new portable project, use the [portable workflow guide](workflow-portability.md). Its `plan` and `status` commands report invalidation before any action, while `resume` runs only the offline foreground builder in a fresh directory after any declared approval.

Example, from the repository root, with user-selected non-existing state path:

```sh
python3 piezocatalysis-lca-modeling/scripts/workflow_state.py record \
  --stage foreground --input /path/to/foreground.json --output /path/to/inventory.csv \
  --output /path/to/inventory.csv.manifest.json --state /path/to/new-foreground-state.json
python3 piezocatalysis-lca-modeling/scripts/workflow_state.py check /path/to/new-foreground-state.json
```

Use `--require-input /path/to/file` for each critical input and also provide it with `--input`; missing declarations fail, while unlisted dependencies cannot be discovered automatically. For a downstream stage add `--depends-on /path/to/new-foreground-state.json` and list its own input and output files. A failed downstream check preserves previous files. Restore the original upstream inputs or rerun affected stages to **new** output and state paths; do not edit a prior state to conceal a change. Independently inspect the state record before relying on a claimed dependency list.
