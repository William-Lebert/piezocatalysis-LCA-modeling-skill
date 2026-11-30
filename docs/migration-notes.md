# Migration notes / 迁移说明

For the direct upgrade from v1.8.0 to the archived v1.9.0, see the [upgrade and rollback guide](development/V1_8_0_COMPATIBILITY.md). The steps below also cover upgrades from v1.9.0 to a local development candidate.

从 v1.8.0 直接升级到已归档的 v1.9.0，参见[升级与回退指南](development/V1_8_0_COMPATIBILITY.md)。下列步骤也适用于从 v1.9.0 升级到本地开发候选。

## v1.9.0 to the development candidate / 从 v1.9.0 升级到开发候选

Use the existing CLI with valid model Schema 1.0, saved inventories, manifests and replay specifications. Verify a saved delivery in place and write any new assembly to a fresh output path. Keep the archived v1.9.0 tool and the original replay inputs for rollback. On a failed upgrade, assemble the original replay specification in another fresh directory with the archived tool.

已有的有效 Schema 1.0 模型、清单、manifest 和重组规格继续由原入口读取。交付原件可原位校验，重组与回退均写入新目录。保存归档版工具及重组规格所引用的原始输入。

Set `ARCHIVED` and `CANDIDATE` to the respective unpacked source folders, and `SAVED` to the original delivery. Set `UPGRADE` and `ROLLBACK` to two unused output paths.

将 `ARCHIVED` 和 `CANDIDATE` 分别设为归档版、候选版的解包目录，`SAVED` 指向原交付。将 `UPGRADE` 与 `ROLLBACK` 设为两个尚未使用的输出路径。

```sh
python "$CANDIDATE/piezocatalysis-lca-modeling/scripts/research_delivery.py" verify "$SAVED"
python "$CANDIDATE/piezocatalysis-lca-modeling/scripts/research_delivery.py" assemble "$SAVED/replay-spec.json" --output-dir "$UPGRADE"
python "$ARCHIVED/piezocatalysis-lca-modeling/scripts/research_delivery.py" assemble "$SAVED/replay-spec.json" --output-dir "$ROLLBACK"
```

The optional [portable workflow guide](../piezocatalysis-lca-modeling/references/workflow-portability.md) covers migration of v1 stage records while the original absolute references still resolve. Migrate predecessors first, verify the new project, and retain the original records. After relocating the project, run `piezolca.py plan` to check dependencies. An offline foreground retry uses a fresh output directory and a current approval when the plan requires one.

可选的项目迁移应在阶段记录中的原绝对路径仍可读时进行，按依赖顺序迁移并保留旧证据。搬移后使用 `piezolca.py plan` 核对失效和审批。离线恢复写入新目录，声明了审批的阶段须用当前批准。

## Earlier compatibility notes / 较早版本的兼容说明

The inventory, evidence and delivery schemas and command-line options remain unchanged. A cyclic inventory whose `evidence_class` or `source` differs from the foreground is now rejected by `evidence_chain.py` and `research_delivery.py`, even if its inventory hash was updated. Regenerate an inventory and paired manifest from the original foreground after correcting the underlying evidence, then rerun dependent audits and deliveries to new paths. If an inventory record legitimately needs different provenance, record that change in the foreground and rebuild; do not simply edit the manifest hash.

`workflow_state.py` is optional and introduces independent local stage records. It does not validate old artifacts by their existence alone, alter existing reports, infer missing dependencies or replace scientific review. Legacy stage records contain absolute paths. While those paths still resolve, use the [portable workflow guide](../piezocatalysis-lca-modeling/references/workflow-portability.md) to verify and migrate complete records before moving the project.

When a basis is written as `cycle-<cycle_id>` for a known cycle, evidence links to a different foreground cycle now fail. Correct the source record and regenerate dependent evidence reports. Custom basis labels remain user assertions and need review.

逐循环清单的证据类别或来源与前景不一致时，证据审查和交付现在会拒绝该清单。请修正前景记录并重新生成清单及 manifest，再重新生成受影响的审查和交付；不要只修改清单摘要。新的阶段记录为可选功能，不改变现有数据格式或审批权限。

Bound scenario records now use `piezolca.bound-scenario/2`: they include the actual openLCA product system reference process, reference exchange and target unit checked during capture. Earlier `/1` records lack that evidence and must be captured again before comparison or research delivery; keep the original records for traceability. Rebuild comparisons and dependent charts from the new captures.

情景绑定记录升级为 `/2`，增加了产品系统参考过程、参考交换及目标单位的现场核对。旧版 `/1` 记录请保留备查；需要比较或重新交付时，应重新采集情景并重建比较结果与相关图表。

Cyclic terminal disposal mappings now require explicit `final_recovered_fate` evidence and a dry mass basis. Existing disposed foreground JSON still opens and generates an inventory. To use the disposal mapping, add the documented route/source/evidence class and regenerate the paired CSV and manifest. Wet or unknown catalyst mass leaves the dry disposal amount blank. Preflight checks that the selected provider actually has an input waste reference, and linked scenario capture checks the unit and flow property IDs of the corresponding exchange.

有末端处置的旧逐循环模型可继续打开。进行处置映射时，请在前景补齐 `final_recovered_fate` 的路线、来源及证据类别，再重新生成配套清单和 manifest。处置证据由清单与原前景共同核对。

Fixed-exchange scenario suites made during development need a fresh capture using the same scenario specification and prepared product systems. Current captures record each foreground stage's reference flow, unit and flow property and match it to the corresponding root exchange and link. Existing cyclic `piezolca.bound-scenario/2` comparisons retain their prior entry point.

开发预览阶段的固定交换情景套件需从原规格重新采集，再重新绘图和交付。旧版独立逐循环情景的 `piezolca.bound-scenario/2` 比较仍使用原入口。文献报告产量 `reported_production` 单列，回滚时保留这些输入与结果供对应新版读取。
