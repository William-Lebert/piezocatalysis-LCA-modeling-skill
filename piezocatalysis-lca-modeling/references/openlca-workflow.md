# openLCA Workflow

## Contents

1. Capability audit
2. Manual workflow
3. IPC workflow
4. Safe updates
5. Calculation and export
6. Troubleshooting

## 1. Capability audit

Before modeling, record:

- openLCA version;
- active user-data directory and workspace;
- database name, version, system model, and license status;
- imported LCIA method package and version;
- active database in the UI;
- IPC port and whether the server is running.

The workspace contains application metadata and database connections; the installation directory contains program files. Keep project data outside the installation root when possible.

## 2. Manual workflow

1. Import or open the licensed background database.
2. Import compatible LCIA methods.
3. Create foreground flows with correct flow type and unit group.
4. Create one preparation process per catalyst route.
5. Create one treatment process per operating mode and catalyst route.
6. Link background providers and inspect each reference product.
7. Create product systems using the intended reference process.
8. calculate absolute LCIA and contribution results.
9. export results and record database/method identifiers.

## 3. IPC workflow

Use IPC when reproducibility or batch calculation is required.

### Local read-only adapter (openLCA 2.x JSON-RPC)

`scripts/openlca_readonly.py` uses only the Python standard library and connects to `127.0.0.1`. When no port is specified, it probes only 8080 and 18808 with a read-only descriptor request; use `--candidate-ports 8080,9000` to specify up to 16 candidate ports. If more than one responds, it refuses to choose; use `--port` explicitly. Discovery tests protocol behavior, not service identity or database identity, and returns the selected port in its JSON output. It supports listing descriptors and calculating an **existing** product system. Its method allowlist has no database create, update, import or delete operation. Calculating schedules a temporary server result and `result/dispose` frees that temporary result; this is not a persistent database write. Existing servers are not reconfigured by the adapter.

### Inventory mapping candidates / 清单映射候选

Start with `assets/examples/synthetic-mapping/README.md`. For a closed local database on the verified macOS installation, replace the placeholders below with your inventory, mapping table, workspace and database information:

```sh
python scripts/dataset_candidates.py --inventory /path/to/inventory.csv \
  --mapping /path/to/mapping.csv --start-local --workspace /path/to/openLCA-data-1.4 \
  --database YOUR_DATABASE --database-version YOUR_VERSION --system-model YOUR_MODEL \
  --format csv > /path/to/new-local-candidates.csv
```

Alternatively provide `--port PORT` for a running local service or `--descriptors FILE` for the JSON output of `openlca_readonly.py list --type Process`. With `--start-local`, `--database` is the actual directory name of the cloned source database. With a running service or saved descriptors the database identity is user asserted, not verified. Database name, version and system model must match a mapping row exactly; a mismatch blocks candidates for that row.

The lookup searches an explicit `process_uuid` first and never falls back to a name when it is missing. Otherwise it searches the dataset name case-insensitively and filters by exact location if one is provided. No automatic selection is made: `needs_review` means a single candidate, `ambiguous` means multiple candidates, and `not_found` means none. Invalid UUIDs, database or foreground mismatch, and unsupported or inconsistent unit conversions are reported separately. More than 20 matches are counted but only the first 20 are listed. Unmapped inventory flows use their foreground names for searching and remain unmapped.

Process descriptors do not supply the verified reference product, flow property, unit or all exchange details. Check those in openLCA, including waste treatment direction and technology, then manually enter the selected process UUID, reference flow UUID, flow property UUID, unit UUID, source and date in the mapping table. Review the conversion factor and mark `review_status` only after confirmation. Existing mapping files without the new optional columns remain supported. Candidates and CSV exports can contain licensed database information; store them locally and follow the applicable database license.

```sh
python scripts/openlca_readonly.py list --type ProductSystem
python scripts/openlca_readonly.py --port 8080 list --type ProductSystem
python scripts/openlca_readonly.py --port 8080 list --type ImpactMethod
python scripts/openlca_readonly.py --port 8080 list --type FlowProperty
python scripts/openlca_readonly.py --port 8080 parameters --system-id PRODUCT_SYSTEM_UUID
```

For actual one-parameter-at-a-time scenario recalculation, see `assets/examples/synthetic-parametric/README.md`. The read-only guard also permits `data/get/parameters`; the requested values are passed only in a temporary calculation setup, not written back to the database. Parameters are matched by name and context; confirm their units and the model's scientific assumptions.

#### Optional guarded automatic startup on macOS

For the specifically verified, signed macOS openLCA 2.7.0 distribution, close the database in openLCA first, then run, replacing both paths with your own:

```sh
python scripts/openlca_readonly.py --start-local \
  --workspace /path/to/openLCA-data-1.4 --database YOUR_EXISTING_DATABASE \
  list --type FlowProperty
```

This starts openLCA automatically for the command, then stops the process. It clones the existing Derby database and workspace libraries using APFS `clonefile`, never passing the source database to the server. If cloning, signature checks, pinned 2.7.0 component hashes, required Derby files, lock checks, local binding, or server restrictions cannot be verified, startup fails. Other openLCA releases and platforms are not supported by this launcher. The database may be large; cloning requires a compatible local filesystem and free space for changes. A forced crash can leave an owner-only temporary clone in the system temporary directory; review it before removing it. Do not copy databases without the necessary license rights.

On macOS, openLCA 2.7.0 GUI startup can create Eclipse caches and a Derby log inside the signed application bundle. If strict verification fails, the launcher copies the application into its private temporary directory while excluding only these known runtime artifacts, then verifies the entire copied bundle and the pinned components before starting it. It does not modify the installed app; other signature failures still stop startup. The default path remains `/Applications/openLCA.app`, and `--openlca-app` selects another installation. Close the GUI database before cloning it.

When creating foreground exchanges, check the unit on the **exchange itself**, not only the provider's quantitative reference or the flow descriptor. For example, an electricity flow can have MJ as its reference unit while the selected provider's exchange is in kWh. Explicitly set the intended unit and flow-property factor, then verify the saved exchange and provider link before calculating.

The guarded launcher applies the separately provided Java guard at process startup: it binds the IPC listener to `127.0.0.1`, limits registered RPC methods to descriptor reads, calculation and result management, and terminates the child when its parent pipe closes. It checks the resulting listener belongs to the launched process. This is a narrow tested safeguard, not authentication: other local processes may access the listening port while it runs. The upstream 2.7.0 `--readonly` flag alone was observed accepting `data/put`, so the launcher does not rely on it as its sole protection. A JVM process and an embedded database may write temporary state to the clone. The source database must be closed and remain unchanged during cloning; lock-file checks cannot prevent every concurrent-access race. Check openLCA and database licenses and keep outputs private as needed.

For the verified macOS build, the guard accelerates product-system snapshots by looking up referenced exchange IDs in small batches. Calculation still reads the system before and after each scenario. Large systems retain the original query, and external `--port` sessions use their running server's own query. The [guard build notes](../scripts/openlca_guard/README.md) specify the component checks.

A scenario suite launched with `--workspace` can reuse process, location, impact method and selected category responses within its private read-only clone, with a bounded cache. It still reads the product system and its parameter values before and after each calculation. An external `--port` session fetches all of those inputs on each side of the calculation because the running database may be edited.

The independent guard source and reproducibility notes are in `scripts/openlca_guard/`. For a real software integration check with a temporary, fictional database, run `python3 tests/integration_openlca_guard.py` from the repository root. This optional test requires the verified macOS openLCA 2.7.0 app and APFS; ordinary unit tests do not require openLCA.

Review the active database in openLCA and select exact UUIDs. A sample calculation command is in `assets/examples/synthetic-openlca/README.md`. The adapter requires product-system, impact-method, unit and flow-property UUIDs, amount, functional-unit description, and user-supplied version/database/system-model labels. It verifies system and method IDs against descriptors, but **cannot independently identify the active database or verify the unit/property relationship**. The user must confirm those in openLCA; the exported metadata explicitly marks labels as user asserted. Descriptor lists and reports may contain private dataset information; keep them local and respect database licenses.

The client starts the `--wait-seconds` budget when openLCA returns a result ID. It limits each status request's socket timeout to the smaller of the connection timeout and the remaining budget, and discards status responses received after the deadline. If a calculation is still scheduled when cleanup begins, the client waits up to 30 seconds for it to settle before disposal. openLCA 2.7.0 can republish the result when its worker finishes after an early disposal. The original readiness timeout stays in effect. If the cleanup wait expires, the client attempts disposal and reports that it could not confirm completion before disposal. Result retrieval and disposal use the connection timeout. The openLCA 2.7.0 disposal response must acknowledge the requested result ID without an error. If both settling and disposal are unconfirmed, the error reports both. When the submission connection drops before the result ID arrives, the client cannot identify the temporary result and does not resubmit the calculation.

The client returns absolute impacts and category-specific process contributions, checks their numerical sum where available, and attempts disposal of known result IDs even after errors. Empty impact results, server errors, non-finite numbers and unconfirmed disposal stop the command. Empty contributions and unreconciled sums are warnings. Save the JSON output to a new file. Check the product-system reference flow, unit, LCIA method, model context and any warnings independently.

Contribution reconciliation uses relative tolerance `1e-6` and zero fixed absolute tolerance, and reports the chosen tolerance. A zero total requires an exactly zero contribution sum; rounding or cancellation may therefore trigger a warning that needs investigation.

The synthetic test uses a local mock server, not an openLCA database. Actual compatibility depends on the running openLCA and server version. This implementation follows the official [descriptor](https://greendelta.github.io/openLCA-ApiDoc/data/get_descriptors.html), [calculation](https://greendelta.github.io/openLCA-ApiDoc/results/calculate.html), and [result lifecycle](https://greendelta.github.io/openLCA-ApiDoc/results/results.html) documentation.

### General IPC procedure

1. Ask the user to open the target database and start the IPC server.
2. Connect to the confirmed port.
3. Read descriptors before writing; verify the database contains the target process, flow, provider, and method.
4. Use stable UUIDs in a model manifest rather than repeated name searches.
5. Create or update the smallest explicit set of entities.
6. calculate through a `CalculationSetup` using the product-system target, target unit, flow property, and impact method.
7. poll result state, stop on errors, export totals and contributions, then dispose the result.

Do not assume schema fields across openLCA versions. Inspect the installed IPC/schema package when upgrading.

## 4. Safe updates

- Export the target process JSON before mutation.
- Make scripts idempotent by identifying prior generated exchanges.
- Preserve existing provider links unless intentionally remapped.
- Never replace missing data with zero.
- Write a manifest containing process IDs, product-system IDs, method IDs, database name, and model tag.
- Re-read the modified process and representative results after writing.

## 5. Calculation and export

For every route, export:

- total impacts by category;
- process or flow contributions;
- reference amount and unit;
- calculation setup metadata;
- warnings and exclusions;
- absolute results before normalization.

Use one calculation setup per LCIA method if the API or database package requires it. Keep CED separate from midpoint categories when it is delivered as a distinct method.

## 6. Troubleshooting

- **Connection refused:** IPC server is not running, the port differs, or a firewall blocks localhost.
- **Missing entity:** wrong active database, stale UUID, or entity not imported.
- **Empty impacts:** no LCIA method, elementary-flow mismatch, or disconnected product system.
- **Implausibly identical routes:** shared foreground process, wrong reference process, identical provider links, or normalization performed on already normalized values.
- **Startup failure after workspace changes:** preserve database folders, reset only Eclipse/UI metadata after reading the log, and avoid placing the workspace inside the program installation.

## Selected mapping and LCIA coverage review

After candidate search, copy `assets/examples/synthetic-coverage/request.json` to a private working file and replace every fictional identifier and value with the selected process, reference exchange, method, category and elementary flows. Run:

```sh
python3 piezocatalysis-lca-modeling/scripts/mapping_coverage.py \
  --request /path/to/review.json --start-local \
  --workspace "$HOME/openLCA-data-1.4" --database ecoinvent_391_cutoff_lci
```

The process and category UUIDs must be taken from the active database. Compare the exact process reference exchange (including direction), flow property and unit UUID, not only the descriptor's reference unit. `conversion_factor` converts one foreground unit into the process exchange unit (1 MJ = 1/3.6 kWh). Location in a full process may be a name such as `China` even where a descriptor uses `CN`; inspect the returned value. The optional `link` specifies the product system, consuming process, exchange internal ID, flow and direction. Add `unit_uuid` and `flow_property_uuid` to verify the consuming exchange basis. Omit `link` when no product system exists. An absent link is reported as `not_checked`, and a reference match still requires human approval. Retain the filled request, result and reviewer decision with the study.

LCIA checks only the named flow UUIDs in the named categories; a missing factor is not set to zero. A present zero-valued factor is distinct from no factor. Multiple matches, absent/different factor units or properties, missing numeric values, and formula-based factors require review. This is not a check of all model emissions, a calculation, or proof of complete method coverage. Database version and system model are user assertions, not verified by IPC. A zero calculated impact cannot by itself identify the cause. The `data/get` endpoint also makes other individual database entities readable by local clients while the guarded service runs; writes remain disabled and no whole-database export is implemented. Keep commercial data and review reports subject to your licence.

### Result interpretation and selected coverage

`result_coverage.py` calculates an existing product system and retrieves its intervention-flow inventory through the read-only `result/total-flows` operation. These intervention totals can include unlinked product or waste flows, not only elementary flows. The report lists the system's non-reference technical exchanges and link records, a selected impact category's absolute process contributions, and factor checks for explicitly selected flow UUIDs. Link-record presence alone does not prove provider, reference direction, unit or scientific suitability. Factor checks match UUID only; compartment, direction, geography, properties, units and applicability require review. No factor is not proof of no impact. Selected checks do not establish method-wide coverage.

With local openLCA 2.7.0 installed, run `python3 piezocatalysis-lca-modeling/scripts/result_coverage.py --help` for required system, method, unit, flow-property, category and flow UUIDs. Use `--start-local --workspace "$HOME/openLCA-data-1.4" --database NAME` for a guarded temporary clone, or an explicitly selected `--port` for an already running service. The full JSON is printed to stdout and may contain licensed database information. `--summary-output /new/path.json` writes a reduced report without process or flow names; results may still be license-restricted, so review before sharing. The file must not already exist. Cancellation or near-zero totals suppress contribution percentages; negative contributions remain visible. Calculation results are disposed after retrieval.

### Factor coverage across impact categories

Save an IPC calculation with `--include-total-flows` and audit it against the same database and LCIA method. Repeat `--flow-id` for flows selected by the study question. Omit `--category-id` to check all categories returned in the calculation or repeat it for a subset.

```sh
python3 piezocatalysis-lca-modeling/scripts/lcia_coverage_matrix.py \
  --calculation /path/to/ipc-calculation.json \
  --flow-id FLOW_UUID --category-id CATEGORY_UUID \
  --start-local --workspace "$HOME/openLCA-data-1.4" --database CASE_DATABASE
```

The matrix uses exact UUIDs, records the compartment and observed inventory direction and amounts, and compares the factor property and unit with the flow’s reference basis. It distinguishes a nonzero numeric factor, an explicit zero, no matching factor, and factors needing review. Product and waste flows belong in the technical link review. A calculated total of zero may coexist with several of these statuses. Use `--port` with an existing IPC service whose active database you have confirmed.

For a GUI cross-check, use the same product system, reference amount, LCIA method and calculation options. Export results to Excel, match impact categories by UUID and unit, and report both absolute and relative differences. Record unresolved foreground exchanges alongside the comparison.

### Cycle scenario comparison

`cycle_scenario_compare.py` rebuilds the per-functional-unit inventory from two cycle input files and matches activities to a reviewed baseline plan. It reports changes in each cycle exchange, aggregates mapped provider demands, compares independently calculated impact results, and estimates changes by rescaling baseline provider contributions. Run `python3 piezocatalysis-lca-modeling/scripts/cycle_scenario_compare.py --help` for the six JSON inputs. The `--contexts` input uses the same case declarations as `scenario_comparability.py`; functional unit, boundary, method, database, geography and other declared context fields are checked. New activities or changed mapping identities require a new mapping plan.

Supply calculation results from openLCA systems whose foreground exchange amounts and provider links were independently verified against each cycle inventory. This tool cannot prove that supplied calculation files belong to those inputs. It performs no database writes and does not create scenario systems. The contribution estimate assumes the same provider impacts per unit; it is not a substitute for actual recalculation when backgrounds, formulas or interactions change. `ranking_permitted` is always false: matching declarations, even without unresolved or proxy activities, do not prove scientific comparability. Full JSON can include licensed provider identities and impact data; review before sharing.

### Recalculated one-factor scenarios

Use separate product systems in one reviewed database copy. Build and preflight each per-functional-unit inventory before capturing the suite. The workflow supports cyclic treatment and H₂O₂ product foregrounds with fixed, explicit process exchanges. If varying an openLCA formula parameter, use `parameter_sensitivity.py`; for a different electricity provider, rebuild the actual process link first.

Start from `assets/templates/scenario_suite.template.json`. Each foreground case declares the source JSON pointers for one variable and the expected affected activity IDs, including indirect changes from rescaling and any repeated cycle activities. Each background case declares the exact activities whose providers change and retains the baseline foreground, physical quantities, reference products, units and exchange directions. Keep unresolved inputs unchanged and record the source and assumptions for every scenario.

```sh
python3 piezocatalysis-lca-modeling/scripts/scenario_suite.py capture suite-spec.json \
  --workspace "$HOME/openLCA-data-1.4" --output suite.json
python3 piezocatalysis-lca-modeling/scripts/scenario_suite.py rerun suite.json \
  --workspace "$HOME/openLCA-data-1.4" --output recaptured.json
python3 piezocatalysis-lca-modeling/scripts/scenario_suite.py summarize suite.json --output summary.json
```

Capture verifies the reference and foreground exchange bases and checks the declared provider mappings before and after computation. The saved suite holds the exact UTF-8 inputs, calculation records, model bindings, shared provider digests and the selected LCIA category snapshot. Rerun requires the prepared database and identical model snapshots, and compares numerical results with relative tolerance 10⁻⁹ and absolute tolerance 10⁻¹². Changes to recorded inputs, mappings or the method call for a new capture. Register the suite specification and its constituent files with `workflow_state.py` to flag later changes to the source files.

Add the suite as `scenario_suite` in a research delivery spec. The baseline foreground, inventory, mapping and assignments must match the delivery; if supplying its main calculation, use the suite baseline calculation. `research_delivery.py assemble` rebuilds the comparison table and may include a verified plot via `suite_plot_data` and `suite_plot_dir`. Generate plot data with `plot_data.py --kind scenario-suite --report suite.json --category CATEGORY_UUID --license-note NOTE --output plot.json`, then render it with `plot_report.py`. Keep licensed database and derived results within their authorized scope.

### Experimental data and uncertainty readiness

`experimental_quality.py` inventories cyclic campaign observations, missing values, limits, paired power and duration, catalyst recovery and declared disposal routes before distribution selection. `openlca_uncertainty_inventory.py` counts nonempty uncertainty fields returned for the chosen system's processes and one selected impact category; it does not establish database-wide coverage or infer zero uncertainty. See the [synthetic quality example](../assets/examples/synthetic-quality/README.md). `synthetic_joint_uncertainty.py` reports seeded finite-state sampling with analytic moments and prefix diagnostics for fictional validation only. Its cached deterministic openLCA responses are not native openLCA Monte Carlo iterations, and model quantiles are not experimental confidence intervals.

### Guided LCA target mapping and actual links / 目标映射与实际连接

After importing the verified foreground, download **Target mapping CSV**. The preparation rows are per batch and treatment rows per run. Use the target amount and its own unit for the functional unit in the sheet. The internal catalyst row connects preparation to treatment. An empty amount means unavailable. Keep the original inventory for model construction.

在目标数据库建立产品系统后，只填写映射表末尾三列：消费过程的 UUID、该过程内交换的 internalId（从该过程的 JSON-LD exchanges 中读取）、选定供应或处理过程的 UUID。保留 exchange_key、方向、单位及前景 SHA-256。废物从前景输出时核对接收方的参考输入。模型采用制备、处理分开的前景过程时，内部催化剂连接也应逐项核对。

From the matching Skill directory, use the intended local IPC port and product-system UUID:

```sh
python3 -X utf8 scripts/foreground_links.py --mapping target-mapping.csv --system-id SYSTEM_UUID --port 8080 --output background-links.json
```

Import the new report into the same Guided LCA workflow. A connected row requires the recorded consumer exchange and its single link to the intended provider, matching reference flow, direction and compatible units. Incomplete mappings stay unchecked. The count covers the rows in the target mapping. Review the actual product-system quantities, functional unit, database suitability, exclusions and characterization separately. Re-run after editing the product system. Keep private mappings and reports locally.

Keep `openlca_ipc.py` alongside `openlca_readonly.py` when copying the scripts. Both the command line and the Python API use this shared client. For a selected provider, a `data/get` JSON-RPC error with code 404 has the same meaning as a null entity. The exchange remains subject to review. A successful calculation or matching report digest alone cannot establish a provider link. A missing product system, an HTTP 404 response or another IPC failure stops the run.

For plot verification, add `--foreground-mapping target-mapping.csv` to the existing `openlca_readonly.py calculate` command. Use the same CSV and unchanged system. The link report includes `model_snapshot_sha256` for the product system and the processes read for this selection. The calculation independently rebuilds the report before and after solving and stops if the bytes differ. Its `foreground_links_sha256` is the SHA-256 of the expected UTF-8 report bytes. Keep the original report unchanged, including line endings. This checks the observed foreground state at two points in time. It does not lock the database, cover every upstream dataset or certify the scientific assumptions. Without this option the calculation still runs and the plot has no verified snapshot.
