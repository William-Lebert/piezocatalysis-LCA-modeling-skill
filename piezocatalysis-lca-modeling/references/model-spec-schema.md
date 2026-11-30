# Model specification schema / 模型规格

Use [the JSON model template](../assets/templates/model_spec.template.json) for the software-neutral research model. The existing validator supports schema `"1.0"`. Use separate request and binding files for the optional [backend contract](backend-contract.md), and keep the model file and its evidence unchanged when preparing an engine request.

使用 [JSON 模型模板](../assets/templates/model_spec.template.json) 保存软件中立的研究模型。现有校验器支持 Schema `"1.0"`。使用可选[后端契约](backend-contract.md)时，另建请求和后端绑定文件，保留模型和原始证据。

A [portable workflow plan](workflow-portability.md) records file dependencies and requested approvals alongside the model. Keep the model's `schema_version` at `"1.0"` when migrating a workflow record.

[可迁移工作流](workflow-portability.md)另行记录关联文件、依赖和审批。迁移工作流记录时，已有模型的 `schema_version` 沿用 `"1.0"`。

## Automated structural checks and limitations

Run `python scripts/validate_model_spec.py path/to/model.json`. The validator checks only a structural subset: required top-level fields and object types; functional-unit name, unit, service definition and finite positive amount; nonempty systems with unique names, mode and foreground inventory; and each inventory item's flow name, stage, direction, finite non-negative numeric value, unit, evidence class and source. The supplied draft template is structurally valid but contains placeholders and is not a complete study.

The supported `schema_version` is the string `"1.0"` used by every published model template. Surrounding whitespace in the declaration is accepted. The study's own version belongs in `study.version`. If a file declares another schema, preserve the original and check its structure against the template before migrating a copy. The validator does not relabel or rewrite input files.

Recognized `replace-me` and `YYYY-MM-DD` placeholders produce warnings. Add `--reject-placeholders` to treat those warnings as errors. This option cannot identify all incomplete or illustrative data and does not verify scientific validity, functional-unit comparability, source quality, provider mappings, database licenses, lifetime assumptions, or results. Carry out the workflow's independent scientific and software QA even when the command passes.

Compared with the original 1.0.0 validator, foreground inventory entries must now include nonempty `stage`, `direction`, and `source` in addition to flow name, value, unit and evidence class. Update older files before validation. Values must be JSON numbers. The version-1.0 template already has these fields. JSON validation rejects non-standard NaN/Infinity constants and exponents that cannot be represented as finite floating-point numbers, including in optional metadata.

模型结构校验运行 `python scripts/validate_model_spec.py path/to/model.json`。功能单位、系统名称、运行模式与前景条目按结构规则校验。添加 `--reject-placeholders` 可拒绝已识别的占位文本。科学审查另外核对原始单位、证据、供应商、方法因子、服务可比性及缺测处理。

## Required top-level fields / 必需的顶层字段

- `schema_version`
- `study`
- `functional_unit`
- `system_boundary`
- `systems`
- `lcia`
- `data_policy`

## Scientific declarations / 科学声明

These sections describe the research record to prepare and review. The structural validator checks the fields listed above.

下列内容供建模与人工审查时填写。结构校验器的范围见上一节。

### Study / 研究

Record title, model tag, version, status, goal, decision context, geography, temporal scope, and intended application.

### Functional unit / 功能单位

Record name, amount, unit, service definition, reference flow, and calculation rule. A treatment functional unit must state influent conditions and the removal/outlet criterion.

### System boundary / 系统边界

Record included stages, excluded stages, cutoff rules, allocation, recycling approach, electricity scenario, and illumination decision.

### Systems / 系统

Each system must include:

- name and mode (`PZC`, `PC`, or `PPC`);
- catalyst identity;
- dry batch yield;
- preparation batch inventory;
- treatment-run inventory when applicable;
- kinetic data and source when applicable;
- catalyst lifetime/recovery;
- evidence class for every parameter.

### LCIA / 影响评价

Record software, version, database, database version, system model, LCIA methods, method versions, and calculation date.

### Data policy / 数据政策

Record allowed evidence classes, proxy policy, missing-data rule, confidentiality status, and public-release exclusions.

## Request and result files / 请求与结果文件

The optional request binds to the SHA-256 of the original model and the system name. Its engine binding records the existing product-system reference, selected method, category IDs and units, and the review basis. OpenLCA absolute results use `piezolca.backend-result/1`. Consumers of saved native IPC results can continue using the direct `openlca_readonly.py` route. See the [backend input and output guide](backend-contract.md#input-and-output).

可选请求关联原模型文件的 SHA-256 和系统名称。引擎绑定记录现有产品系统参考、选定方法、影响类别 ID 与单位，以及审查依据。openLCA 后端结果使用 `piezolca.backend-result/1`。依赖已有原生 IPC 结果格式的工作流继续使用 `openlca_readonly.py`。输入和输出字段见[后端接口说明](backend-contract.md#input-and-output)。
