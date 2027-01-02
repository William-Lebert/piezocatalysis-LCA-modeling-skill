# Changelog

## 2.8.7 — 2027-01-02

- A13 独立回放在多项证据缺失时核对补测建议的顺序、归属和原始依据，拒绝遗漏、重复和错引。
- A13 replay checks the order, scope and sources of follow-up recommendations when evidence is missing. It rejects omissions, duplicates and references to the wrong issue or input.

## 2.8.6 — 2027-01-02

- A13 独立回放核对诊断原因与已验证批次的一致性，拒绝将水量缺测改报为零，或将计量缺口指向错误的路线、水批次或处理记录。
- A13 replay checks diagnostics against the verified batch. It rejects missing water reported as zero and meter coverage gaps assigned to the wrong route, water batch or attempt.

## 2.8.5 — 2026-12-31

- A13 独立回放在组批前拒绝与清单不符的预检回包。核对筛查字段的路径和单位、原始阈值、分次计量及矩形情景补测依据。每次批次核验只计算一次清单摘要。
- A13 replay rejects mismatched preflight cases before building a batch. It checks source paths, units, original criteria, metering by attempt and evidence for conditional recommendations. Each batch verification hashes the manifest once.

## 2.8.4 — 2026-12-31

- 引用提取误传目录时提示使用原始 ZIP。A13 回放接受大写十六进制摘要，避免将安装文件变更误报为 ZIP 摘要不符。
- Citation extraction asks for the original ZIP when given a directory. A13 replay accepts uppercase hexadecimal digests and reports installation changes separately from ZIP digest mismatches.

## 2.8.3 — 2026-12-31

- A13 独立回放现在区分多余的 Python 字节码、文件变更和其他额外文件，并提示如何从已核准的 ZIP 恢复。保留完整文件校验。
- A13 replay distinguishes extra Python bytecode from modified or unexpected files and explains how to recover from a verified ZIP. All installation files remain subject to verification.

## 2.8.2 — 2026-12-31

- 修复 A13 独立回放接受错误持平点、区间端点和补测方向的问题。无范围时不接受域内判定。`screen-pair` 的计算和输出保持不变。
- The A13 replay now rejects inconsistent break-even evidence, interval bounds, conditional directions and root membership claims without a domain. The `screen-pair` calculation and output are unchanged.

## 2.8.1 — 2026-12-31

- `screen-pair` 现在按规格原始十进制数检查区间顺序、精确持平和用电差方向，避免先转浮点数丢失末位。方向容差仍为 10⁻¹² kWh/m³。
- `screen-pair` now uses the original decimal values to check interval order, exact break-even and the direction of the electricity difference. The direction tolerance remains 10⁻¹² kWh/m³.

## 2.8.0 — 2026-12-30

### 自 v2.7.0 以来 / Since v2.7.0

- 新增只读 `screen-pair`。核对完整处理水批次、配对服务、终端样品和电表覆盖后，按每立方米合格净交付水报告 PPC 减 PC 的运行用电差。证据不足时保留已知分项和补证线索。
- 给出持平条件。按明确允许的组合检查反转，保留离散点的配对关系。补测建议可追溯到原件和条件范围。
- 从统一操作定义生成离线能力声明。原七条命令保留既有接口。提供双语任务示例、独立调用回放、源码包与可安装的 Skill 包。
- 纳入下列维护修复，涵盖布尔与数值类型、交换编号、隔离解释器和历史交付核验。

The read-only `screen-pair` command checks a complete water batch and the evidence for the selected pair. It reports PPC minus PC operating electricity per qualifying cubic metre, identifies missing records and tests break-even conditions under declared assumptions. Discrete observations stay paired.

The new capability file describes eight offline operations. The original seven keep their interfaces. Both packages include bilingual routes and an independent replay example. The maintenance fixes below cover type checks, exchange IDs, isolated Python and saved deliveries.

[适用范围与合成对照 / Scope and synthetic checks](docs/RELEASE_VALIDATION.md) · [迁移与回退 / Migration and rollback](docs/migration-notes.md)

## 2.7.10 — 2026-12-28

- 修复剩余 24 个独立脚本在隔离模式下找不到同目录模块的问题。全部 47 个入口可直接查看帮助，无需修改嵌入式 Python 配置。历史交付继续按原摘要核验。
- Fixed sibling imports for 24 more standalone scripts under isolated Python. All 47 entry points now show help without changes to the embedded interpreter configuration. Existing deliveries retain their original verification hashes.

## 2.7.9 — 2026-12-27

- 修复隔离解释器直接运行循环模型计划、领域审查及情景套件时无法加载同目录依赖的问题。无需调整嵌入式 Python 配置。
- Cycle model planning, domain review and scenario suites now load sibling modules when run directly under isolated Python. No changes to the embedded interpreter configuration are required.

## 2.7.8 — 2026-12-27

- 修复隔离解释器直接运行清单缩放、清单交接、映射审查和映射覆盖核对时找不到同目录依赖的问题。缩放脚本摘要已更新，恢复旧前景计划前需重新核对审批。
- Inventory scaling, inventory handoff, mapping review and mapping coverage now load sibling modules under isolated Python. Review existing foreground approvals again because the scaling script digest changed.

## 2.7.7 — 2026-12-27

- 修复隔离解释器直接调用 backend_contract.py、workflow_state.py 和 research_delivery.py 时找不到同目录模块的问题。无需更改 Python 配置。
- 保持工作流恢复时前景子进程的隔离设置，修复实验前景构建入口。构建脚本摘要已更新，旧计划需重新核对审批。
- Direct capability queries, workflow plans and research deliveries can now load sibling modules under isolated Python without interpreter configuration changes.
- Foreground builds now preserve isolation on resume. Review existing plans again because the builder digest changed.

## 2.7.6 — 2026-12-27

- 修复隔离模式下统一入口 `piezolca.py` 无法加载同目录模块的问题。七个子命令共用一次路径设置，Windows 嵌入式 Python 无需修改 `._pth`。
- All seven `piezolca.py` commands now load sibling modules through one entry-point fix under isolated Python. The Windows embeddable distribution needs no `._pth` changes.

## 2.7.5 — 2026-12-27

- 修复 Windows 嵌入式 Python 默认隔离模式下直接运行 `cyclic_foreground.py` 和 `plot_data.py` 时无法导入同目录模块的问题。无需修改解释器配置。
- Direct calls to `cyclic_foreground.py` and `plot_data.py` now find sibling modules under isolated Python, including the default Windows embeddable distribution. No interpreter configuration change is needed.

## 2.7.4 — 2026-12-27

- 阶段贡献图与情景核验共用前景交换索引。显式编号必须在指定过程内匹配，拒绝同过程重号和非整数报告编号。旧绑定省略编号时仍要求唯一匹配。
- Stage plots and scenario checks now match exchanges by process and internal ID. They reject duplicate IDs within a stage process and non-integer report IDs. Legacy bindings without an ID still require a unique match.

## 2.7.3 — 2026-12-26

- 情景绑定、套件重放与阶段贡献图拒绝用 0 或 1 代替方向标记。情景核验拒绝布尔型用量和交换编号。复用已核对的前景，保留历史等值数字写法。新交付记录共享校验模块的 SHA-256。
- Scenario bindings, suite replay and stage contribution charts reject numeric substitutes for direction flags. Scenario checks reject booleans in amounts and exchange IDs. Suite verification reuses the validated foreground and preserves equivalent legacy numbers. New delivery manifests include the shared validation module’s SHA-256.

## 2.7.2 — 2026-12-26

- 科研交付组包时，功能单位、映射、审查报告、情景及图表中的布尔标记不能再与 0 或 1 互换。核验原始规格与重放规格时也区分布尔值和数字。`/1` 仍接受数值相等的整数和浮点数，`/2` 的严格比较规则不变。
- Research delivery now rejects boolean–number substitutions in functional units, mapping records, reviews, scenarios and plot data during assembly, and when comparing original and replay specifications. Equivalent integers and floats remain compatible in `/1`. Strict `/2` checks are unchanged.

## 2.7.1 — 2026-12-26

- 科研交付组包时，覆盖报告里的嵌入计算和热点摘要必须区分布尔标记与数值。历史计算仍接受数值相等的 `1` 和 `1.0`，处理水批次摘要仍严格区分数字类型和正负零。
- Research delivery assembly now distinguishes booleans from numbers in the embedded calculation and hotspot summary. Legacy calculations still accept equal numeric values such as `1` and `1.0`. Treated-water batch summaries retain strict number types and signed zero.

## 2.7.0 — 2026-12-25

### 自 v2.6.0 以来 / Since v2.6.0

用 `piezolca.py review` 一次查看实验缺测、已保存的绝对 LCIA 和逐过程贡献。按需接入本机 openLCA，只读核对供应方和指定流的表征因子。报告保留输入摘要、问题位置和处理建议。某项证据无法核验时，仍可查看独立分项。

- 过程、流和影响类别按 UUID 身份匹配。重复过程、冲突连接及重复绑定会触发拒绝或复核。交换编号 0 仍可查询，缺号保留为未核验。
- 分开报告类别清单不可用、类别不属于方法、缺少因子、多重匹配和显式零。已保存结果、实时计算与热点分析按原始贡献统一核对，合计不符时隐藏占比。空白或非文本的影响类别单位须复核。
- 释放回包丢失后，原客户端可在后续计算时复查。已结束的结果连续两次明确查无后停止追问，仍可能迟到的结果继续跟踪。原失败原因保留。
- 仓库中的工作台增加设备计量覆盖、跨设备读数重叠、逐次选源和催化剂复用检查。网站独立交付。感谢 jia1ovo 对映射、连接审查和网站依赖维护的贡献。

Use `piezolca.py review` to inspect experimental gaps, saved absolute impacts and process contributions together. Optional read-only openLCA queries check providers and selected characterization factors. The report records input digests, locates issues and suggests next steps. Independent findings remain available when another check is blocked.

- Match process, flow and category UUIDs consistently. Reject or flag duplicate processes, competing links and repeated bindings. Exchange ID zero is valid. A missing ID remains unchecked.
- Distinguish an unavailable category list from an excluded category, and missing factors from multiple matches or explicit zero. Saved results, live calculations and hotspots use the same signed contribution check. Mismatches suppress percentages. Blank or non-text impact units require review.
- After a lost disposal response, the same client can recheck the ID on a later calculation. Two explicit absence replies retire a settled result. Unsettled IDs remain under observation and the original failure stays recorded.
- The repository workbench adds meter coverage, overlapping readings across devices, per-run source selection and catalyst reuse checks. The website ships separately. Thanks to jia1ovo for mapping, link review and website dependency updates.

[操作手册 / Manual](USER_MANUAL_BILINGUAL.md) · [迁移与回退 / Migration and rollback](docs/migration-notes.md) · [合成验证与限制 / Synthetic validation and limits](docs/RELEASE_VALIDATION.md)

## 2.6.9 — 2026-12-24

- Result coverage now matches equivalent process and flow UUIDs across link records. Duplicate or incomplete links remain visible for review. Reports retain the original identifiers.
- 结果覆盖报告按 UUID 核对过程和流。大小写或连字符写法不同不再导致漏连，重复连接和同流缺号记录仍提示复核，报告保留原始标识。
- The CLI and Python API reject duplicate process references. A damaged flow reference with a matching link stays in the review count. Reused exchange numbers in distinct processes remain valid.
- 命令行和 Python 接口均拒绝重复过程引用。流引用受损时，能按过程和交换编号定位的连接保留在待审清单中。不同过程仍可使用相同交换编号。
- Updated SVGO selector dependencies for the website build. 网站构建更新了 SVGO 的选择器依赖。

## 2.6.8 — 2026-12-21

- Foreground checks now look up exchange ID 0 and detect duplicate bindings consistently across integer and text inputs. Missing IDs remain unchecked. Result coverage flags missing or mistyped native IDs and ambiguous flow matches for review.
- 前景映射统一核对整数 0 和文本“0”，混用时仍能识别重复绑定。缺测仍为未核验。结果覆盖报告将原生编号缺失、类型异常或流匹配不明确的记录标为待复核。

## 2.6.7 — 2026-12-21

- Direct Python calls to foreground link checks now reject floating-point and boolean exchange IDs before conversion. Integer IDs and existing CSV mappings remain compatible.
- Python 直接调用前景连接核验时，转换前拒绝浮点和布尔交换编号，避免小数被截断后误连供应方。整数编号和历史 CSV 映射保持兼容。

## 2.6.6 — 2026-12-21

- Provider checks now reject malformed product system links (contributed by jia1ovo). Equivalent process and flow UUIDs share one lookup, so duplicate or competing links cannot be hidden by formatting. Conflicting reference types and non-integer exchange IDs require review before reporting linked amounts.
- 供应方核验拒绝畸形产品系统连接记录，感谢 jia1ovo 的贡献。按 UUID 识别同一过程和流，避免因写法差异漏掉重复或竞争连接。引用类型冲突或交换编号非整数时，相关用量留待复核。

## 2.6.5 — 2026-12-20

- Batch calculations, the openLCA adapter and coverage matrices now check category references by UUID and reject ambiguous method lists. A failed batch preflight preserves each sample's reason. Mapping audits reuse the factor index for equivalent requests within one audit.
- 批量复算、openLCA 适配器和覆盖矩阵统一按 UUID 核对影响类别，拒绝无效或重复的类别引用。批次预检失败时逐样本记录原因，保留原有无效样本。映射审计在单次请求内复用同一类别的表征因子索引。

## 2.6.4 — 2026-12-20

- Mapping coverage now distinguishes an unavailable category list from a valid list that excludes the category (contributed by jia1ovo). Equivalent category UUIDs share one detail lookup per audit. Invalid references require review without interrupting process and link checks.
- 映射覆盖审计区分类别清单不可用和有效清单中无该类别，感谢 jia1ovo 的贡献。同一类别 UUID 的不同写法在一次审计中共用一次明细查询。引用无效时提示复核，过程与连接检查继续。

## 2.6.3 — 2026-12-19

- Match inventory rows and LCIA factors by flow UUID in both coverage reports. Uppercase and compact forms now retain all matching rows in their original order. Selecting the same flow twice is rejected.
- 单类别覆盖报告与 LCIA 覆盖矩阵统一按流 UUID 匹配清单和表征因子。大写和无连字符写法均保留全部匹配行及原顺序，重复选择同一流会被拒绝。

## 2.6.2 — 2026-12-19

- After an unconfirmed disposal of a settled, ready openLCA result, stop polling its ID after two consecutive explicit absence replies. Keep checking unsettled calculations for late results. The original sample remains failed.
- openLCA 结果已就绪且调度已结束时，若释放未获确认，连续两次明确查无记录后停止复查该 ID。调度状态未确定的结果继续追踪，原样本仍记为失败。

## 2.6.1 — 2026-12-19

- When disposal of a ready openLCA result is unconfirmed, the same client rechecks its ID after a later calculation. It retries disposal only for a matching, ready result that is no longer scheduled and has no error. The original sample stays failed.
- 已就绪的 openLCA 结果释放未获确认时，原客户端在后续计算完成后复查。仅对 ID 相符、就绪、已停止调度且无错误的结果补发释放。原样本保留失败原因。

## 2.6.0 — 2026-12-18

Since 2.5.0, the workbench traces meter readings and catalyst balances from a source table to a reviewed project. The Skill checks mapping inputs, provider references and characterization factors before relying on them. Batch calculations preserve the failing sample’s error and can release a late result on a subsequent calculation.

See the [claims and evidence](docs/RELEASE_VALIDATION.md), [operating instructions](USER_MANUAL_BILINGUAL.md) and [upgrade checks](docs/migration-notes.md). The scope covers research software and synthetic examples. Cite the exact source revision when reproducing a run before archival.

从用户表格到前景清单，工作台可按电表编号核对用电，追踪催化剂回收缺口。连接和复算环节检查供应方、参考交换及表征因子。超时样本保留原始错误，同一客户端后续计算可触发迟到结果的二次释放。验证范围限于科研软件及已核对的合成案例。

### Changes / 详细变更

- Recheck unsettled openLCA results when a later calculation finishes on the same client. Release matching late results without reading their impacts or changing the original timeout error.

- Map meter IDs in both workflow languages and locate readings skipped during continuity checks. Carry the verified single-run catalyst balance and outstanding disposal evidence from Quick Audit through Guided LCA and background checks. Matching projects can add these notes to contribution figures without changing inventory or result data.

- Compare table-based Quick Audit and Guided LCA plans for the same run, including treatment electricity at each target. Flag repeated or overlapping meter intervals, gaps and backward readings without adjusting inputs or replacing reports.

- Match characterization factors by flow UUID within each impact category during batch preflight and coverage checks. Equivalent UUID spellings can no longer hide a duplicate. The coverage matrix keeps unaffected categories visible when factor data is unreadable.

- Compare net electricity against paired meter readings before preparing a workflow. Save table-based Quick Audit and Guided LCA projects locally and verify the original table, regenerated inputs and reports before restoring them.

- Validate the root reference exchange before scaling foreground amounts. Keep verified links visible when the demand basis is invalid, and isolate malformed flow or unit metadata to the affected mapping row.

- Isolate invalid impact factor flow IDs to their category and detect duplicate factors across equivalent UUID formats. Thanks to @jia1ovo for the factor index and category isolation checks.

- Calculate treatment electricity from paired meter readings in the bilingual workbench. Block cumulative readings mapped as consumption, preserve experimental conditions and the original file digest, and flag stale reports when conditions change.

- Keep the Quick Audit preview on the run being edited. Fill missing meter readings in the mapped Wh or kWh unit and carry their source into Guided LCA. Recorded zeros and the original table are preserved.

- Keep malformed reference exchanges out of cycle model plans without losing subsequent rows. Foreground link checks now reuse the exchange and links selected for each row.

- Check the provider’s reference exchange before confirming an openLCA link. Malformed consumer exchange lists now produce a review status and leave other checks available.

- Keep malformed openLCA reference exchanges visible for review and prevent their selection without blocking valid alternatives. Thanks to @jia1ovo for the shared reference exchange checks. Coverage checks also require boolean directions before reporting matching metadata or a provider link.

- Let Quick Audit and Guided LCA use per-run meter readings or power and duration for treatment electricity. Keep censored effluent observations as explicit LOD or LOQ limits and show the apparent removal interval without imputing a value.

- Exercise foreground batches in the default test suite using a synthetic loopback server. The checks cover failed disposal, preservation of the original calculation error, and unchanged impacts and inventory for later samples.

- Reject duplicate JSON keys and conflicting non-null results and errors in openLCA replies. A deeply nested reply now reports the affected IPC method so a foreground batch can record the failed sample and continue.

- Handle missing openLCA providers consistently in the CLI and Python API. With `--foreground-mapping`, an entity lookup returning JSON-RPC 404 leaves the provider for review. A missing product system, HTTP failure or other IPC error still stops the calculation.

- Check all mapping queries before starting or connecting to openLCA. Invalid activity IDs, searches and process UUIDs now stop the request before any database access. Thanks to @jia1ovo.
- Check process descriptor IDs, names and locations before mapping review reads process details. Candidate search and mapping review share the same checks and continue to accept missing or null fields. Thanks to @jia1ovo.

- Link reports now include a digest of the product system and inspected processes. For read-only calculations, the optional `--foreground-mapping` CSV enables a before-and-after check and binds the resulting JSON to the matching connection report. Existing calculations without this option retain their original fields and behavior.

- Reject incorrectly typed text and direction fields in mapping review observations before export. Diagnostics identify the candidate and field. Optional observations can still be null. Thanks to @jia1ovo.

- Recheck the selected candidate's process, reference flow, flow property, unit, dataset unit, geography and direction when finalizing a mapping review, instead of relying only on the stored issue list. A missing or invalid value names the activity and process and writes no export; unselected candidates may keep null observations.

- Keep mapping IDs and foreground units consistent with the inventory when mapping review reports contain extra database metadata. Reject malformed review structures before exporting files and identify the affected field. Thanks to @jia1ovo.

- Check Windows device names in batch case IDs and workflow paths without `PurePath.is_reserved()`, which is deprecated in Python 3.13 and removed in 3.15. Accepted and rejected names are unchanged.

- Protect existing cyclic inventory files and check both CSV and manifest before reporting success. On failure, preserve the first error, remove only this run's unchanged files and report any remaining paths. Filesystems without hard links use exclusive creation in place. The two files are not committed as a single atomic operation.

- Add optional model reference and exchange quantities to read-only foreground link reports for fixed treatment and preparation processes. Existing link statuses and CLI arguments are unchanged.

- Reject a mapping query document or entry that is not a JSON object before launching openLCA or connecting to IPC. The diagnostic identifies the document or entry, and no report is written. Thanks to @jia1ovo.

- Preserve CSV record endings and quoted line breaks in dataset candidate reports on Windows. Direct invocation of `dataset_candidates.py` also finds its sibling modules under isolated Python, including the Windows embeddable distribution.

- Compare concentrations and balance pollutant masses before rounding. Equal concentrations at equal volumes and cycles with zero net removal no longer generate a treatment multiplier. Recheck past results with unexpected scaling or reversed concentrations near zero removal.
- Reject duplicate column names and rows with the wrong number of fields in foreground link mappings before contacting openLCA. A second provider column could previously override the first and report a false match.
- Reject invalid process descriptor field types before matching dataset candidates. Offline and IPC reports now identify the descriptor and field when `@id`, `name` or `location` contains a non-string value other than `null`. Missing fields remain supported.

## 2.5.0 — 2026-12-13

- Assemble local cyclic or treated-water cases in the bilingual workbench. Export the existing batch formats with SHA-256 digests of the original input bytes and explicit PC/PPC pairs.
- Preflight batch inputs without writing results. Import locally verified evidence to review case failures and comparability against the exported manifest.
- Hand mapped experimental tables to Quick Audit and Guided LCA. Keep source columns, units, and numeric precision available for review.
- Export treatment-target foreground mappings and verify selected openLCA exchange links against the original foreground digest.
- Preserve a batch draft and its evidence when replacement inputs cannot be read. Invalidate prior evidence after a successful replacement.
- Plot openLCA workbooks in the bilingual workbench. Export bar, line, Sankey, radar and rose charts as PNG or SVG while preserving the original workflow draft.
- Document contribution, conduct, accessibility, and private security reporting. Add GitHub issue and pull request templates.

## 2.4.18 — 2026-12-12

- Reject duplicate JSON keys in offline process descriptors before screening dataset candidates.
- Accept UTF-8 descriptors with an optional BOM and report excessively nested JSON as an input error. Thanks to jia1ovo.

## 2.4.17 — 2026-12-11

- Reject duplicate fields and unsupported encodings in mapping coverage requests before starting openLCA or creating an IPC client. Accept UTF-8 with an optional BOM. Thanks to jia1ovo.

## 2.4.16 — 2026-12-11

- Reject duplicate JSON keys in model plans used for delivery and stage plots, and in research delivery specifications and verification manifests. Keep SHA-256 digests tied to the original bytes.

## 2.4.15 — 2026-12-11

- Reject duplicate JSON keys in mapping review queries, collected reports, and decision records used for research delivery. Preserve SHA-256 digests of the original input bytes.

## 2.4.14 — 2026-12-11

- Reject duplicate keys in archived inventory manifests during scenario suite summaries and replay preflight. Keep UTF-8 BOM compatibility and verify the original byte digest.

## 2.4.13 — 2026-12-10

- Reject duplicate keys in inventory manifests used by scenario workflows. Accept UTF-8 with or without a BOM and record the SHA-256 of the original bytes used to parse each manifest.
- Compute SHA-256 for inventory, mapping, and assignment CSV files from the same bytes used to parse their rows.

## 2.4.12 — 2026-12-10

- Reject duplicate JSON keys in scenario suite capture, replay, and summaries. Preserve support for archived foregrounds with a UTF-8 BOM and continue checking the SHA-256 of the original bytes.

## 2.4.11 — 2026-12-09

- Reject duplicate JSON keys in bound and cycle scenario comparisons. Hash the same input bytes used for comparison and retain the foreground digest recorded during capture.

## 2.4.10 — 2026-12-08

- Reject duplicate JSON keys in model specifications and backend requests. Report the ambiguous field and retain SHA-256 digests of the original input bytes.
- Keep browser checks for local calculators and data import focused on unexpected HTTP requests. Exclude only the declared same-origin favicon when the browser retrieves it as a resource.

## 2.4.9 — 2026-12-08

- Use the existing concentration unit factors for treated-water threshold checks. Avoid rebuilding the general unit table for each exact or censored sample while preserving exact comparisons and delivery output.

## 2.4.8 — 2026-12-08

- Convert each treated-water sample concentration or censoring limit exactly once after validating its quantity and evidence. Preserve threshold decisions and saved delivery bytes.

## 2.4.7 — 2026-12-08

- Encode treated-water delivery JSON in groups to reduce peak allocation while preserving the saved bytes and existing verification checks.

## 2.4.6 — 2026-12-07

- Compare verified treated-water case summaries without serializing them again. Preserve exact JSON number types, signed zero, and the existing artifact digest checks.

## 2.4.5 — 2026-12-07

- Compute the rebuilt inventory CSV digest once for treated-water inventory metadata and the delivery manifest. Verification still hashes the retained delivery CSV independently.
- Withhold observed PC/PPC operating electricity differences when an unverified terminal sample excludes water from qualifying delivery. Retain route results and explicitly declared scenario comparisons.

## 2.4.4 — 2026-12-07

- Reuse the SHA-256 calculated from the retained foreground bytes when rebuilding a treated-water delivery. Batch verification still checks the separately stored delivery copy against that digest.

## 2.4.3 — 2026-12-07

- Reuse the manifest already read by `verify-delivery` when verifying a legacy `/1` research delivery. Keep artifact and replay checks in the existing verifier.

## 2.4.2 — 2026-12-07

- Verify a treated-water research delivery with one read per packaged file. Reuse the manifest selected by the CLI and the digest of the foreground input used to rebuild the delivery.

## 2.4.1 — 2026-12-06

- Withhold the paired operating electricity difference when an observed batch relies on scenario or proxy values for terminal delivery volume or counted electricity. Identify the affected water batch, meter, or calculation input while retaining the individual route results.

## 2.4.0 — 2026-12-06

- Build treated-water foregrounds per cubic metre of qualifying final delivery, preserving the declared service, sampling and shutdown records, rework, and unavailable quantities.
- Allocate preparation to new dry catalyst charges and count aggregate and component meter readings once within their declared coverage.
- Add opt-in foreground batch and research delivery format `/2` for paired PC and PPC operating electricity, with read-only delivery verification and fresh-directory recovery. Keep batch format `/1` available for existing projects.

## 2.3.7 — 2026-12-06

- Add PC and PPC hand-check fixtures for A8–A9 rework, terminal delivery, missing or zero net volume, and invalid links ahead of the v2.4.0 implementation.

## 2.3.6 — 2026-12-06

- Add paired PC and PPC fixture data and hand-check results for sampling, shutdown, final water delivery and operating electricity ahead of the v2.4.0 implementation.

## 2.3.5 — 2026-12-05

- Fix effluent threshold comparisons at unit boundaries for exact concentrations, detection limits and quantitation limits. Preserve indeterminate results when a limit exceeds the threshold or the measurement is missing.

## 2.3.4 — 2026-12-05

- Check explicitly declared pollutants in treatment comparisons and reject missing or conflicting declarations. Preserve the legacy comparison decision when every case omits the field.

## 2.3.3 — 2026-12-05

- Check reported failures against saved case outputs and verify new failure reasons and observed input digests against a separate batch failure record.

## 2.3.2 — 2026-12-05

- Check saved batch delivery status and file verification results against the verified delivery, including the file count and the scope of the integrity check.

## 2.3.1 — 2026-12-05

- Require the verified delivery inventory and its metadata to match the expected batch paths as well as the SHA-256 digests of the batch copies.

## 2.3.0 — 2026-12-05

- Verify saved batches and their case deliveries with the read-only `piezolca.py verify-batch` command. Check case files, input digests, derived summaries and comparability against the retained evidence.
- Keep case failures traceable and preserve existing outputs. Publish the complete summary after staging and use the original manifest to retry in a fresh directory.
- Reuse the verified artifact paths and SHA-256 digests during batch verification, reading each delivery manifest and packaged foreground input once.

## 2.2.9 — 2026-12-05

- Verify saved batch summaries against the foreground report's system boundary, inventory row count, unknown amount count and warnings.

## 2.2.8 — 2026-12-04

- Check saved batch summary functional units, electricity totals and comparability against the verified case data. Preserve unknown electricity totals as `null`.

## 2.2.7 — 2026-12-04

- Check each saved batch case's foreground report, inventory CSV, inventory metadata and input snapshot alongside its research delivery. Report missing or changed case files during read-only batch verification.

## 2.2.6 — 2026-12-04

- Verify saved foreground batches against the copied manifest and the retained case deliveries with the read-only `piezolca.py verify-batch` command. Report recorded case failures separately from incomplete output.

## 2.2.5 — 2026-12-04

- Publish the batch summary only after the complete JSON has been written to a staging file. An interrupted write can leave staging data for diagnosis.

## 2.2.4 — 2026-12-04

- Report the original batch write error or interruption alongside cleanup errors and affected paths. Interrupted batches exit with status 130.

## 2.2.3 — 2026-12-04

- Roll back newly created batch artifacts when writing the batch manifest copy or summary fails, so the original manifest can be retried in a fresh directory.

## 2.2.2 — 2026-12-04

- Reject a foreground batch output directory that would contain a declared case input, so a rerun cannot silently reuse a file produced by the same batch.

## 2.2.1 — 2026-12-04

- Keep foreground batch cases running after a delivery CSV read error. Record both the expected and observed source SHA-256 for a failed case when its input was read.

## 2.2.0 — 2026-12-04

- Add `piezolca.py batch` to run and verify a digest-bound batch of cyclic foreground inventories and research deliveries. Record case failures, missing quantities and comparability checks.

## 2.1.9 — 2026-12-04

- Reuse the inventory handoff conversion check when finalizing candidate mappings. Reject density conversion overflow and underflow before exporting or assembling a research delivery.

## 2.1.8 — 2026-12-04

- Use the same strict decision CSV reader for candidate finalization and research delivery. Reject extra cells, missing cells and malformed quotes before writing outputs.

## 2.1.7 — 2026-12-04

- Require the model plan to preserve the reviewed exact, proxy or constructed mapping classification when assembling a research delivery.

## 2.1.6 — 2026-12-04

- Check that the background database, version and system model declared for a selected candidate agree with the decision record and delivered model plan.

## 2.1.5 — 2026-12-03

- Check that the research delivery uses the reviewed conversion, density and source evidence when it includes both candidate decisions and a model plan.

## 2.1.4 — 2026-12-03

- Apply the same sourced density conversion check during candidate discovery and inventory handoff. Keep the mapped amount unresolved when a density source is missing or still a placeholder.

## 2.1.3 — 2026-12-03

- Reject malformed quoted CSV fields before foreground validation or scaling can silently omit inventory rows.

## 2.1.2 — 2026-12-03

- Retry interrupted openLCA status connections within the existing cleanup deadline and report disposal acknowledgements separately from unconfirmed settlement.

## 2.1.1 — 2026-12-03

- Retry one failed openLCA status query within the existing cleanup deadline before disposing a scheduled result.

## 2.1.0 — 2026-12-02

- Screen comparable engineering scenarios against sourced absolute LCIA targets, with per-category results and explicit unresolved cases.
- Add a reproduction record for the public synthetic piezocatalysis, photocatalysis and piezo-photocatalysis comparison.

## 2.0.4 — 2026-12-02

- Reject reused openLCA result IDs across successful sample rows before paired LCIA or global sensitivity analysis.

## 2.0.3 — 2026-12-02

- Keep design targets unresolved when an evaluated checkpoint contradicts the decision implied by an affine segment's endpoints.

## 2.0.2 — 2026-12-02

- Publish the checked source ZIP and manifest together without replacing a concurrently reserved path, so a failed build can be retried at the same path.

## 2.0.1 — 2026-12-02

- Preserve Unicode paths for synthetic openLCA databases through Jython decoding and Windows Java argument conversion.

## 2.0.0 — 2026-12-01

- Reuse openLCA model descriptors within each foreground uncertainty batch and request only the impact totals and inventory required by its report.
- Document reproduction commands, platform CI and actual openLCA IPC coverage, and the QEMU default-startup limitation.
- Enforce workflow dependency and approval boundaries when paths differ only in case or Unicode representation.
- Document upgrades and rollback from v1.9.0 for saved deliveries and portable workflow state.
- Add a fictional PZC, PC and PPC comparison with shared context, hand checks and a runnable foreground example.
- Add a read-only CLI for environment diagnostics and existing portable workflow plans.
- Add portable workflow state with explicit dependencies, read-only invalidation reports, verified legacy migration and optional offline foreground resume with a human approval gate.

## 1.9.0 — 2026-11-30

- Keep Git source archives byte-stable under Windows line-ending preferences and make the scheduled-result cleanup regression independent of clock resolution.
- Add a bilingual quick start, synthetic case library and tool index. Document authorized reproduction, the direct upgrade and rollback, and the evidence available for a software paper.
- Document the direct upgrade and rollback from v1.8.0, with legacy delivery, inventory and openLCA regression evidence.
- Add an optional model and backend capability contract with offline planning, explicit openLCA binding and read-only absolute LCIA. Document the standalone Brightway example and manual SimaPro scope.
- Screen comparable engineering LCIA with unweighted Pareto comparisons, separate sourced cost and prospective views, and explicit missing metrics.
- Bind explicit engineering quantities and power density to cyclic foregrounds, preserving measurement range and optional fixed-model openLCA results.
- Derive category-specific minimum dry yield and maximum preparation electricity from verified single-parameter openLCA runs and explicit physical domains.
- Evaluate catalyst stopping points through cyclic foreground and openLCA, keeping dry-mass balance, terminal fate, censored observations and category optima traceable.
- Analyze single-parameter break-even points within checked piecewise-affine or complete integer domains, with absolute LCIA and traceable openLCA verification.
- Report per-category advantage probabilities and observed rank reversal from comparable paired absolute LCIA, with explicit ties, missing outcomes and conditional score intervals.
- Add global variance-based sensitivity for finite independent inputs and linked paired LCIA, with explicit assumptions, exclusions and conditional intervals.
- Propagate validated joint foreground samples through actual openLCA calculations for the supported single-process model, preserving absolute impacts, input provenance and per-sample failure reasons.
- Run paired empirical draws through the existing foreground builders with shared variables, reproducible seeds, and explicit failures.
- Add versioned registration for model-bound uncertainty parameters, validated distributions and dependencies, and traceable deterministic settings for missing data.
- Add guidance for validating ML-assisted literature extraction, measurement prioritization and LCIA scenario screening against existing evidence and engine results.
- Continue calculable LCA stages with partial evidence. Record conditional model scope, claim-level confidence and the basis for each uncertainty range through delivery.
- Document real-case intake and reviewer sign-off, with independent mass and energy anchors and synthetic regressions for missing observations, censoring and catalyst mass balance.
- Clarify the four Agent task routes and human review gates. Block comparative rankings when declared functional-unit types conflict or are incomplete, and preserve missing LCIA as a gap in delivery-only requests.
- Add a local source archive builder that checks committed paths, scans credentials and writes a detached SHA-256 manifest.
- Check openLCA disposal acknowledgements against the requested result ID and preserve both cleanup errors when settling and disposal cannot be confirmed.
- Restrict structural model validation to the published schema and reject non-finite JSON numbers, boolean calculator inputs and evidence conversions that round a nonzero source to zero.
- Add Linux standard-library test jobs for Python 3.11 and 3.12 and document the scope of optional rendering and external-engine checks.
- Distinguish archived software citations and historical validation from current development, and check release metadata consistency in the existing test suite.

## 1.8.0 — 2026-11-27

- Reduce repeated work in openLCA 2.7.0 scenario reruns. The verified macOS guard uses indexed snapshot reads and bounded reuse of descriptors, result references and characterization-factor rows. Upstream queries cover larger or ambiguous selections.
- Dispose of timed-out IPC results after scheduled work settles. Bound that cleanup wait and report when the server has yet to settle.
- Verify stable LCIA, contribution, inventory and snapshot outputs with the timed scenario rerun entry point. Use the same fictional 33-supplier database to check manual IPC and result disposal after recovery on Windows and macOS.
- Check research-delivery artifacts against their replay specification. Preserve original digests on older captures and assemble complete deliveries before publishing the output directory.

## 1.7.9 — 2026-11-27

- Add a single local entry point for timed scenario reruns and exact LCIA, inventory and snapshot comparison across two Skill copies. [Benchmark guide](docs/openlca-regression-benchmark.md)
- Verify the descriptor lookup fallback on a real openLCA fixture with 33 linked suppliers.
- Shorten the README and align its software citation with the formal Zenodo archive.

## 1.7.8 — 2026-11-27

- Reuse bounded raw characterization-factor rows for matching impact categories in the verified local openLCA guard. Run the upstream factor evaluation for each calculation, with the original scan for large or ambiguous selections.

- In the verified local openLCA guard, look up product-system technology descriptors by ID using the existing bounded lookup.
- Reuse foreground and snapshot digests within a capture and validate each bundle once per scenario-suite rerun.

## 1.7.6 — 2026-11-26

- Apply the calculation readiness budget to openLCA IPC status polling, discard ready responses received after the deadline, and attempt to dispose of the result after a timeout.
- Validate the readiness budget before making calculation IPC calls, including when a saved scenario suite supplies the value.

## 1.7.5 — 2026-11-24

- Reuse result-reference metadata in the verified local openLCA guard for up to 32 calls per worker and database, while encoding each calculation's values separately.
- Verify repeated calculations in the same guarded session produce fresh LCIA impacts and contributions.
- Look up a small number of openLCA descriptors by ID in the verified local guard, with the upstream full map used for larger reference sets.
- Reuse a bounded set of entity responses within a guarded scenario suite. Read the product system and its parameters before and after each calculation, and use fresh reads for external IPC.

## 1.7.3 — 2026-11-22

- Use indexed exchange ID lookups for product-system snapshots in the verified macOS openLCA 2.7.0 launcher. Preserve both snapshot reads, upstream JSON output, and the original query for larger exchange sets and other compatible builds.

## 1.7.2 — 2026-11-22

- Validate the exact files included in a research delivery and publish the complete directory in one step. A failed assembly can be retried at the same output path.
- Require an evidence specification and report for attached evidence sources. Check portable artifact names and reject symbolic links when verifying a package.
- Look up foreground activity bindings and exchange IDs directly, preserve support for older bindings without exchange IDs, and reject duplicate IDs within a foreground process.

## 1.7.1 — 2026-11-21

- Read mapped openLCA processes and location codes by ID. Reuse the process snapshots already captured on each side of a scenario calculation.
- Index selected LCIA factors and calculated inventory entries once per audit. Keep each flow's factor status, reference basis and inventory occurrences.
- Verify complete research deliveries against their replay specification, including evidence sources, result tables and plots. Keep older scenario captures usable across generator revisions while checking their original digests.
- Refresh the optional Brightway example's installation requirements for Python 3.12 with patched dependency versions.
- Dispose of openLCA calculation results after interruption. Reject duplicate impact categories and inventory rows without a flow identifier.
- Match saved scenario factor checks to the selected flows. Check that a delivery's source and replay specifications describe the same study, and reject evidence names that would collide on case-insensitive file systems.

## 1.7.0

- Trace end-of-campaign catalyst disposal to a declared route, source and dry mass, and verify the linked waste reference in openLCA.
- Import cycle observations from CSV with sample identities, replicate choices, detection limits and energy measurement bases.
- Preserve published H₂O₂ production as a distinct functional-unit basis and audit selected flow–category coverage against the stored inventory unit.
- Recalculate fixed-exchange cyclic and H₂O₂ scenarios in openLCA, verify actual provider links, and package the inputs, results and figures for replay.

## 1.6.0 — 2026-11-18

- Check the actual product-system reference process, reference exchange and unit during scenario capture, and repeat mapping preflight after calculation. Bound records now use version 2; older captures need to be recreated.

- Rebuild and verify bound scenario figures and additive sensitivity figures within research deliveries; add explicit required stage inputs and a real-case intake checklist.

- Capture scenario-specific openLCA model, linked exchanges, background provider and parameter snapshots around calculation; bind comparisons to both scenario plans and disable unsupported linear estimates.

- Add explicit campaign/sample/cycle evidence links and provisional per-cycle service threshold checks, retaining the existing apparent-removal inventory basis.

- Extend evidence-chain and research-delivery checks to H2O2 product foregrounds, preserving product basis, declared definition, source links and allocation trace.

## 1.5.0 — 2026-11-16

- Reject evidence links that use a known cycle's basis for a different foreground cycle, even if the values match.
- Check cyclic inventory evidence class and source against the rebuilt foreground during evidence auditing and research delivery.
- Add task routing and optional file-hash stage records for resuming declared workflows; scientific review remains separate.

## 1.4.0 — 2026-11-16

- Cross-check pollutant and service declarations against the cyclic foreground; retain existing mapping IDs and stop when an ID is shared across activities.

- Assemble and verify local research deliveries from linked foreground, evidence, mapping, openLCA and plot artifacts; include an explicit methods draft, gaps and replay specification.

- Record read-only openLCA mapping alternatives, geography and reference details, reviewer decisions and proxy rationale; export selected candidates as pending mappings.

- Link synthetic or user-prepared evidence CSV records to cyclic foreground quantities and checked per-functional-unit inventory; review piezocatalysis energy, oxidant, catalyst and water-sample declarations.

- Add agent-callable engineering scenario reporting, including explicit measurement ranges and background changes.
- Do not infer a censored interval from a missing or contradictory observation; require independent review before ranking scenarios.

- Add versioned plot-data preparation and editable SVG/PNG/CSV figures for cyclic performance, traceable stage contributions, comparable scenarios and one-at-a-time sensitivity.

- Add domain service and evidence review for water treatment, apparent pollutant removal, H2O2 products and dry catalyst production, with censored-sample intervals and explicit comparability limits.

- Add a literature-informed piezocatalytic H2O2 product foreground with explicit net-accumulation versus recovered-product bases, catalyst allocation and functional-unit inventory handoff.

- Audit batch and cycle data quality, missing and censored values, paired settings, catalyst destinations and selected openLCA uncertainty fields; extend finite-state synthetic convergence diagnostics.

- Compare independently calculated cycle scenarios against rebuilt per-functional-unit inventories, declared study contexts and a labeled linear contribution estimate.

- Add read-only cycle mapping preflight and result interpretation for intervention flows, system link records, selected LCIA factors and signed contributions.
- Extend the guarded openLCA 2.7.0 service with total inventory retrieval; distinguish technical flows from elementary flows and dispose temporary results.

- Declare cycle inventory functional-unit basis, generate a paired provenance manifest and reject a second scaling by the existing batch/run scaler.
- Add a traceable, user-reviewed dataset mapping handoff with explicit missing amounts, unit and direction issues, and catalyst loss warnings.

## 1.3.0 — 2026-11-15

- Review selected openLCA process reference exchanges, product-system links and LCIA factor coverage, including missing units and formula-based factors.
- Build functional-unit inventories from cycle-by-cycle catalyst reuse records, preserving missing values, detection limits, dry/wet basis and unreconciled catalyst losses.
- Check declared scenario comparability and uncertainty evidence; add a seeded joint-state synthetic example rather than claiming a native Monte Carlo implementation.
- Verify the cycle inventory through a fictional linked openLCA model and actual parameter recalculation; document tests, scientific boundaries and rollback.
- Extend the guarded localhost service to permit single-entity `data/get` reads; local clients can access individual entities while the service runs.

## 1.2.0 — 2026-11-14

- Add reviewed process-candidate searches, optional openLCA IDs and source metadata for inventory mappings; preserve existing mapping files.
- Build traceable experimental foreground inventories and scale catalyst-production and pollutant-removal functional units, including missing values and detection-limit ranges.
- Recalculate one-parameter scenarios in openLCA and record model context, input/code hashes, results and redacted summaries; retain the separate additive approximation.
- Restore guarded automatic startup after the macOS GUI generates bundle caches by verifying a temporary cache-free application copy; modified signed resources are still rejected.
- Preserve zero-removal observations without attempting treatment scaling, and handle process descriptors without a location.

## 1.1.1 — 2026-11-13

- Discover an already-running local openLCA IPC service on bounded candidate ports; ambiguous matches require an explicit port. Discovery does not authenticate the service. On the verified macOS 2.7.0 distribution, optionally start a guarded temporary local server on an APFS clone of an existing database.
- Reject header-only inventories and normalize direction and evidence-class casing consistently between validation and scaling.
- Reject nonzero calculation results that underflow to zero, including combined preparation shares; legitimate zero inputs remain valid.
- Use relative tolerance without a fixed, unit-independent absolute tolerance for sensitivity and openLCA contribution reconciliation; near-zero results may require human review.
- Add the v1.1.0 version-specific Zenodo citation and document architecture and verification limits.
- Check two synthetic workflows from inventory validation and scaling to partial-impact sensitivity reporting against hand calculations.

## 1.1.0 — 2026-11-08

- Preserve baseline and scenario evidence separately for sensitivity adjustments; replacement values now require their own evidence class. Older `replace` inputs must add `replacement_evidence_class`.

- Document a separately pinned Brightway feasibility experiment and an isolated, fictional cross-engine example; advanced engines are not added as core dependencies.

- Add sourced single-factor sensitivity and absolute-result reporting with compatibility gates, contribution reconciliation, ranking-change detection, CSV export, and a synthetic seven-variable example. This is an additive approximation, not a replacement for LCA recalculation.
- Add a localhost-only openLCA 2.x JSON-RPC read-only adapter for descriptor listing, existing-system calculations, absolute impacts, contributions, reconciliation, and temporary-result disposal. Database identity and user-supplied unit labels require independent confirmation; mock tests are not real-engine validation.
- Add an auditable pollutant-removal inventory scaling workflow with sourced parameters, explicit reuse assumptions, unit conversion checks, mapping IDs, and a fully synthetic example. Unmapped flows remain visible with null dataset amounts.
- Expand inventory source and malformed-row checks; mapping templates add `mapping_id` and `rationale` columns.
- Reject non-finite foreground inventory amounts and add regression tests.
- Check finite values, physical boundaries and non-finite outputs in calculation helpers; improve small-rate removal precision and CLI error handling.
- Harden the model-spec structural validator against malformed JSON, invalid types, non-finite values and missing foreground provenance; warn about recognized placeholders and offer `--reject-placeholders`.
- Structural validation is not a scientific-completeness assessment. Existing model specifications may need stage, direction and source fields added to each foreground inventory item.
