# Real-case validation protocol / 真实案例验证方案

The repository distributes synthetic data. Reproduce a real case with separately authorized experimental records and background datasets. Software checks establish computational reproducibility for the given model and settings. A scientific conclusion also requires review of the original evidence, model and interpretation.

仓库提供合成数据。真实案例须另行取得实验原件与背景数据的使用权。软件复核验证给定模型和设置下的计算可重复性。科研结论还需复核原始证据、模型及结果解释。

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

For each conditional claim, record the evidence that supports it, the missing record that could change it, and the analysis that can still be reproduced from authorized inputs. Label saved-result verification and fresh engine calculation separately. A reviewer can use the [archived-model workflow](migration-notes.md) to replay an existing delivery and the instructions below for a new engine run.

逐条记录条件性结论的证据依据、可能改变它的缺项，以及仍能用授权资料复现的分析。区分保存结果校验与重新调用引擎。[归档模型迁移说明](migration-notes.md)适用于已有交付重组，下文用于真实引擎复算留档。

## Reproduction record / 复现记录

Keep an on-device reproduction folder. Record the Git commit or archive version, raw and derived file hashes, the selected model and reference exchanges, software and database versions, method and categories, the command or GUI procedure, and the prespecified comparison tolerances by category.

在本机建立复现目录。记录 Git 提交或归档版本、原件及派生文件哈希、所选模型及参考交换、软件与数据库版本、方法及类别、命令或 GUI 操作步骤，并预先记录逐类别的对照容差。

| Step / 环节 | Record / 留档 |
| --- | --- |
| Prepare authorized inputs / 准备授权输入 | Use the [intake checklist](real-case-intake_zh.md). Retain source locators, conversion rules, missing/censored values and at least one hand anchor for mass or energy. / 保存原件定位、换算规则、缺测或删失，至少留一个质量或能量手算锚点。 |
| Freeze the runnable model / 冻结可运行模型 | Record the functional unit, boundary, database system model, providers, model identifier and method identifiers. Use the [openLCA workflow](../piezocatalysis-lca-modeling/references/openlca-workflow.md) for a closed authorized copy or a confirmed local IPC session. / 记录功能单位、边界、数据库系统模型、供应商及模型和方法标识。使用已关闭的授权库副本，或确认数据身份的本机 IPC 会话。 |
| Compare absolute impacts / 核对绝对环境影响 | Match stable category identifiers and units, then compare the full-precision values. Retain exports, differences and acceptance reasons. / 按稳定类别标识和单位对齐，再核对完整精度的数值，保留导出、差异及验收理由。 |
| Report conditional conclusions / 报告条件性结论 | Give scenario ranges for deterministic settings. Give statistical intervals only with a justified distribution or sampling design. Record uncertainty that cannot be quantified. / 确定性设置报告情景范围。有分布或抽样依据时才报告统计区间。记录无法量化的不确定性。 |

A reviewer who lacks the licensed inputs can run the [synthetic case library](../piezocatalysis-lca-modeling/references/quick-start.md) and inspect the shared method and validation scope. Any release of real-case material requires documented permission and a license review.

审阅者若未获授权数据，可复跑[合成案例库](../piezocatalysis-lca-modeling/references/quick-start.md)，并查阅允许共享的方法与验收范围。发布真实案例材料前须记录资料授权并核对许可。
