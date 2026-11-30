"""Bind the neutral calculation contract to the existing local openLCA client."""

from pathlib import Path
from types import SimpleNamespace
from uuid import UUID

from evidence_chain import read_json
from foreground_lcia import database_digest
from mapping_coverage import ident, read_entity
from openlca_local_launch import launch
from openlca_readonly import Client, IPCError, calculate
from scenario_binding import check_system_reference
from sensitivity_report import num, obj, text


BINDING = 'piezolca.openlca-backend-binding/1'
IDENTIFIERS = ('system_id', 'root_process_id', 'method_id', 'unit_id', 'flow_property_id')
SCOPE = ('model_spec_sha256', 'system', 'functional_unit', 'system_boundary')
FIELDS = {'schema_version', 'categories', 'amount', 'unit_label', 'amount_basis', 'mapping_source', 'database',
          *IDENTIFIERS, *SCOPE}


def validate_binding(plan, binding):
    if plan['backend'] != 'openlca' or plan['status'] != 'binding_required':
        raise ValueError('expected a ready openLCA binding plan')
    binding = obj(binding, 'backend binding')
    if binding.get('schema_version') != BINDING:
        raise ValueError(f'expected {BINDING}')
    if binding.keys() - FIELDS:
        raise ValueError('unsupported binding fields: ' + ', '.join(sorted(binding.keys() - FIELDS)))
    for key in SCOPE:
        if binding.get(key) != plan[key]:
            raise ValueError(f'{key}: binding differs from the model request')
    for key in IDENTIFIERS:
        value = text(binding.get(key), key)
        if str(UUID(value)) != value:
            raise ValueError(f'{key}: canonical UUID required')
    categories = obj(binding.get('categories'), 'bound categories')
    if not categories:
        raise ValueError('at least one bound impact category required')
    for key, unit in categories.items():
        if str(UUID(key)) != key:
            raise ValueError('bound category IDs must be canonical UUIDs')
        text(unit, 'impact category unit')
    if num(binding.get('amount'), 'calculation amount') <= 0:
        raise ValueError('calculation amount must be positive')
    for key in ('unit_label', 'amount_basis', 'mapping_source'):
        text(binding.get(key), key)
    database = obj(binding.get('database'), 'database declaration')
    if database.keys() - {'label', 'version', 'system_model', 'software_version', 'source_sha256'}:
        raise ValueError('unsupported database declaration fields')
    if 'source_sha256' in database:
        fingerprint = text(database['source_sha256'], 'database source_sha256')
        if len(fingerprint) != 64 or any(char not in '0123456789abcdef' for char in fingerprint):
            raise ValueError('database source_sha256 must be a lowercase SHA-256 digest')
    for key in ('label', 'version', 'system_model'):
        text(database.get(key), key)
    if database.get('software_version') != '2.7.0':
        raise ValueError('openLCA contract scope is 2.7.0')


def calculate_bound(client, plan, binding, binding_hash, connection):
    system = read_entity(client, 'ProductSystem', binding['system_id'])
    process = read_entity(client, 'Process', binding['root_process_id'])
    method = read_entity(client, 'ImpactMethod', binding['method_id'])
    if not all((system, process, method)):
        raise ValueError('bound product system, reference process or method is unavailable')
    reference = check_system_reference(system, process, {'root_uuid': binding['root_process_id'],
                                       'unit_uuid': binding['unit_id'], 'property_uuid': binding['flow_property_id']})
    category_ids = [ident(category) for category in method.get('impactCategories', [])]
    if len(category_ids) != len(binding['categories']) or set(category_ids) != binding['categories'].keys():
        raise ValueError('actual method category IDs differ from the author-reviewed binding')

    database = binding['database']
    setup = SimpleNamespace(**{key: binding[key] for key in ('system_id', 'method_id', 'unit_id', 'flow_property_id',
                                                             'amount', 'unit_label')},
                            database_label=database['label'], database_version=database['version'],
                            system_model=database['system_model'], software_version=database['software_version'],
                            functional_unit=plan['functional_unit'], wait_seconds=plan['wait_seconds'],
                            include_total_flows=plan['include_inventory'])
    native = calculate(client, setup)
    impacts = [{'category_id': ident(row['category']), 'unit': row['category'].get('refUnit'), 'amount': row['amount']}
               for row in native['impacts']]
    if (len(impacts) != len(binding['categories'])
            or {row['category_id']: row['unit'] for row in impacts} != binding['categories']):
        raise ValueError('actual result categories or units differ from the author-reviewed binding')
    output = {'backend': 'openlca', 'calculation_kind': 'actual_deterministic',
              'model_spec_sha256': plan['model_spec_sha256'], 'request_sha256': plan.get('request_sha256'),
              'binding_sha256': binding_hash, 'system': plan['system'], 'functional_unit': plan['functional_unit'],
              'system_boundary': plan['system_boundary'], 'lcia_declaration': plan['lcia_declaration'],
              'connection': connection, 'database': native['database'], 'software': native['software'],
              'engine_reference': reference, 'native_setup': native['setup'], 'native_result_id': native['result_id'],
              'calculated_at_utc': native['calculated_at_utc'],
              'transient_result_released': True, 'mapping_source_user_asserted': binding['mapping_source'],
              'amount_basis_user_asserted': binding['amount_basis'], 'mapping_and_factor_coverage': 'not_evaluated',
              'absolute_impacts': impacts, 'warnings': native['warnings']}
    if plan['include_inventory']:
        output['inventory'] = {'basis': 'native_openlca_total_flows', 'rows': native['total_flows']}
    return output


def execute(plan, args):
    if args.start_local and (args.workspace is None or args.database is None):
        raise ValueError('--start-local requires --workspace and --database')
    if not args.start_local and (args.workspace is not None or args.database is not None):
        raise ValueError('--workspace and --database require --start-local')
    binding, binding_hash = read_json(args.binding)
    validate_binding(plan, binding)
    try:
        if not args.start_local:
            return calculate_bound(Client(args.port), plan, binding, binding_hash,
                                   {'mode': 'explicit_loopback_port', 'database_identity': 'user_asserted',
                                    'source_digest_verification': 'unavailable_via_ipc'})
        if binding['database']['label'] != args.database:
            raise ValueError('binding database label differs from requested local database')
        name = args.database
        if not name or name in ('.', '..') or Path(name).name != name or '/' in name or '\\' in name:
            raise ValueError('database must be a workspace database name')
        database_path = args.workspace.resolve() / 'databases' / name
        if (database_path.is_symlink() or not database_path.is_dir()
                or any(path.is_symlink() for path in database_path.rglob('*'))):
            raise ValueError('source database directory must exist without symbolic links')
        if any((database_path / lock).exists() for lock in ('db.lck', 'dbex.lck')):
            raise ValueError('close the source database before calculating')
        fingerprint = database_digest(database_path)
        expected = binding['database'].get('source_sha256')
        if expected is not None and fingerprint != expected:
            raise ValueError('source database content differs from the bound digest')
        with launch(args.openlca_app, args.workspace, args.database) as port:
            output = calculate_bound(Client(port), plan, binding, binding_hash,
                                     {'mode': 'guarded_local_clone', 'source_database_sha256': fingerprint,
                                      'database_identity': 'local_clone_content_checked'})
        if database_digest(database_path) != fingerprint:
            raise ValueError('source database changed during backend calculation')
        return output
    except IPCError as exc:
        raise ValueError(str(exc)) from exc
