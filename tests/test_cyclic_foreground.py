"""Physical and functional-unit checks using fictional cycle observations."""
import copy
import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / 'piezocatalysis-lca-modeling'
sys.path.insert(0, str(SKILL / 'scripts'))
from cyclic_foreground import build
from experimental_foreground import build as legacy_build

EXAMPLES = SKILL / 'assets/examples/synthetic-cycles'


def case(name):
    return json.loads((EXAMPLES / (name + '.json')).read_text())


class CyclicForegroundTests(unittest.TestCase):
    def test_decimal_removal_before_functional_unit_scaling(self):
        data = json.loads((SKILL/'assets/examples/synthetic-foreground/case-a.json').read_text())
        treatment = data['treatment']
        treatment['volume'].update(value=2, unit='L')
        treatment['influent'].update(value=9, unit='µg/L')
        for end, expected in [(0.009, 0), (0.0089, 0.0002), (0.008999999999999998, 4e-18)]:
            with self.subTest(end=end):
                treatment['effluent'].update(value=end, unit='mg/L')
                report = legacy_build(data)
                self.assertEqual(report['removal']['apparent_removed_mg_per_run'], expected)
                if expected == 0:
                    self.assertIsNone(report['treatment']['treatment_runs'])
                    self.assertTrue(all(f['amount'] is None for f in report['treatment']['flows']))
        for end in (0.0091, 0.009000000000000001):
            treatment['effluent']['value'] = end
            with self.assertRaisesRegex(ValueError, 'effluent exceeds'):
                legacy_build(data)
        treatment['influent'].update(value=0.009, unit='mg/L')
        treatment['effluent'].update(value=9, unit='μg/L')
        self.assertIsNone(legacy_build(data)['treatment']['treatment_runs'])
        treatment['influent'].update(value=9, unit='ug/L')
        treatment['effluent'].update(value=None, unit='mg/L', qualifier='below_loq', limit=0.009)
        censored = legacy_build(data)['removal']
        self.assertIsNone(censored['apparent_removed_mg_per_run'])
        self.assertEqual(censored['range_mg_per_run'], [0, 0.018])

    def test_cross_unit_mass_balance_keeps_volume_and_sign(self):
        data = case('constant')
        for cycle in data['cycles']:
            cycle['influent_volume'].update(value=2, unit='L')
            cycle['effluent_volume'].update(value=2000, unit='mL')
            cycle['influent_concentration'].update(value=9, unit='µg/L')
            cycle['effluent_concentration'].update(value=0.009, unit='mg/L')
        report = build(data)
        self.assertEqual(report['campaign']['apparent_removal_mg'], 0)
        self.assertIsNone(report['campaign']['campaigns_per_functional_unit'])
        self.assertTrue(all(f['amount'] is None for f in report['functional_unit_flows']))
        cycle = data['cycles'][0]
        cycle['effluent_volume']['value'] = 1000
        self.assertEqual(build(data)['cycles'][0]['apparent_removal_mg'], 0.009)
        cycle['effluent_volume']['value'] = 2000
        cycle['effluent_concentration']['value'] = 0.009000000000000001
        self.assertEqual(build(data)['cycles'][0]['apparent_removal_mg'], -2e-18)
        cycle['effluent_concentration'].update(value=None, qualifier='below_lod', limit=0.009)
        self.assertEqual(build(data)['cycles'][0]['apparent_removal_interval_mg'], [0, 0.018])

    def test_mixed_unit_cycles_cancelling_exactly_are_not_scaled(self):
        data = case('variable-exact')
        for cycle, (start, end) in zip(data['cycles'], [(100, 0), (200, 0), (0, 0.3)]):
            cycle['influent_volume'].update(value=1, unit='L')
            cycle['effluent_volume'].update(value=1, unit='L')
            cycle['influent_concentration'].update(value=start, unit='µg/L')
            cycle['effluent_concentration'].update(value=end, unit='mg/L')
        result = build(data)
        self.assertEqual([r['apparent_removal_mg'] for r in result['cycles']], [0.1, 0.2, -0.3])
        self.assertEqual(result['campaign']['apparent_removal_interval_mg'], [0, 0])
        self.assertEqual(result['campaign']['apparent_removal_mg'], 0)
        self.assertIsNone(result['campaign']['campaigns_per_functional_unit'])

    def test_extreme_balances_cannot_silently_underflow_or_overflow(self):
        data = case('constant')
        cycle = data['cycles'][0]
        for value, message in [(1e-250, 'underflow'), (1e250, 'non-finite')]:
            cycle['influent_volume'].update(value=value, unit='L')
            cycle['influent_concentration'].update(value=value, unit='mg/L')
            with self.assertRaisesRegex(ValueError, message):
                build(data)

    def test_constant_campaign_matches_legacy_scaling(self):
        result = build(case('constant'))
        legacy = legacy_build(json.loads((SKILL/'assets/examples/synthetic-foreground/case-a.json').read_text()))
        self.assertEqual(result['campaign']['apparent_removal_mg'],20)
        self.assertEqual(result['campaign']['campaigns_per_functional_unit'],5)
        self.assertAlmostEqual(result['campaign']['preparation_batches']*5,legacy['treatment']['preparation_batches'])
        new = result['functional_unit_flows']
        old = {r['activity_id']:r for r in legacy['treatment']['flows']}
        self.assertAlmostEqual(next(r['amount'] for r in new if r['activity_id']=='prep-electricity'),old['prep-energy']['amount'])
        self.assertAlmostEqual(sum(r['amount'] for r in new if r['activity_id'].startswith('ultrasound-')),old['ultrasound']['amount'])
        self.assertEqual(next(r['amount'] for r in new if r['activity_id']=='final-recovered-catalyst'),5)

    def test_variable_exact_mass_units_and_allocation(self):
        r=build(case('variable-exact')); c=r['campaign']; flows={x['activity_id']:x for x in r['functional_unit_flows']}
        self.assertEqual([x['apparent_removal_mg'] for x in r['cycles']],[10,8,9])
        self.assertAlmostEqual(c['fresh_catalyst_g'],1.3)
        self.assertAlmostEqual(c['preparation_batches'],0.26)
        self.assertEqual(c['campaigns_per_functional_unit'],2)
        self.assertAlmostEqual(flows['precursor']['amount'],5.2)
        self.assertAlmostEqual(flows['regen-reagent-2']['amount'],0.1)
        self.assertAlmostEqual(flows['regen-energy-2']['amount'],0.1)
        self.assertAlmostEqual(flows['final-recovered-catalyst']['amount'],1)
        self.assertAlmostEqual(sum(x['catalyst_unaccounted_g'] for x in r['cycles']),0.8)
        self.assertTrue(all(x['catalyst_continuity_verified'] for x in r['cycles']))

    def test_censored_measurement_preserves_bounds_and_does_not_scale(self):
        r=build(case('variable-censored'))
        self.assertEqual(r['cycles'][2]['apparent_removal_interval_mg'],[9,12])
        self.assertEqual(r['campaign']['apparent_removal_interval_mg'],[27,30])
        self.assertIsNone(r['campaign']['apparent_removal_mg'])
        self.assertIsNone(r['campaign']['campaigns_per_functional_unit'])
        self.assertTrue(all(x['amount'] is None for x in r['functional_unit_flows']))

    def test_missing_recovery_is_unknown_not_zero(self):
        d=case('variable-exact');d['cycles'][0]['catalyst_recovered']['value']=None
        r=build(d)
        self.assertIsNone(r['cycles'][0]['catalyst_unaccounted_g'])
        self.assertIsNone(r['cycles'][1]['catalyst_continuity_verified'])
        self.assertTrue(any('continuity' in x for x in r['warnings']))

    def test_invalid_mass_continuity_and_excess_recovery_rejected(self):
        d=case('variable-exact');d['cycles'][1]['catalyst_loaded']['value']=1.2
        with self.assertRaisesRegex(ValueError,'loaded disagrees'):build(d)
        d=case('constant');d['cycles'][1]['catalyst_recovered']['value']=1.1
        with self.assertRaisesRegex(ValueError,'recovered catalyst exceeds'):build(d)

    def test_terminal_fate_preserves_basis_source_and_unexplained_losses(self):
        data = case('variable-exact')
        data['final_recovered_fate'] = {'route': 'Fictional incineration',
                                        'source': 'Synthetic disposal sheet R2',
                                        'evidence_class': 'scenario'}
        result = build(data)
        terminal = next(flow for flow in result['functional_unit_flows']
                        if flow['activity_id'] == 'final-recovered-catalyst')
        self.assertAlmostEqual(terminal['amount'], 1)
        self.assertIn('Synthetic disposal sheet R2', terminal['source'])
        self.assertAlmostEqual(result['campaign']['unaccounted_catalyst_g'], 0.8)
        for basis in ('wet', 'unknown'):
            with self.subTest(basis=basis):
                result = build(dict(data, catalyst_mass_basis=basis))
                terminal = next(flow for flow in result['functional_unit_flows']
                                if flow['activity_id'] == 'final-recovered-catalyst')
                self.assertIsNone(terminal['amount'])
        with self.assertRaisesRegex(ValueError, 'final_recovered_fate'):
            build(dict(data, final_recovered_destination='unknown'))
        with self.assertRaisesRegex(ValueError, 'final_recovered_fate'):
            build(dict(data, final_recovered_fate={'route': 'Fictional incineration'}))

    def test_no_silent_loss_disposal_or_reuse_credit(self):
        d=case('variable-exact');d['final_recovered_destination']='retained'
        r=build(d)
        self.assertFalse(any(x['activity_id']=='final-recovered-catalyst' for x in r['functional_unit_flows']))
        self.assertAlmostEqual(r['campaign']['fresh_catalyst_g'],1.3)
        self.assertTrue(any('unaccounted mass' in x for x in r['warnings']))

    def test_wet_catalyst_is_not_divided_by_dry_yield(self):
        d=case('constant');d['catalyst_mass_basis']='wet'
        r=build(d)
        self.assertIsNone(r['campaign']['preparation_batches'])
        self.assertIsNone(next(x['amount'] for x in r['functional_unit_flows'] if x['activity_id']=='precursor'))
        self.assertTrue(any('not declared dry' in x for x in r['warnings']))

    def test_missing_volume_and_negative_net_removal(self):
        d=case('constant');d['cycles'][0]['effluent_volume']['value']=None
        r=build(d);self.assertIsNone(r['cycles'][0]['apparent_removal_mg']);self.assertIsNone(r['campaign']['campaigns_per_functional_unit'])
        d=case('constant');d['cycles'][0]['effluent_concentration']['value']=100;d['cycles'][1]['effluent_concentration']['value']=100
        r=build(d);self.assertEqual(r['campaign']['apparent_removal_mg'],-160);self.assertIsNone(r['campaign']['campaigns_per_functional_unit'])

    def test_duplicate_activities_and_catalyst_counting_blocked(self):
        d=case('constant');d['cycles'][1]['activities'][0]['activity_id']='ultrasound-1'
        with self.assertRaisesRegex(ValueError,'activity_id'):build(d)
        d=case('constant');d['cycles'][0]['activities'][1]['is_catalyst']=True
        with self.assertRaisesRegex(ValueError,'catalyst replenishment'):build(d)
        d=case('constant');d['cycles'][0]['activities'][0]['overlap_group']='meter';d['cycles'][0]['activities'][1]['overlap_group']='meter'
        with self.assertRaisesRegex(ValueError,'overlap_group'):build(d)
        d=case('constant'); duplicate=copy.deepcopy(d['cycles'][0]['activities'][0]);duplicate['activity_id']='other-meter'
        d['cycles'][0]['activities'].append(duplicate)
        self.assertTrue(any('repeated flow' in x for x in build(d)['warnings']))

    def test_duplicate_cycle_ids_are_rejected(self):
        data = case("constant")
        data["cycles"][1]["cycle_id"] = data["cycles"][0]["cycle_id"]
        with self.assertRaisesRegex(ValueError, "cycle_id must be unique"):
            build(data)

    def test_catalyst_quantities_reject_incompatible_units_and_numeric_types(self):
        for field, value in (("unit", "L"), ("value", True), ("value", "1"),
                             ("value", float("nan")), ("value", float("inf")),
                             ("value", float("-inf"))):
            with self.subTest(field=field, value=value):
                data = case("constant")
                data["cycles"][0]["catalyst_added"][field] = value
                with self.assertRaisesRegex(ValueError, "catalyst_added"):
                    build(data)

    def test_nonfinite_observation_metadata_leaves_no_inventory_or_manifest(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "cycle.json"
            output = Path(directory) / "inventory.csv"
            data = case("constant")
            data["cycles"][0]["extra"] = "overflow"
            source.write_text(json.dumps(data).replace('"overflow"', "1e309"), encoding="utf-8")
            process = subprocess.run(
                [sys.executable, str(SKILL / "scripts/cyclic_foreground.py"),
                 str(source), "--inventory-csv", str(output)],
                capture_output=True, text=True,
            )
            self.assertEqual(process.returncode, 1)
            self.assertEqual(process.stdout, "")
            self.assertIn("non-finite", process.stderr)
            self.assertNotIn("Traceback", process.stderr)
            self.assertFalse(output.exists())
            self.assertFalse(output.with_suffix(".csv.manifest.json").exists())

    def test_csv_is_functional_unit_inventory_and_validator_accepts_it(self):
        with tempfile.TemporaryDirectory() as tmp:
            output=Path(tmp)/'inventory.csv'
            p=subprocess.run([sys.executable,str(SKILL/'scripts/cyclic_foreground.py'),str(EXAMPLES/'variable-exact.json'),'--inventory-csv',str(output)],capture_output=True,text=True)
            self.assertEqual(p.returncode,0,p.stderr)
            p=subprocess.run([sys.executable,str(SKILL/'scripts/validate_inventory.py'),str(output)],capture_output=True,text=True)
            self.assertEqual(p.returncode,0,p.stdout+p.stderr)
            with output.open() as f:rows=list(csv.DictReader(f))
            self.assertEqual(float(next(x for x in rows if x['activity_id']=='regen-reagent-2')['amount']),0.1)

    def test_censored_csv_preserves_empty_amounts_and_is_rejected_by_inventory_validator(self):
        with tempfile.TemporaryDirectory() as tmp:
            output=Path(tmp)/'unknown.csv'
            run=subprocess.run([sys.executable,str(SKILL/'scripts/cyclic_foreground.py'),str(EXAMPLES/'variable-censored.json'),
                                '--inventory-csv',str(output)],capture_output=True,text=True)
            self.assertEqual(run.returncode,0,run.stderr)
            with output.open() as f: rows=list(csv.DictReader(f))
            self.assertTrue(all(row['amount']=='' for row in rows))
            validation=subprocess.run([sys.executable,str(SKILL/'scripts/validate_inventory.py'),str(output)],capture_output=True,text=True)
            self.assertNotEqual(validation.returncode,0)

class InventoryWriteTests(unittest.TestCase):
    def test_failed_manifest_write_leaves_no_partial_inventory(self):
        from unittest import mock
        import cyclic_foreground
        raw = (EXAMPLES / 'constant.json').read_bytes()
        result = build(json.loads(raw))
        with tempfile.TemporaryDirectory() as temp:
            inventory = Path(temp) / 'inventory.csv'
            manifest = Path(temp) / 'inventory.csv.manifest.json'
            real_open = Path.open

            def failing_open(path, *args, **kwargs):
                if path == manifest:
                    raise OSError('simulated manifest failure')
                return real_open(path, *args, **kwargs)

            with mock.patch.object(Path, 'open', failing_open):
                with self.assertRaises(OSError):
                    cyclic_foreground.write_inventory(result, raw, 'constant.json', inventory)
            self.assertFalse(inventory.exists())
            self.assertFalse(manifest.exists())
            # The same call succeeds afterwards instead of reporting an existing inventory.
            self.assertEqual(cyclic_foreground.write_inventory(result, raw, 'constant.json', inventory), manifest)
            self.assertTrue(inventory.is_file() and manifest.is_file())

    def test_existing_manifest_is_not_removed(self):
        import cyclic_foreground
        raw = (EXAMPLES / 'constant.json').read_bytes()
        result = build(json.loads(raw))
        with tempfile.TemporaryDirectory() as temp:
            inventory = Path(temp) / 'inventory.csv'
            manifest = Path(temp) / 'inventory.csv.manifest.json'
            manifest.write_text('keep', encoding='utf-8')
            with self.assertRaises(FileExistsError):
                cyclic_foreground.write_inventory(result, raw, 'constant.json', inventory)
            self.assertEqual(manifest.read_text(encoding='utf-8'), 'keep')
            self.assertFalse(inventory.exists())


if __name__=='__main__': unittest.main()
