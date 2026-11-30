# From v1.8.0 to v1.9.0 / v1.8.0 至 v1.9.0 升级与回退

本文记录已归档 v1.9.0 的兼容验证。以 Git 标签 `v1.8.0` 为升级起点。T-2002 使用该快照中的合成输入、旧版生成的清单和交付目录，以及此前保存且已授权本机复算的模型情景。既有模型规格仍使用 Schema `1.0`。有效旧模型、清单、manifest 和交付目录可从原入口直接读取。执行前复制外部资料，并另选输出目录。

This guide records the compatibility checks for the archived v1.9.0 release. Use Git tag `v1.8.0` as the starting point. Valid model specifications using schema `1.0`, inventories, manifests and delivery directories continue to work with the original entry points. Preserve the originals and write any new outputs to a separate directory.

## Read and verify old inputs / 核对旧模型、清单和交付

从可信的本地 Git 仓库提取固定快照。`HISTORICAL` 与 `NEW_DELIVERY` 使用新路径，`LEGACY_MODEL` 与 `LEGACY_DELIVERY` 指向已有模型和交付。

From a trusted local Git checkout, use fresh paths for `HISTORICAL` and `NEW_DELIVERY`. Point `LEGACY_MODEL` and `LEGACY_DELIVERY` at the existing model and delivery.

```sh
mkdir "$HISTORICAL"
git archive v1.8.0 | tar -x -C "$HISTORICAL"

python piezocatalysis-lca-modeling/scripts/validate_model_spec.py "$LEGACY_MODEL"
python piezocatalysis-lca-modeling/scripts/research_delivery.py verify "$LEGACY_DELIVERY"
python piezocatalysis-lca-modeling/scripts/research_delivery.py assemble \
  "$LEGACY_DELIVERY/replay-spec.json" --output-dir "$NEW_DELIVERY"
```

发现模型版本不受支持或格式校验失败时，保留原文件，核对其来源版本及输入字段。新接口需要独立的 request 和 openLCA binding，原有 CLI 可以沿用原模型和参数。新后端输出使用 `piezolca.backend-result/1`，旧原生计算输出继续由 `openlca_readonly.py` 生成。

Keep a copy of an input that fails schema validation. Confirm its original format and provenance before creating a corrected copy. The optional backend contract uses separate request and binding files and emits `piezolca.backend-result/1`. Existing consumers can keep using the original native report from `openlca_readonly.py`.

## Roll back and replay / 回退与重组

发现交付校验失败时，先从冻结原件恢复有问题的副本，再用旧工具和新的输出目录重新组包。全部旧输入与产物应单独保留。使用已归档脚本前，核对该版本对当前引擎和数据库的支持范围。

If verification fails, restore a copy from the frozen original. Replay it with the archived script into a new `ROLLBACK_DELIVERY` directory. Check that the archived software supports the current engine and database if you need an actual recalculation.

```sh
python "$HISTORICAL/piezocatalysis-lca-modeling/scripts/research_delivery.py" \
  assemble "$LEGACY_DELIVERY/replay-spec.json" --output-dir "$ROLLBACK_DELIVERY"
python "$HISTORICAL/piezocatalysis-lca-modeling/scripts/research_delivery.py" \
  verify "$ROLLBACK_DELIVERY"
```

输入有效且需重新导出时，源脚本摘要可能变化。核对数据、单位、清单数量和原始输入摘要，再把新的代码摘要关联到生成它的提交。保留历史 manifest 原样。交付摘要用于验证文件完整性，分析的边界、假设、映射与结果仍需科研审查。

A regenerated manifest can carry a different source-code hash. Check the input hashes, units and inventory amounts against the originals, then associate the new code hash with its commit. File integrity and scientific review are separate checks.

## Comparable engine runs / 同口径引擎复验

使用[既有情景复算基准](../openlca-regression-benchmark.md)，以 v1.8.0 和候选源码分别执行同一份情景归档，使用相同数据库、方法、模型和工具链。轮次交替版本与案例顺序。逐项比对时忽略本次计算时间戳、临时结果 ID 和包含它们的派生摘要。报告全部计时及样本范围，避免由单轮快慢推断普遍性能变化。

本机 openLCA 守护模式需满足原启动器的签名校验、只读副本和本机回环要求。含背景授权库的输入和原始结果保留在本机。BiOCl 软件复验仅说明给定功能单位、方法及冻结模型的可重复性。水热用电和干基产量继续按确定性情景，实验资料与独立审查范围按原记录。

可选后端接口的自动守护克隆还会在计算前后各读取一次源库以校验内容摘要。大型数据库的验收应单列这段成本。已授权的现有 IPC 可继续走旧入口，或按[新接口说明](../../piezocatalysis-lca-modeling/references/backend-contract.md)显式绑定本机端口。

Use the [existing benchmark](../openlca-regression-benchmark.md) for the same archived scenarios, database, method, model and toolchain. Retain every timing result. The optional guarded backend hashes the database contents before and after a calculation. Measure that cost separately for large databases. Keep outputs from licensed background databases local. BiOCl calculations with missing electricity and dry-yield measurements remain conditional on deterministic settings.
