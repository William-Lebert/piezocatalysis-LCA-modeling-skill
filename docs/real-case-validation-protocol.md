# Real-case validation protocol / 真实案例验证方案

No real experimental dataset is supplied in this repository. The synthetic examples and the locally licensed ecoinvent-backed integration run check software behavior, not the environmental performance of a real catalyst.

## Intake and foreground acceptance

Use the [intake template](../piezocatalysis-lca-modeling/assets/templates/real_case_intake.template.json), the [Chinese intake guide](real-case-intake_zh.md) and the [researcher review record](../piezocatalysis-lca-modeling/assets/templates/qa_checklist.template.md#real-case-review-record). Work within the permitted files and models. Before permission is available, use the [synthetic intake exercise](../piezocatalysis-lca-modeling/assets/examples/synthetic-intake/README.md).

Keep a trace from source file and record locator through the selected observation, converted quantity or limit, foreground pointer, per-functional-unit inventory row and its manifest. Independently inspect the cited source cell or page. The example checks dry catalyst continuity, pollutant mass and the functional-unit factor, and both direct meter energy and power–time energy. Review missing data and detection limits before accepting a point estimate. Record the tolerances and units before making each numerical comparison.

Partial evidence is sufficient for a conditional calculation when the functional unit, boundary, model identity, calculation inputs and method are defined. For example, an archived model with declared rated equipment power can be reproduced even when its meter log is unavailable. Record rated power as an estimate and test evidence-backed alternatives when available. Assign uncertainty to the affected claims. If no justified range is available, report that uncertainty as unquantified. Record unavailable outcomes and continue to delivery with the traceable results and limitations. See the [reporting rules for incomplete evidence](../piezocatalysis-lca-modeling/references/task-routing.md#guided-lca--引导建模).

## Protocol for an authorized real case

1. Obtain permission and preserve original instrument records, experiment notebooks and their metadata. Provide catalyst recipe and measured dry yield; per-cycle loading, replenishment, recovery and fate; water influent/effluent volume and concentration, sampling basis, detection limits and treatment conditions; equipment power, measurement method and operating time; washing, chemicals, regeneration and wastes. Identify missing, censored and proxy values explicitly.
2. A researcher defines the study question, functional unit, pollutant identity, service quality, system boundary, time and geography, allocation, and declared evidence. Concentration decline supports apparent aqueous removal only; separately measured TOC or products are needed for stronger endpoint claims.
3. Independently check original source locations against the normalized CSV and its evidence links. Reconcile catalyst and water mass balances, distinguish observed cycles from assumed lifetime, and identify unmeasured energy or excluded operations. Agree on data quality and proxy acceptance before conclusions.
4. Record openLCA version, method and database version/system model, reference flows, units, parameters and provider links; confirm licensing and work on a separate authorized database copy. Review method-factor and result coverage, not just server connectivity.
5. Carry the verified hand-calculation anchors forward and run at least one documented independent LCIA or software comparison using the same model and method. Preserve absolute results, inputs, assumptions, uncertainty and hashes. Investigate all material differences.
6. A domain researcher and an independent LCA reviewer approve or reject data provenance, proxy appropriateness, model completeness and interpretation separately. Report unresolved factors and sensitivity to boundaries and lifetime. No fixed numeric acceptance criterion is claimed without an actual model and measurement context.

Deliver the evidence log, model and inventory, mapping rationale, calculation context, absolute LCIA and QA, independent anchors, sensitivity and limitations. File integrity, computational reproducibility, model review and scientific conclusion are separate decisions.
