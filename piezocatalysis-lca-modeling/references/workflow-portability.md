# Portable stage records / 可迁移阶段记录

For a portable workflow manifest, use `workflow_state.py plan` before reuse. A plan declares a dependency graph, and each selected run has its own immutable state record. `plan` reports reasons and actions. `status` reports the same checks without suggested actions. Both are read-only with respect to the project. Exit codes are 0 for all declared checks passing, 2 for pending, stale, blocked or failed stages, and 1 for invalid invocations or manifests.

用 `plan` 查看需要重跑的阶段及原因，用 `status` 复核。两者只读取项目。文件内容或引用路径改变会使相关阶段失效，下游随之阻断。独立分支继续按各自记录验证。项目目录整体搬移时，相对路径和文件内容保持一致即可验证。显式绝对路径外部输入需要在新环境继续可读。

## Offline water records

**已有记录如何复核**　按文件内容识别输入。[配对处理水示例](../assets/examples/synthetic-paired-water-service/routes.md)无需另建阶段图。若研究另有 `piezolca.workflow-plan/1`，用 `plan` 报告依赖和审批状态。计划不能代替批次或单例核验，复核请求不触发 `resume`。

1. Check the approved package and [capabilities](../assets/capabilities.json) as in [offline discovery](quick-start.md). Use local argument lists for supported operations. An older package without `screen-pair` can still verify its own artifacts. Report unsupported comparisons and stop.
2. Keep command arguments, package version, raw stdout and stderr, exit code and input hashes outside the original directory. A `preflight-batch` failure stops a proposed build. Exit 2 with a partial `batch` or `verify-batch` report allows diagnostics only. Preserve failed cases. Use a fresh directory for an authorized retry.
3. For `verify-batch --evidence` check `summary.schema_version`, `manifest_sha256`, `failure_count` and each case ID and input digest. Link `summary.comparability.pairs` by ID. For a single `verify-delivery` keep its manifest and `verified_files` with the returned status. A hash match has no signature or review authority.
4. For `screen-pair` match `source` to the manifest, summary, specification and both original inputs. Cite pair and run IDs, the relevant JSON fields and units. Keep `claims` with the answer. On failure, truncation or mismatch, retain diagnostic evidence and discard dependent conclusions.

原始批次用清单、摘要和逐例输入的字节摘要定位。筛查另核规格、配对号及两侧运行号。先核对退出码和实际返回格式，再按[请求类型](task-routing.md#paired-water-service)解释资格与限制。见到退出 2 先区分有诊断 JSON 的失败和无结果的参数错误。中断、无效输出或摘要不符时停下，保留原因与原件。

## Try it with a fictional foreground / 合成前景示例

Create an empty study directory. Copy the repository's `assets/examples/synthetic-foreground/case-b.json` from the skill directory into the study directory as `case.json`. Save the following as `workflow.json` alongside it.

```json
{
  "schema_version": "piezolca.workflow-plan/1",
  "stages": {
    "foreground": {
      "mode": "foreground",
      "run": "runs/foreground-1",
      "upstream": [],
      "inputs": ["case.json"],
      "configuration": [],
      "tool": "experimental_foreground.py",
      "context": {},
      "outputs": ["foreground.json", "inventory.csv"],
      "review_required": false
    }
  }
}
```

In these commands, substitute the real study and script paths. The first command reports `PENDING` (exit 2). The next two report `PASS` for the declared files.

```sh
python3 /path/to/piezolca.py plan /path/to/study/workflow.json
python3 /path/to/workflow_state.py resume /path/to/study/workflow.json foreground
python3 /path/to/workflow_state.py status /path/to/study/workflow.json
```

修改合成输入 `case.json` 后可用 `plan` 检查失效。需要重跑时在 `run` 中另选目录，原有产物继续保留。

Edit `case.json`, then use `plan` to see the stale stage. To rerun, select a fresh value such as `runs/foreground-2` in `run`. The older run directory is preserved. If other stages explicitly reference the prior artifact, update those references to the new relative paths and retain the upstream edge.

## Declare dependencies / 声明依赖

- The manifest's directory is the project root. Use forward-slash relative paths for project files. Use `{"external":"/path/to/evidence.csv"}` for an intentional external input, including in the configuration, tool and context file lists. An external locator is host-specific and read-only. Moving the whole project leaves relative locators valid. Replacing an input with matching bytes at a different path changes its identity. Project paths reject traversal and links.
- Put direct source files under `inputs`, configuration files under `configuration`, and upstream stage IDs in `upstream`. A stage can also name a specific upstream output as an input. That reference requires a direct upstream edge. Each selected `run` directory must be distinct and must not contain another selected run.
- `foreground` runs only the existing offline builder and records its script, helper files and Python version automatically. `manual` and `engine` use a declared `tool` object with `name`, `version` and a nonempty `files` list. Supply the actual executable or versioned evidence where authorized.
- An `engine` stage requires `context.software`, `context.database` and `context.method`. Each contains an `id` and a nonempty `files` list. Declare the available fingerprints or attributable exports that are relevant to the run. An unchanged descriptor or label alone cannot verify unexported database contents, software changes or scientific validity.
- For `manual` and `engine`, run the authorized work separately and place its declared outputs in the selected run directory. Use `capture MANIFEST STAGE` to register those files. Record an unsuccessful manual run with `capture MANIFEST STAGE --failure "reason"`. Missing outputs and failed attempts block downstream reuse. To try again, select a new run directory and keep the earlier evidence.

Run ownership, output name conflicts and approval location checks compare canonically equivalent Unicode spellings together. File access and evidence records use the declared paths.

运行目录归属、输出重名和审批位置检查统一比较 Unicode 规范等价的路径。文件读写与证据记录沿用原声明路径。

`resume MANIFEST STAGE` runs one offline foreground stage. It never starts openLCA, computes LCIA or writes to a database. `PASS` checks only the declared evidence. The CLI reports scientific review as `NOT_EVALUATED`, including for stages that carry a human workflow approval.

## Human approval / 人工审批

Set `review_required` for stages with a human gate. Once dependencies are available, `plan` reports the stage's `approval_request`. A human reviewer verifies the scope and supplies a project-relative JSON file outside the run directories. It contains `stage`, `request` (the exact request hash) and `reviewer` (their identifier). Pass it explicitly as `--approval approvals/review.json` to the selected operation. An input change, new run directory or changed upstream result produces a new request. Removing or changing the saved approval invalidates the earlier record. The file records the reviewer's declaration and does not authenticate their identity.

## Move old records / 迁移旧记录

`record` and `check STATE` continue to use and verify the legacy `piezolca.workflow-state/1` format. Migrate while the legacy paths still resolve. Declare matching stage IDs, the exact set of input files (including any tool or configuration evidence), upstream records and matching output basenames in the portable manifest. Use a `manual` or `engine` stage because the original tool cannot be reconstructed from a legacy state. Run `migrate MANIFEST STAGE LEGACY_STATE` in upstream order. The command rechecks the v1 hashes, copies verified outputs into fresh directories and records the original state digest. If a legacy input is an upstream output, its reference can point to the corresponding migrated copy. Migrate preserves the legacy records and their files. If an old record lacks the evidence required by the new declaration, it stays readable as a legacy record and cannot be promoted as verified portable provenance.
