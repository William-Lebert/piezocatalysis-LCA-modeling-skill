# Migration notes / 迁移说明

## v2.7.0 → v2.8.0

### 保留原件，分开安装 / Keep both installations

1. 保存旧 ZIP、包外清单、解释器版本、原始输入、工作流和结果目录。先按[包校验说明](source-archive.md)在新目录解包。核对可信 ZIP 摘要、清单中的完整提交、文件清单以及独立安装的内容。
2. 读取新版 [`assets/capabilities.json`](../piezocatalysis-lca-modeling/assets/capabilities.json)。检查 `piezolca.capabilities/1`、`software_version`、`release_stage`、脚本路径及允许的操作。只有已核准的旧包可以使用 v2.7.0 七命令兼容表。新版缺声明、未知版本或摘要错配时停止。
3. `/1` 逐循环批次、`/2` 处理水批次和既有单例均沿用原格式。无需转换。旧交付按原摘要验证。重建时生成器和依赖清单的摘要可能变化，应另存结果并核对原因，禁止给旧文件补写新摘要。

Keep the old ZIP, external manifest, interpreter version, inputs, plans and results. [Extract and verify](source-archive.md) the new package separately. Check the trusted ZIP digest, full commit, members and capability declaration before use. Only a pinned v2.7.0 package may use the legacy table without a declaration. Stop on an unknown version or mismatch. Keep existing batch and delivery formats intact. A rebuild can legitimately record different generator hashes.

### 新版读旧批次 / Read an older batch

从新版 Skill 目录运行下列两行。示例假设 `../old-pair` 是 v2.7.0 使用同一份公开 A13 清单生成的完整批次。两行均只读。需要从零创建示例时，参见[手册](../USER_MANUAL_BILINGUAL.md#paired-water)。要同时运行两个版本，参见[独立回放](../piezocatalysis-lca-modeling/assets/examples/synthetic-capabilities/README.md)。

From the new Skill directory, point `../old-pair` at an intact v2.7.0 A13 batch made from the same public manifest. Both commands are read-only. Continue to the second line only on exit 0, `complete` and `summary.schema_version=piezolca.foreground-batch-result/2`. For other batches use their own approved specification.

~~~sh
python -B -X utf8 scripts/piezolca.py verify-batch ../old-pair --evidence
python -B -X utf8 scripts/piezolca.py screen-pair ../old-pair --spec assets/examples/synthetic-paired-water-service/screen-base.json
~~~

仅当第一行退出 0、状态为 `complete` 且摘要是处理水 `/2` 时才筛查。其他批次需另备绑定该清单的规格。`screen-pair` 会再次核验整批。第二行以 `piezolca.pair-screen-spec/1` 绑定配对 ID 与原清单字节，输出 `piezolca.pair-screen-result/1`。A13 基点预期 +0.05 kWh/m³，`screen.status=not_requested`。这里没有给定情景范围。

The second line checks the entire batch and binds the pair ID to the original manifest digest. Expect +0.05 kWh/m³ for PPC minus PC and no requested range. Match `source` against the manifest, summary, specification and both case inputs. Only `evaluated` with `claims.operating_difference_permitted=true` permits a difference. For `not_comparable` or `not_evaluated` keep the diagnostics and a null difference.

### 回退与拒收 / Rollback and rejection

- 配对筛查退出 1、2 或 130 时保留错误并弃用残缺报告。只改了规格时，核准其来源后重做筛查。输入变化则另立清单、重新审批并换目录建批。仅核验的请求不自动重建。
- 切回已核准的 v2.7.0 安装和原目录，先用它的 `verify-batch` 或 `verify-delivery` 核验原件。停用 `screen-pair`，保留新版报告、规格与摘要供新版复核。不能用旧摘要替代新的服务核对。
- 如果旧程序在隔离模式下无法导入同目录模块，使用该程序原先验证过的解释器配置。切勿混装两个版本的脚本。

On a screening error (1), argument error (2) or interruption (130), retain stderr and discard partial output. Correcting a specification only requires a new screen. Changed inputs require a new manifest and fresh output after approval. Verification alone must not rebuild results.

To roll back, select the pinned v2.7.0 interpreter and installation. Verify the original batch or single delivery there. Disable screening and keep the new report with its specification for later review in v2.8.0. Keep the two script trees separate. Historical summaries alone do not establish eligibility under the new checks.

### 原七命令 / Seven existing commands

七命令约定以正式包 `v2.7.0`（`3173b50`）与维护基线 `0cb78a0` 的对照为起点。在独立目录运行
`python /path/to/piezolca.py COMMAND --help` 查看参数。下表针对已有七个命令。
仅 `batch` 创建结果目录。先检查退出码和输出通道，再读相应命令的 JSON 字段。

Compare the v2.7.0 release with the maintenance baseline above. Only `batch` creates a result
directory. Capture stdout and stderr separately. Check the command-specific status even on exit 0.

| 入口 / Command | 默认行为与输出 / Defaults and output | 判读 / Interpretation |
| --- | --- | --- |
| `doctor` | 离线静态检查，`piezolca.doctor/1`。可同时给出 `--openlca-app`、`--workspace`、`--database`。 | 默认 0，未查环境为 `NOT_EVALUATED`。参数不全 1，静态阻断 2。No IPC probe. |
| `plan MANIFEST` | 只读 `stages`、`scientific_review`，顶层无版本号。 | 全部阶段通过 0，待办、失效或阻断 2。文件核对通过仍可为 `NOT_EVALUATED`。No stage execution or approval. |
| `preflight-batch MANIFEST` | 核对清单及输入字节。两种清单都返回 `piezolca.foreground-batch-preflight/1`。 | 0 再继续。缺件或摘要漂移 2，保留逐例原因。Stop on failed preflight. |
| `batch MANIFEST --output-dir NEW` | 仅写新目录，保留 `batch-input.json`、逐例交付及 `summary.json`。逐循环结果为 `piezolca.foreground-batch-result/1`，处理水为 `/2`。 | 成功 0，含失败记录 2，已有目录 1。部分失败保留 `batch-failures.json`。Use a fresh directory for retries. |
| `verify-batch DIR [--evidence]` | 默认仅 `status`、`manifest_sha256`、`case_count`、`failure_count`。显式加选项才返回 `summary`，版本在其中。 | 0 且 `complete` 表示完整。2 且 `complete_with_failures` 仅供诊断。损坏可返回 1 且无 JSON。Integrity is separate from comparability. |
| `verify-delivery DIR` | 从 `delivery-manifest.json` 分派，返回 `status`、`verified_files` 和 `note`。 | 0 且 `hashes_match` 表示所查文件摘要相符，缺件或被替换返回 1。No scientific approval. |
| `review` | 至少给 `--experiments` 或 `--calculation`。默认离线，返回 `piezolca.research-review/1`，保留总状态及实验、计算、供应方、因子四个分项。 | 0 仍为 `REVIEW_REQUIRED`。指定的计算文件缺失可返回 2 和 `BLOCKED`，其他分项仍保留。See [review options](../piezocatalysis-lca-modeling/references/research-review.md). |

**错误与恢复 / Errors and recovery**

- 不支持的参数返回 2，帮助性错误写入 stderr。输入或文件错误可返回 1 和 `ERROR:`。两者 stdout 均可为空，不能用空对象补齐。Argument errors and structured diagnostics can share exit 2.
- 批次在写入阶段捕获中断时返回 130。强制终止可能留下 `.summary.json.pending`。保留原目录，仅在 `verify-batch` 核验正式摘要后读取结果。恢复原件后，沿用原清单预检并换新目录重跑。Never promote a pending file by hand.
- 逐循环清单的 `cases[].mapping_scope` 不能移入处理水清单。复核旧交付时保留旧摘要。若 `plan` 因工具变更返回 `STALE`，按[工作流记录](../piezocatalysis-lca-modeling/references/workflow-portability.md)核对依赖与审查请求，另选新运行目录。A changed generator can invalidate a workflow stage while its saved delivery still verifies.

## v2.6.0 → v2.7.0

现有 `/1` 和 `/2` 批次及单例交付沿用原格式。新增 `review` 生成独立的 `piezolca.research-review/1` 报告，不改写输入、复算结果或旧交付。保留旧环境和只读原件，在新目录[解压并校验](source-archive.md)。

Keep the previous installation and original evidence. [Verify the new archive](source-archive.md) in a separate directory. Existing `/1` and `/2` batches and single deliveries retain their formats. The new `review` command emits a separate report without rewriting the inputs, saved calculation or delivery.

### 迁移演练 / Migration exercise

在 v2.7.0 源码根目录运行，替换旧安装路径，两个输出目录必须尚未使用。按原清单分别生成一份 PC/PPC 合成批次，再用另一版本只读核验。

Run these shell commands from the v2.7.0 source root. Set the path to the extracted v2.6.0 root and choose two unused output directories. Each version builds the same synthetic batch and verifies the other version’s output.

```sh
OLD=/path/to/v2.6.0
CLI=piezocatalysis-lca-modeling/scripts/piezolca.py
PAIR=piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/paired-batch.json
python "$OLD/$CLI" batch "$OLD/$PAIR" --output-dir old-pair
python "$CLI" verify-batch old-pair
python "$CLI" verify-delivery old-pair/PPC/delivery
python "$CLI" batch "$OLD/$PAIR" --output-dir new-pair
python "$OLD/$CLI" verify-batch new-pair
```

两份 `summary.json` 的预期结果相同。PC 为 1.20 kWh/m³，PPC 为 1.25 kWh/m³，PPC 减 PC 为 +0.05 kWh/m³，绝对容差 1e-12 kWh/m³。仅比较达标交付水的运行用电。`lcia_status` 保持 `NOT_RUN`。

In both summaries expect PC at 1.20 and PPC at 1.25 kWh/m³. PPC minus PC is +0.05 kWh/m³ within 1e-12 kWh/m³ absolute tolerance. This checks operating electricity per cubic metre of qualifying water. It establishes neither measured savings nor an environmental ranking.

### 差异和回退 / Differences and rollback

- **编号 / IDs**　同一 UUID 的大小写和连字符变体按同一身份核对。检查重复过程和同一消费交换的重复绑定。整数 0 与文本 `0` 等价，空白仍为缺测。布尔或浮点编号应回查来源，勿截断。Equivalent UUIDs can reveal duplicates. Resolve them in a working copy. Zero is a valid exchange ID, blanks remain missing and boolean or floating-point IDs must be checked at source.
- **旧计算 / Saved calculations**　缺少连接摘要或总清单时，保留可核验的分项，勿手填摘要或把缺项补零。需要新证据时，另存一次已授权计算。If the original run omitted evidence for a live check, keep the partial findings. Generate any needed evidence in a separate authorized run. See the [input requirements](../piezocatalysis-lca-modeling/references/research-review.md).
- **回退 / Rollback**　保留两次运行的输入摘要、警告与异常退出码。切回旧安装和原始文件，按旧版核验。请勿将新增核验报告作为旧版输入。Retain both sets of digests, warnings and failures. Restore the previous installation with its original inputs. Keep the new report separate from legacy inputs.

## v2.5.0 → v2.6.0

1. 备份原软件、清单、输入原件、报告和交付目录。用原版本核验，保留摘要。Keep the original software and a read-only copy of the inputs, reports and deliveries. Verify them with their original version first.
2. 在独立目录[解压并校验](source-archive.md)。合法 `/1`、`/2` 批次沿用原格式。Use a separate installation. Keep raw bytes, including any UTF-8 BOM, and preserve paths relative to the original manifest.
3. 分开核验旧批次和新复算。使用同一份原清单，选择未使用的输出目录。Check the old batch with the new tool, then rerun into a fresh directory. Compare input hashes, quantities, units, warnings and comparison eligibility. Generator hashes can change between versions.

下例在 v2.6.0 源码根目录执行。将两个占位路径改为 v2.5.0 源码根目录和该版本 A13 已完成的批次目录。单例可单独使用 `verify-delivery`。Run from the v2.6.0 root with the old source tree and its completed A13 batch. The `paired-recheck` directory must be new.

```sh
ARCHIVED=/path/to/v2.5.0
SAVED=/path/to/old-pair
CLI=piezocatalysis-lca-modeling/scripts/piezolca.py
INPUT=piezocatalysis-lca-modeling/assets/examples/synthetic-paired-water-service/paired-batch.json
python "$ARCHIVED/$CLI" verify-batch "$SAVED"
python "$CLI" verify-batch "$SAVED"
python "$CLI" verify-delivery "$SAVED/PPC/delivery"
python "$CLI" batch "$ARCHIVED/$INPUT" --output-dir paired-recheck
python "$CLI" verify-batch paired-recheck
```

**复核差异 / Review differences**

- 单位换算后等浓度且等体积时，净去除为零，按去除量缩放的倍数未知。保留微小真实差值。Recheck old removal-based factors, including cumulative zero across cycles. Do not round small differences away.
- 映射 CSV 表头重复、行宽错误需回到原表修正。保留原件，为修订输入重建来源记录。Resolve ambiguous columns or malformed rows before IPC. Recheck reference exchanges and factors per impact category. Never edit stored digests to force a match.
- 对照电表编号和读数，核对每项负载只计一次。重新打开网页项目后审查旧报告与新输入的对应关系。Check meter grouping and select one basis per load. Regenerate reports after replacing a source file. Keep unknown catalyst losses separate from confirmed emissions.

**回退 / Rollback**　保留新旧输出。切回原版本，在另一空路径用原始输入重新生成。用原版核验旧交付，避免把新版报告混入旧批次。Retain both result sets. Use the old version with the original inputs in a third, unused directory. Older tools may not understand newer evidence fields. Investigate any discrepancy before using a result.

## Earlier upgrades / 历史升级路径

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
