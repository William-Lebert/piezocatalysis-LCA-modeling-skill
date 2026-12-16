"""Physical and functional-unit checks using fictional cycle observations."""
import copy
import csv
import errno
import hashlib
import io
import json
import os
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
    """Outputs are published only when complete; cleanup never deletes a file this call did not create."""

    def setUp(self):
        import cyclic_foreground
        self.module = cyclic_foreground
        self.raw = (EXAMPLES / 'constant.json').read_bytes()
        self.result = build(json.loads(self.raw))
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dir = Path(temp.name)
        self.inventory = self.dir / 'inventory.csv'
        self.manifest = self.dir / 'inventory.csv.manifest.json'
        self.real_publish = cyclic_foreground._publish_new

    def write(self):
        return self.module.write_inventory(self.result, self.raw, 'constant.json', self.inventory)

    def second_publish(self, action):
        """Publish the inventory normally, then run action instead of publishing the manifest."""
        from unittest import mock
        real = self.module._publish_new

        def publish(path, data, temp_failures):
            if path == self.manifest:
                return action()
            return real(path, data, temp_failures)
        return mock.patch.object(self.module, '_publish_new', publish)

    def assert_no_temporary_files(self):
        self.assertEqual([p.name for p in self.dir.iterdir() if p.name.endswith('.tmp')], [])

    def test_success_and_reference_bytes(self):
        self.assertEqual(self.write(), self.manifest)
        manifest = json.loads(self.manifest.read_text(encoding='utf-8'))
        self.assertEqual(manifest['inventory_sha256'], hashlib.sha256(self.inventory.read_bytes()).hexdigest())
        self.assert_no_temporary_files()

    def test_failed_manifest_removes_own_inventory_and_retry_succeeds(self):
        def fail():
            raise OSError(errno.ENOSPC, 'No space left on device')
        with self.second_publish(fail), self.assertRaises(OSError) as caught:
            self.write()
        self.assertEqual(caught.exception.errno, errno.ENOSPC)
        self.assertFalse(self.inventory.exists() or self.manifest.exists())
        self.assertEqual(self.write(), self.manifest)

    def test_partial_temporary_write_publishes_nothing(self):
        from unittest import mock
        real_fdopen = os.fdopen

        class Full:
            def __init__(self, stream):
                self.stream = stream
            def __enter__(self):
                return self
            def __exit__(self, *exc):
                self.stream.close()
            def write(self, data):
                self.stream.write(data[:9])
                raise OSError(errno.ENOSPC, 'No space left on device')
            def fileno(self):
                return self.stream.fileno()

        with mock.patch.object(self.module.os, 'fdopen', lambda fd, mode: Full(real_fdopen(fd, mode))):
            with self.assertRaises(OSError):
                self.write()
        self.assertFalse(self.inventory.exists() or self.manifest.exists())
        self.assert_no_temporary_files()

    def test_failed_flush_and_close_keep_first_error_and_allow_retry(self):
        from unittest import mock

        class LimitedFile(io.FileIO):
            # Exercise a real BufferedWriter retry on close after a partial flush.
            def write(self, data):
                if self.tell() == 0:
                    return super().write(data[:9])
                if not getattr(self, 'failed', False):
                    self.failed = True
                    raise OSError(errno.ENOSPC, 'first flush full')
                raise OSError(errno.EIO, 'close retry failed')

        real_open, real_fdopen = Path.open, os.fdopen
        for exclusive in (False, True):
            for manifest in (False, True):
                with self.subTest(exclusive=exclusive, manifest=manifest), tempfile.TemporaryDirectory() as td:
                    inventory = Path(td) / 'inventory.csv'
                    sidecar = inventory.with_name('inventory.csv.manifest.json')
                    target = sidecar if manifest else inventory

                    def write():
                        return self.module.write_inventory(self.result, self.raw, 'constant.json', inventory)

                    def limited_open(path, mode='r', *args, **kwargs):
                        if path == target and mode == 'xb':
                            return io.BufferedWriter(LimitedFile(path, mode))
                        return real_open(path, mode, *args, **kwargs)

                    def limited_fdopen(fd, mode):
                        if not exclusive and inventory.exists() == manifest:
                            return io.BufferedWriter(LimitedFile(fd, mode))
                        return real_fdopen(fd, mode)

                    with mock.patch.object(os, 'fdopen', limited_fdopen), \
                            mock.patch.object(Path, 'open', limited_open), \
                            mock.patch.object(os, 'link', side_effect=OSError(errno.ENOTSUP, 'unsupported')
                                              if exclusive else os.link), \
                            self.assertRaisesRegex(OSError, 'first flush full') as caught:
                        write()
                    self.assertEqual(caught.exception.errno, errno.ENOSPC)
                    self.assertIn('close retry failed', ' '.join(caught.exception.__notes__))
                    self.assertEqual(list(Path(td).iterdir()), [])
                    self.assertEqual(write(), sidecar)

    def test_exclusive_short_writes_and_close_failure(self):
        from unittest import mock

        class ShortWriter(io.FileIO):
            def write(self, data):
                return super().write(data[:64])

            def close(self):
                super().close()
                if fail_close:
                    raise OSError(errno.EIO, 'close failed')

        real_open = Path.open

        def short_open(path, mode='r', *args, **kwargs):
            if path == self.manifest and mode == 'xb':
                return ShortWriter(path, mode)
            return real_open(path, mode, *args, **kwargs)

        with mock.patch.object(Path, 'open', short_open), \
                mock.patch.object(os, 'link', side_effect=OSError(errno.ENOTSUP, 'unsupported')):
            fail_close = True
            with self.assertRaisesRegex(OSError, 'close failed'):
                self.write()
            self.assertEqual(list(self.dir.iterdir()), [])
            fail_close = False
            self.write()
        manifest = json.loads(self.manifest.read_bytes())
        self.assertEqual(manifest['inventory_sha256'], hashlib.sha256(self.inventory.read_bytes()).hexdigest())

    def test_replaced_inventory_is_kept_and_reported(self):
        def replace_then_fail():
            self.inventory.unlink()
            self.inventory.write_bytes(b'other writer')
            raise OSError(errno.ENOSPC, 'No space left on device')
        with self.second_publish(replace_then_fail), self.assertRaises(OSError) as caught:
            self.write()
        self.assertEqual(self.inventory.read_bytes(), b'other writer')
        self.assertEqual(caught.exception.errno, errno.ENOSPC)
        self.assertIn('replaced by another file', ' '.join(caught.exception.__notes__))

    def test_denied_cleanup_keeps_original_error_and_lists_residue(self):
        from unittest import mock
        real_unlink = Path.unlink

        def unlink(path, *args, **kwargs):
            if path.name.startswith('.inventory.csv.') and path.name.endswith('.discard'):
                raise PermissionError(errno.EACCES, 'Permission denied')
            return real_unlink(path, *args, **kwargs)

        def fail():
            raise OSError(errno.ENOSPC, 'No space left on device')
        with self.second_publish(fail), mock.patch.object(Path, 'unlink', unlink), \
                self.assertRaises(OSError) as caught:
            self.write()
        self.assertEqual(caught.exception.errno, errno.ENOSPC)
        notes = ' '.join(caught.exception.__notes__)
        self.assertIn(str(self.inventory), notes)
        self.assertIn('Permission denied', notes)

    def test_interrupt_is_preserved_after_cleanup(self):
        def interrupt():
            raise KeyboardInterrupt
        with self.second_publish(interrupt), self.assertRaises(KeyboardInterrupt):
            self.write()
        self.assertFalse(self.inventory.exists())

    def test_interrupt_with_denied_cleanup_is_still_an_interrupt(self):
        from unittest import mock
        def interrupt():
            raise KeyboardInterrupt
        with self.second_publish(interrupt), \
                mock.patch.object(Path, 'unlink', side_effect=PermissionError(errno.EACCES, 'Permission denied')), \
                self.assertRaises(KeyboardInterrupt) as caught:
            self.write()
        self.assertIn('cleanup incomplete', ' '.join(caught.exception.__notes__))

    def test_existing_outputs_are_never_replaced(self):
        self.manifest.write_text('keep', encoding='utf-8')
        with self.assertRaises(FileExistsError):
            self.write()
        self.assertEqual(self.manifest.read_text(encoding='utf-8'), 'keep')
        self.assertFalse(self.inventory.exists())

    def test_target_created_by_another_writer_is_not_replaced(self):
        def race():
            self.manifest.write_text('other writer', encoding='utf-8')
            return self.real_publish(self.manifest, b'ours', [])
        with self.second_publish(race), self.assertRaises(FileExistsError):
            self.write()
        self.assertEqual(self.manifest.read_text(encoding='utf-8'), 'other writer')
        self.assertFalse(self.inventory.exists())
        self.assert_no_temporary_files()

    def test_volume_without_hard_links_uses_exclusive_creation(self):
        from unittest import mock
        expected_dir = self.dir / 'expected'
        expected_dir.mkdir()
        self.module.write_inventory(self.result, self.raw, 'constant.json', expected_dir / 'inventory.csv')
        with mock.patch.object(self.module.os, 'link', side_effect=OSError(errno.EPERM, 'Operation not permitted')):
            self.write()
        self.assertEqual(self.inventory.read_bytes(), (expected_dir / 'inventory.csv').read_bytes())
        self.assert_no_temporary_files()

    def leftovers(self):
        return sorted(p.name for p in self.dir.iterdir() if p.name.startswith('.'))

    def test_replacement_after_ownership_check_is_kept(self):
        """A file that lands at the target while ours is being removed must survive (Codex late race)."""
        from unittest import mock
        real_rename = os.rename

        def rename(src, dst):
            real_rename(src, dst)
            if Path(src) == self.inventory:
                self.inventory.write_bytes(b'late writer')

        def fail():
            raise OSError(errno.ENOSPC, 'No space left on device')
        with self.second_publish(fail), mock.patch.object(self.module.os, 'rename', rename), \
                self.assertRaises(OSError) as caught:
            self.write()
        self.assertEqual(caught.exception.errno, errno.ENOSPC)
        self.assertEqual(self.inventory.read_bytes(), b'late writer')
        self.assertFalse(self.manifest.exists())
        self.assertEqual(self.leftovers(), [])

    def test_replacement_restore_failure_keeps_file_and_names_it(self):
        from unittest import mock
        real_link = os.link

        def link(src, dst):
            if Path(src).name.endswith('.discard'):
                raise OSError(errno.EIO, 'Input/output error')
            return real_link(src, dst)

        def replace_then_fail():
            self.inventory.unlink()
            self.inventory.write_bytes(b'other writer')
            raise OSError(errno.ENOSPC, 'No space left on device')
        with self.second_publish(replace_then_fail), mock.patch.object(self.module.os, 'link', link), \
                self.assertRaises(OSError) as caught:
            self.write()
        kept = [p for p in self.dir.iterdir() if p.name.endswith('.discard')]
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0].read_bytes(), b'other writer')
        self.assertIn(str(kept[0]), ' '.join(caught.exception.__notes__))

    def test_inventory_replaced_before_manifest_is_not_reported_as_success(self):
        def replace_then_publish():
            self.inventory.unlink()
            self.inventory.write_bytes(b'other writer')
            return self.real_publish(self.manifest, b'{}\n', [])
        with self.second_publish(replace_then_publish), self.assertRaises(FileExistsError) as caught:
            self.write()
        self.assertIn('replaced or modified', str(caught.exception))
        self.assertEqual(self.inventory.read_bytes(), b'other writer')
        self.assertFalse(self.manifest.exists())
        self.assertEqual(self.leftovers(), [])

    def test_cli_mismatched_pair_exits_nonzero(self):
        probe = (
            'import runpy, sys\n'
            'from pathlib import Path\n'
            f'sys.path.insert(0, {str(SKILL / "scripts")!r})\n'
            'import cyclic_foreground as m\n'
            'real = m._publish_new\n'
            'def publish(path, data, temp_failures):\n'
            '    if path.name.endswith(".manifest.json"):\n'
            '        csv = path.with_name(path.name[:-len(".manifest.json")])\n'
            '        csv.unlink(); csv.write_bytes(b"other writer")\n'
            '    return real(path, data, temp_failures)\n'
            'm._publish_new = publish\n'
            f'sys.argv = ["cyclic_foreground.py", {str(EXAMPLES / "constant.json")!r}, "--inventory-csv", {str(self.inventory)!r}]\n'
            'sys.exit(m.main())\n'
        )
        done = subprocess.run([sys.executable, '-c', probe], capture_output=True, text=True)
        self.assertEqual(done.returncode, 1, done.stderr)
        self.assertEqual(self.inventory.read_bytes(), b'other writer')
        self.assertFalse(self.manifest.exists())

    def test_link_io_error_is_not_masked_by_fallback(self):
        from unittest import mock
        with mock.patch.object(self.module.os, 'link', side_effect=OSError(errno.EIO, 'Input/output error')), \
                self.assertRaises(OSError) as caught:
            self.write()
        self.assertEqual(caught.exception.errno, errno.EIO)
        self.assertFalse(self.inventory.exists() or self.manifest.exists())
        self.assertEqual(self.leftovers(), [])

    def test_temporary_file_left_after_success_is_reported(self):
        from unittest import mock
        real_unlink = Path.unlink

        def unlink(path, *args, **kwargs):
            if path.name.endswith('.tmp'):
                raise PermissionError(errno.EACCES, 'Permission denied')
            return real_unlink(path, *args, **kwargs)
        with mock.patch.object(Path, 'unlink', unlink), self.assertWarns(RuntimeWarning) as caught:
            self.assertEqual(self.write(), self.manifest)
        message = str(caught.warning)
        self.assertIn('temporary file', message)
        for name in [p.name for p in self.dir.iterdir() if p.name.endswith('.tmp')]:
            self.assertIn(name, message)
        manifest = json.loads(self.manifest.read_text(encoding='utf-8'))
        self.assertEqual(manifest['inventory_sha256'], hashlib.sha256(self.inventory.read_bytes()).hexdigest())

    def test_temporary_file_left_after_failure_is_in_notes(self):
        from unittest import mock
        real_unlink = Path.unlink

        def unlink(path, *args, **kwargs):
            if path.name.endswith('.tmp'):
                raise PermissionError(errno.EACCES, 'Permission denied')
            return real_unlink(path, *args, **kwargs)

        def fail():
            raise OSError(errno.ENOSPC, 'No space left on device')
        with self.second_publish(fail), mock.patch.object(Path, 'unlink', unlink), \
                self.assertRaises(OSError) as caught:
            self.write()
        self.assertEqual(caught.exception.errno, errno.ENOSPC)
        self.assertIn('temporary file', ' '.join(caught.exception.__notes__))
        self.assertFalse(self.inventory.exists())

    def test_cli_reports_original_error_and_cleanup_residue(self):
        script = SKILL / 'scripts/cyclic_foreground.py'
        probe = (
            'import errno, runpy, sys\n'
            'from pathlib import Path\n'
            f'sys.path.insert(0, {str(SKILL / "scripts")!r})\n'
            'import cyclic_foreground as m\n'
            'real = m._publish_new\n'
            'def publish(path, data, temp_failures):\n'
            '    if path.name.endswith(".manifest.json"):\n'
            '        raise OSError(errno.ENOSPC, "No space left on device")\n'
            '    return real(path, data, temp_failures)\n'
            'm._publish_new = publish\n'
            'Path.unlink = lambda self, *a, **k: (_ for _ in ()).throw(PermissionError(errno.EACCES, "Permission denied"))\n'
            f'sys.argv = ["cyclic_foreground.py", {str(EXAMPLES / "constant.json")!r}, "--inventory-csv", {str(self.inventory)!r}]\n'
            'sys.exit(m.main())\n'
        )
        done = subprocess.run([sys.executable, '-c', probe], capture_output=True, text=True)
        self.assertEqual(done.returncode, 1)
        lines = done.stderr.strip().splitlines()
        self.assertIn('No space left on device', lines[0])
        self.assertIn('cleanup incomplete', lines[1])
        self.assertIn(str(self.inventory), lines[1])
        self.assertTrue(script.is_file())


if __name__=='__main__': unittest.main()
