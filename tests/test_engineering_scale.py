from copy import deepcopy
import hashlib
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling' / 'scripts'
sys.path.insert(0, str(SCRIPTS))
from engineering_scale import prepare_recalculation
from engineering_scenarios import build_report
from test_cycle_lifetime import campaign


def case():
    lifetime, model, binding = campaign()
    lifetime['stops'] = [lifetime['stops'][1]]
    lifetime['lifetime']['observed_cycles'] = 2
    model['cycles'] = model['cycles'][:2]
    for rule in lifetime['groups'].values():
        rule['activity_ids'] = [aid for aid in rule['activity_ids']
                                if aid not in ('treat-3', 'treat-4', 'regen-3', 'regen-4')]
    def p(name, value, unit, basis='engineering_assumption', **extra):
        return {'name': name, 'category': 'engineering_scale', 'value': value,
                'unit': unit, 'basis': basis, 'source': 'Synthetic basis', **extra}
    params = [p('batch', 0.008, 'kg', 'experimental_measurement',
                measured_range={'min': .004, 'max': .006, 'unit': 'kg', 'source': 'Synthetic range'}),
              p('density', 300, 'kW/m3'), p('working', 1000, 'mL'),
              p('regeneration', 60, 'Wh'), p('capacity', 500, 'L')]
    bindings = [{'operation': 'quantity', 'target': '/dry_yield', 'parameter': 'batch'},
                {'operation': 'power_from_density', 'target': '/cycles/0/activities/0/power',
                 'density': 'density', 'working_volume': 'working'},
                {'operation': 'quantity', 'target': '/cycles/1/activities/1/quantity',
                 'parameter': 'regeneration'}]
    for row in bindings:
        row['source'] = 'Explicit synthetic change'
    grid = {key: 'fixed synthetic declaration' for key in
            ('database', 'dataset_id', 'geography', 'reference_unit', 'source')}
    row = {'id': 'pilot', 'label': 'Pilot', 'parameters': params, 'input': 'model.json',
           'scale_up': {'stage': 'pilot', 'reactor': 'Synthetic working volume', 'source': 'Synthetic experiment',
                        'bindings': bindings}}
    spec = {'schema_version': 'piezolca.engineering-scenarios/1', 'baseline_input': 'model.json',
            'background_electricity': grid, 'scenarios': [row]}
    return spec, model, lifetime, binding


class EngineeringScaleTests(unittest.TestCase):
    def run_report(self, spec, model, models=None):
        with TemporaryDirectory() as folder:
            root = Path(folder)
            (root / 'model.json').write_text(json.dumps(model))
            return build_report(spec, root, models)

    def test_explicit_bindings_convert_quantities_and_keep_fluents_fixed(self):
        spec, model, _, _ = case()
        original = deepcopy(model)
        row = self.run_report(spec, model)['scenarios'][0]
        actual = {item['activity_id']: item for item in row['inventory_comparison']}
        self.assertAlmostEqual(actual['precursor']['scenario'], 6.25)
        self.assertAlmostEqual(actual['prep-electricity']['scenario'], 1.25)
        self.assertAlmostEqual(actual['treat-1']['scenario'], 1.5)
        self.assertAlmostEqual(actual['treat-2']['scenario'], .5)
        self.assertAlmostEqual(actual['regen-2']['scenario'], .3)
        self.assertEqual(model, original)
        self.assertEqual(row['campaign']['apparent_removal_mg'], 20)
        params = {p['name']: p for p in row['parameters']}
        self.assertTrue(params['batch']['outside_measured_range'])
        self.assertEqual(params['batch']['basis'], 'experimental_measurement')
        self.assertEqual(params['batch']['evidence_class'], 'scenario')
        self.assertFalse(params['capacity']['bound_to_input'])
        self.assertEqual(row['scale_up']['bindings'][1]['after']['value'], 300)
        raw = json.dumps(row['scale_up']['effective_foreground'], ensure_ascii=False, sort_keys=True,
                         separators=(',', ':')).encode()
        self.assertEqual(hashlib.sha256(raw).hexdigest(), row['input_sha256'])

    def test_unbound_only_values_do_not_change_hash_or_inventory(self):
        spec, model, _, _ = case()
        spec['scenarios'][0]['scale_up']['bindings'] = []
        report = self.run_report(spec, model)
        candidate = report['scenarios'][0]
        self.assertEqual(candidate['input_sha256'], report['baseline']['sha256'])
        self.assertFalse(candidate['input_changes'])
        self.assertTrue(all(item['delta'] == 0 for item in candidate['inventory_comparison']))
        self.assertTrue(all(not p['bound_to_input'] for p in candidate['parameters']))

    def test_rejects_duplicate_forbidden_and_unknown_targets(self):
        for field, value, pattern in [
            ('target', '/cycles/0/activities/0/power', 'duplicate binding target'),
            ('target', '/treatment_target', 'supported foreground quantity path'),
            ('target', '/cycles/-1/activities/0/power', 'supported foreground quantity path'),
            ('parameter', 'missing', 'unknown parameter'),
        ]:
            spec, model, _, _ = case()
            spec['scenarios'][0]['scale_up']['bindings'][2][field] = value
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, pattern):
                self.run_report(spec, model)

    def test_unit_conflicts_and_negative_density_are_rejected(self):
        for index, patch, pattern in [(0, {'unit': 'L', 'measured_range': None}, 'incompatible units'),
                                      (1, {'value': -1}, 'density must be nonnegative'),
                                      (2, {'value': 0}, 'working volume positive'),
                                      (3, {'unit': 'g'}, 'incompatible units')]:
            spec, model, _, _ = case()
            spec['scenarios'][0]['parameters'][index].update(patch)
            with self.subTest(index=index), self.assertRaisesRegex(ValueError, pattern):
                self.run_report(spec, model)

    def test_measured_trace_and_derived_label_preserve_provenance(self):
        spec, model, _, _ = case()
        params = spec['scenarios'][0]['parameters']
        for index in (0, 1, 2):
            params[index]['basis'] = 'experimental_measurement'
        params[0]['measured_range']['max'] = .009
        scale = self.run_report(spec, model)['scenarios'][0]['scale_up']
        self.assertEqual(scale['bindings'][0]['after']['evidence_class'], 'measured')
        self.assertEqual(scale['bindings'][1]['after']['evidence_class'], 'calculated')
        self.assertIn('Synthetic basis', scale['bindings'][1]['after']['source'])

    def test_different_grid_or_functional_unit_is_not_sent_to_fixed_engine(self):
        spec, model, lifetime, binding = case()
        spec['scenarios'][0]['background_electricity'] = {**spec['background_electricity'],
                                                         'dataset_id': 'different'}
        models = []
        report = self.run_report(spec, model, models)
        base, other = prepare_recalculation(report, models, lifetime, binding)
        self.assertEqual(base['status'], 'foreground_ready')
        self.assertEqual(other['stage'], 'comparability')
        self.assertNotIn('inventory', other)
        report['scenarios'][0].update(electricity_grid_changed=False, functional_unit_and_boundary_match=False)
        self.assertEqual(prepare_recalculation(report, models, lifetime, binding)[1]['status'], 'unavailable')


if __name__ == '__main__':
    unittest.main()
