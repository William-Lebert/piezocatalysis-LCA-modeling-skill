from copy import deepcopy
import json
from pathlib import Path
import sys
import unittest

SKILL = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling'
sys.path.insert(0, str(SKILL / 'scripts'))
from cycle_lifetime import LOSS_ID, SPEC, build_cases, conditional_optima
from cyclic_foreground import TERMINAL_CATALYST_ACTIVITY
from foreground_lcia import BINDING


def campaign(declining=False):
    source = SKILL / 'assets/examples/synthetic-cycles/constant.json'
    model = json.loads(source.read_text())
    first = model['cycles'][0]
    model['cycles'] = []
    removals = (10, 8, 4, 3.8) if declining else (10,)*4
    for i, removal in enumerate(removals, start=1):
        cycle = deepcopy(first)
        cycle['cycle_id'] = str(i)
        treatment = cycle['activities'][0]
        treatment['activity_id'] = f'treat-{i}'
        cycle['activities'] = [treatment]
        if i > 1:
            cycle['activities'].append(
                {'activity_id': f'regen-{i}', 'flow_name': 'synthetic regeneration', 'kind': 'energy',
                 'direction': 'input', 'quantity': {'value': .03, 'unit': 'kWh',
                                                   'source': 'Synthetic regeneration', 'evidence_class': 'scenario'}})
        cycle['effluent_concentration']['value'] = 20-removal
        cycle['catalyst_recovered']['value'] = .8 if declining else 1
        cycle['catalyst_added']['value'] = .2 if declining and i > 1 else 0
        if declining and i == 4:
            for key, value in cycle.items():
                if isinstance(value, dict):
                    value['source'] = 'Declared fourth-cycle hypothetical continuation'
        model['cycles'].append(cycle)

    members = {'precursor': ['precursor'], 'prep-electricity': ['prep-electricity'],
               'treatment-electricity': [f'treat-{i}' for i in range(1, 5)],
               'regeneration-electricity': [f'regen-{i}' for i in range(2, 5)],
               'terminal-disposal': [TERMINAL_CATALYST_ACTIVITY], 'collected-loss': [LOSS_ID]}
    terminal = {'destination': 'disposed', 'route': 'fictional terminal disposal',
                'evidence_class': 'scenario', 'source': 'Separate synthetic end-of-run route declaration'}
    loss = {**terminal, 'route': 'fictional collected loss disposal', 'source': 'Synthetic loss assumed captured'}
    groups = {name: {'activity_ids': ids, 'source': 'Synthetic like activities use the same openLCA factor'}
              for name, ids in members.items()}
    groups['terminal-disposal']['fate_route'] = terminal['route']
    groups['collected-loss']['fate_route'] = loss['route']
    categories = {'a': 'synthetic A', 'b': 'synthetic B'}
    spec = {'schema_version': SPEC, 'criterion': {'value': 3.5, 'unit': 'mg',
                                                 'source': 'Synthetic condition', 'evidence_class': 'scenario'},
            'lifetime': {'kind': 'right_censored' if declining else 'finite', 'observed_cycles': 3 if declining else 4,
                         'source': 'Declared synthetic observation window', 'evidence_class': 'scenario'},
            'stops': [{'cycles': n, 'terminal': dict(terminal)} for n in range(1, 5)],
            'loss_fate': loss if declining else None, 'groups': groups,
            'category_rules': {cid: {'direction': 'lower_is_better', 'unit': unit, 'tie_tolerance': 1e-10,
                                     'source': 'Synthetic burden categories'} for cid, unit in categories.items()}}
    binding = {'schema_version': BINDING, 'functional_unit': model['treatment_target'],
               'service': 'apparent_pollutant_removal', 'categories': categories,
               'activities': {name: {'unit': 'g' if name in ('precursor', 'terminal-disposal', 'collected-loss') else 'kWh',
                                     'direction': 'output' if name in ('terminal-disposal', 'collected-loss') else 'input'}
                              for name in members}}
    return spec, model, binding


class CycleLifetimeTests(unittest.TestCase):
    def test_constant_prefixes_rebuild_regeneration_and_scale(self):
        rows = build_cases(*campaign())
        self.assertTrue(all(row['status'] == 'foreground_ready' for row in rows))
        for n, row in enumerate(rows, start=1):
            self.assertEqual(row['campaign']['apparent_removal_mg'], 10*n)
            self.assertAlmostEqual(row['inventory']['prep-electricity']['amount'], 4/n)
            self.assertAlmostEqual(row['inventory']['regeneration-electricity']['amount'], .3*(n-1)/n)
            self.assertEqual(row['inventory']['collected-loss']['amount'], 0)

    def test_declining_dry_mass_balance_and_explicit_lifetime_boundary(self):
        spec, model, binding = campaign(True)
        rows = build_cases(spec, model, binding)
        self.assertEqual(rows[3]['range_status'], 'scenario_beyond_observation')
        for n, row in enumerate(rows, start=1):
            masses = row['mass_balance_g']
            self.assertAlmostEqual(masses['initial'] + masses['supplemented'], masses['fresh'])
            self.assertAlmostEqual(masses['unrecovered'], .2*n)
            self.assertAlmostEqual(masses['terminal_recovered'], .8)
            self.assertAlmostEqual(masses['residual'], 0)
        spec['lifetime']['kind'] = 'finite'
        refused = build_cases(spec, model, binding)[3]
        self.assertEqual((refused['status'], refused['stage']), ('ineligible', 'lifetime'))

    def test_failed_service_and_right_censored_extension_need_evidence(self):
        spec, model, binding = campaign(True)
        model['cycles'][2]['effluent_concentration']['value'] = 17
        spec['stops'].append({'cycles': 5})
        rows = build_cases(spec, model, binding)
        self.assertEqual(rows[2]['status'], 'ineligible')
        self.assertIn('removal upper bound', rows[2]['reason'])
        self.assertEqual(rows[4]['status'], 'unavailable')
        self.assertIn('cycle inputs missing', rows[4]['reason'])

    def test_censoring_retains_bound_without_filling_removal(self):
        spec, model, binding = campaign(True)
        model['cycles'][1]['effluent_concentration'].update(value=None, qualifier='below_loq', limit=12)
        rows = build_cases(spec, model, binding)
        self.assertEqual(rows[1]['per_cycle'][1]['apparent_removal_interval_mg'], [8, 20])
        self.assertEqual(rows[1]['per_cycle'][1]['criterion_status'], 'meets_declared_criterion')
        self.assertIn('exact positive removal unavailable', rows[1]['reason'])
        self.assertNotIn('inventory', rows[1])
        spec['criterion']['value'] = 9
        rows = build_cases(spec, model, binding)
        self.assertEqual(rows[0]['status'], 'foreground_ready')
        self.assertIn('censored removal interval crosses criterion', rows[1]['reason'])

    def test_unbalanced_supplement_or_loss_without_route_is_not_rankable(self):
        spec, model, binding = campaign(True)
        model['cycles'][1]['catalyst_added']['value'] = .1
        rows = build_cases(spec, model, binding)
        self.assertIn('loaded disagrees with prior recovered plus added', rows[1]['reason'])
        spec, model, binding = campaign(True)
        spec['loss_fate'] = None
        self.assertIn('needs a declared collection and disposal route', build_cases(spec, model, binding)[0]['reason'])

    def test_terminal_fate_differs_per_stop_and_retention_has_no_credit(self):
        spec, model, binding = campaign()
        spec['stops'][0]['terminal'].update(destination='retained', route='fictional dry storage')
        spec['stops'][1]['terminal'].update(route='unmatched disposal')
        del spec['stops'][2]['terminal']
        rows = build_cases(spec, model, binding)
        retained = rows[0]
        self.assertEqual(retained['terminal_fate']['destination'], 'retained')
        self.assertEqual(retained['mass_balance_g']['terminal_recovered'], 1)
        self.assertEqual(retained['inventory']['terminal-disposal']['amount'], 0)
        self.assertIn('mapped unit, direction or catalyst route differs', rows[1]['reason'])
        self.assertEqual(rows[2]['status'], 'unavailable')
        self.assertEqual(rows[3]['status'], 'foreground_ready')

    def test_inventory_members_and_functional_unit_are_checked(self):
        spec, model, binding = campaign()
        spec['groups']['treatment-electricity']['activity_ids'].pop(0)
        self.assertIn('included activity is unmapped', build_cases(spec, model, binding)[0]['reason'])
        model['treatment_target'] = {**model['treatment_target'], 'value': 200}
        with self.assertRaisesRegex(ValueError, 'functional unit'):
            build_cases(spec, model, binding)

    def test_category_optima_distinguish_scopes_and_ties(self):
        rules = campaign()[0]['category_rules']
        rows = []
        for n, a, b in [(1, 10, 5), (2, 10+1e-11, 4), (3, 9, 6)]:
            rows.append({'cycles': n, 'range_status': 'within_observed_window' if n < 3 else 'scenario_beyond_observation',
                         'status': 'calculated',
                         'impacts': [{'category_id': 'a', 'amount': a}, {'category_id': 'b', 'amount': b}]})
        rows.append({'cycles': 4, 'range_status': 'scenario_beyond_observation', 'status': 'unavailable'})
        result = conditional_optima(rows, rules)
        self.assertEqual([x['cycles'] for x in result['observed_window']['categories']['a']['stops']], [1, 2])
        self.assertEqual(result['including_scenarios']['categories']['a']['stops'][0]['cycles'], 3)
        self.assertEqual(result['including_scenarios']['categories']['b']['stops'][0]['cycles'], 2)
        self.assertEqual(result['including_scenarios']['unresolved_cycle_counts'], [4])


if __name__ == '__main__':
    unittest.main()
