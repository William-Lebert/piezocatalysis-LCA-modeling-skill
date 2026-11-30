# Model specification and backend capabilities

Use this optional entry point to plan work from the existing software-neutral model specification (schema `1.0`) and run an existing openLCA product system. `openlca_readonly.py` remains the direct IPC entry point. Use the existing scenario, foreground sampling and mapping tools for parameter overrides, provider review and coverage checks.

| Backend | Implemented scope | Verification |
| --- | --- | --- |
| openLCA | Deterministic absolute LCIA for an existing product system, with optional native total flows. No persistent database writes. | macOS openLCA 2.7.0, seeded fictional database, guarded clone and explicit loopback IPC. The new contract was exercised on macOS. |
| Brightway | Standalone opt-in example in [synthetic Brightway](../assets/examples/synthetic-brightway/README.md). | Fictional one-process calculation against hand arithmetic with bw2calc 3.1.0, bw2data 4.8 and bw_processing 1.6. It runs in an isolated temporary project. |
| SimaPro | [Manual guidance](simapro-workflow.md) for import, Excel or a separately authorized COM evaluation. | No contract adapter or LCIA comparison has been verified. Check edition and entitlements before using automation. |

The current contract only executes openLCA. An independent calculation with matching arithmetic is insufficient to establish cross-engine equivalence. Such a comparison needs an aligned model, functional unit, system boundary, system model, market datasets, method, factors, units and stated tolerances.

## Commands

From the Skill package directory:

```bash
python scripts/backend_contract.py capabilities
python scripts/backend_contract.py plan --model MODEL.json --request REQUEST.json
python scripts/backend_contract.py calculate --model MODEL.json --request REQUEST.json \
  --binding OPENLCA_BINDING.json --port PORT
python scripts/backend_contract.py calculate --model MODEL.json --request REQUEST.json \
  --binding OPENLCA_BINDING.json --start-local --workspace WORKSPACE --database DATABASE
```

`capabilities` and `plan` are offline. `plan` preserves the functional unit, system boundary, foreground rows, evidence metadata and LCIA declaration. It reports recognized placeholders as a review requirement. Supply the required functional unit and model fields. Document fictional assumptions or unresolved evidence using the existing evidence rules, and review an existing product system before claiming it represents that model. Keep plans containing private inventory local.

Use an existing loopback IPC only after confirming its active database and software. The native port cannot attest these identities or verify a source database digest. Guarded startup applies only to the verified macOS openLCA 2.7.0 distribution and an existing closed Derby database on APFS. It uses the existing signed runtime checks and a temporary read-only clone. It records the source directory digest checked before and after a successful calculation. Any software and database licenses must be arranged separately. See [openLCA workflow](openlca-workflow.md).

## Input and output

| Artifact | Required content |
| --- | --- |
| Model | Existing model specification with a named system. Retain the source and evidence class for its foreground data. |
| Request (`piezolca.backend-request/1`) | `schema_version`, `backend` (`openlca`, `brightway` or `simapro`), `operation` (`absolute_lcia`), SHA-256 of the original model file in `model_spec_sha256`, and `system` (exact model system name). Optional `include_inventory` is a boolean (default `false`), and `wait_seconds` is a positive result-polling budget (default 30). |
| openLCA binding (`piezolca.openlca-backend-binding/1`) | `schema_version`, `model_spec_sha256`, `system`, `functional_unit` and `system_boundary` matching the plan, then native `system_id`, `root_process_id`, `method_id`, `unit_id`, `flow_property_id`, and `categories` (all method category UUIDs mapped to result units). Provide the positive native `amount`, `unit_label`, reviewed correspondence for one model functional unit in `amount_basis`, and `mapping_source`. Provide a `database` object with `label`, `version`, `system_model` and `software_version` (`2.7.0`). Optional `source_sha256` is the source-directory digest used by the guarded clone, computed by the existing `foreground_lcia.database_digest`. |
| Calculation result (`piezolca.backend-result/1`) | Absolute impacts by category UUID and unit, original functional unit and boundary, reviewed native setup and reference, source SHA-256 values where applicable, backend and connection scope, warnings and released result ID. Optional native inventory preserves openLCA's flow and direction records. |

The explicit native binding governs engine selection. Review that its method, reference quantity and database correspond to the model declaration. The client verifies the existing product system's root, reference exchange, unit and flow property against the binding. It checks the full method category set before calculation and the returned IDs and units before emitting results. Review provider links, method-factor coverage, model-to-native amount equivalence and data licenses separately. The output records mapping and factor coverage as `not_evaluated`.

The contract supports deterministic existing-system calculation only. It rejects extra request or binding fields, incompatible declarations, and unsupported backend operations. Persistent project changes are outside the IPC allowlist. The engine may allocate a temporary result. The existing IPC workflow disposes it on success and after a timed-out calculation settles, and reports cleanup failure when it cannot confirm disposition. The polling budget excludes launch, metadata reads and cleanup. Native total flows may contain unconnected product or waste flows. Inspect flow types and directions before using them as a neutral inventory.
