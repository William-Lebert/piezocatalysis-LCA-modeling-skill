"""Integration of the existing evidence readers. No live endpoint needed."""
import csv
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import test_foreground_links as links
import test_lcia_coverage_matrix as factors
from test_experimental_quality import case, record
import foreground_links
from research_review import review_evidence


class ResearchReviewTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.calc = self.root / 'calculation.json'
        self.experiments = self.root / 'experiments.json'
        self.mapping = self.root / 'mapping.csv'
        self.f = factors.CoverageMatrixTests()
        self.f.setUp()
        self.data = self.f.calculation
        target = {'@type': 'ProductSystem', '@id': 'aaaa0000-0000-4000-8000-000000000001'}
        self.data.update(target=target, functional_unit_user_asserted='1 kg synthetic service')
        self.data['setup'].update(target=target, amount=1)
        for row in self.data['impacts']:
            row.update(amount=10, contributions=[{'amount': 10, 'techFlow': {}}])
        self.calc.write_text(json.dumps(self.data))
        self.client = self.f.client

    def run_review(self, **options):
        with patch('research_review.Client', return_value=self.client):
            return review_evidence(calculation=self.calc, port=8080, **options)

    def with_mapping(self):
        fixture = links.ForegroundLinksTest()
        fixture.setUp()
        system, rows = fixture.v21()
        self.client = fixture.entities
        self.data['setup']['target'] = self.data['target'] = {'@id': fixture.system}
        with self.mapping.open('w', newline='', encoding='utf-8-sig') as stream:
            writer = csv.DictWriter(stream, fieldnames=rows[0])
            writer.writeheader()
            writer.writerows(rows)
        raw = foreground_links.report_bytes(self.client, fixture.system, rows)
        self.data['foreground_links_sha256'] = hashlib.sha256(raw).hexdigest()
        self.calc.write_text(json.dumps(self.data))
        return system, rows

    def test_provider_digest_changes_and_recovers(self):
        system, _ = self.with_mapping()
        good, code = self.run_review(mapping=self.mapping)
        self.assertEqual(code, 0)
        self.assertEqual(good['sections']['providers']['counts'], {'linked': 2})
        self.assertEqual(good['inputs_sha256']['mapping'], hashlib.sha256(self.mapping.read_bytes()).hexdigest())
        system['targetAmount'] = 2
        failed, code = self.run_review(mapping=self.mapping)
        self.assertEqual(code, 2)
        self.assertIn('digest mismatch', failed['sections']['providers']['reason'])
        self.assertNotIn('counts', failed['sections']['providers'])
        system['targetAmount'] = 1
        self.assertEqual(self.run_review(mapping=self.mapping), (good, 0))

    def test_duplicate_process_alias_rejected_before_hashing(self):
        system, rows = self.with_mapping()
        system['processes'].append({'@id': rows[0]['consumer_uuid'].replace('-', '')})
        with self.assertRaisesRegex(ValueError, 'duplicate process'):
            foreground_links.inspect(self.client, system['@id'], rows)

    def test_missing_binding_is_located_without_inventing_amounts(self):
        system, rows = self.with_mapping()
        rows[1]['provider_uuid'] = ''
        with self.mapping.open('w', newline='') as stream:
            writer = csv.DictWriter(stream, fieldnames=rows[0])
            writer.writeheader()
            writer.writerows(rows)
        raw = foreground_links.report_bytes(self.client, system['@id'], rows)
        self.data['foreground_links_sha256'] = hashlib.sha256(raw).hexdigest()
        self.calc.write_text(json.dumps(self.data))
        report, code = self.run_review(mapping=self.mapping)
        self.assertEqual(code, 0)
        section = report['sections']['providers']
        self.assertEqual(section['status'], 'REVIEW_REQUIRED')
        issue, = section['issues']
        self.assertEqual((issue['row'], issue['exchange_key'], issue['status']), (3, 'activity:precursor', 'not_checked'))
        self.assertFalse(issue['amount_known'])

    def test_factor_zero_missing_and_duplicate_isolation(self):
        opts = dict(flow_ids=self.f.flow_ids[:2])
        clean, code = self.run_review(**opts)
        self.assertEqual(code, 0)
        checks = clean['sections']['factors']['checks']
        self.assertEqual([x['factor_value'] for x in checks], [1, 0, None, 2])
        self.assertEqual(checks[1]['status'], 'explicit_zero_factor')
        self.assertEqual(checks[2]['status'], 'no_characterization_factor')
        rows = self.client.entities[self.f.climate_id]['impactFactors']
        rows.append(rows[0])
        changed, code = self.run_review(**opts)
        self.assertEqual(code, 0)
        section = changed['sections']['factors']
        self.assertEqual(section['status'], 'REVIEW_REQUIRED')
        self.assertEqual(section['checks'][0]['status'], 'multiple_factors_review_required')
        self.assertIsNone(section['checks'][0]['factor_value'])
        self.assertEqual(section['checks'][1:], checks[1:])
        rows.pop()
        self.assertEqual(self.run_review(**opts), (clean, 0))

    def test_missing_mapping_does_not_hide_factors(self):
        report, code = self.run_review(mapping=self.mapping, flow_ids=self.f.flow_ids[:1])
        self.assertEqual(code, 2)
        self.assertEqual(report['sections']['providers']['status'], 'BLOCKED')
        self.assertEqual(report['sections']['factors']['status'], 'PASS')
        self.assertEqual(report['status'], 'BLOCKED')

    def test_invalid_calculation_stops_reads_and_keeps_experiments(self):
        self.experiments.write_text(json.dumps({'campaigns': [case('a', record())]}))
        self.data['setup']['target'] = self.data['impact_method']
        for raw in (b'{"target":1,"target":2}', b'{"amount":NaN}', json.dumps(self.data).encode()):
            self.calc.write_bytes(raw)
            report, code = self.run_review(flow_ids=self.f.flow_ids, experiments=self.experiments)
            self.assertEqual(code, 2)
            self.assertEqual(report['sections']['factors']['status'], 'BLOCKED')
            self.assertEqual(report['sections']['experiments']['campaigns'][0]['id'], 'a')
            self.assertFalse(self.client.reads)

    def assert_invalid_impact_unit(self, unit):
        self.data['impacts'][0]['category']['refUnit'] = unit
        self.calc.write_text(json.dumps(self.data))
        report, code = review_evidence(calculation=self.calc)
        self.assertEqual(code, 0)
        section = report['sections']['calculation']
        self.assertEqual(section['status'], 'REVIEW_REQUIRED')
        self.assertEqual(section['issues'], [{'category_uuid': self.f.climate_id, 'status': 'unit_missing'}])
        self.assertEqual(section['categories'][self.f.climate_id]['unit'], unit)
        self.assertTrue(section['categories'][self.f.toxicity_id]['contributions_reconcile'])

    def test_invalid_impact_unit_blank(self):
        self.assert_invalid_impact_unit('   ')

    def test_invalid_impact_unit_boolean(self):
        self.assert_invalid_impact_unit(True)

    def test_invalid_impact_unit_array(self):
        self.assert_invalid_impact_unit(['kg'])

    def test_category_unit_invalid_on_both_sides_blocks_factor_comparison(self):
        self.data['impacts'][0]['category']['refUnit'] = ' '
        self.client.entities[self.f.climate_id]['refUnit'] = ' '
        self.calc.write_text(json.dumps(self.data))
        report, code = self.run_review(flow_ids=self.f.flow_ids[:1])
        self.assertEqual(code, 2)
        self.assertEqual(report['sections']['factors']['status'], 'BLOCKED')
        self.assertIn('unit', report['sections']['factors']['reason'])
        self.assertEqual(report['sections']['calculation']['status'], 'REVIEW_REQUIRED')

    def test_contribution_mismatch_and_missing_unit_are_diagnosed(self):
        self.data['impacts'][0]['amount'] = 0
        self.data['impacts'][1]['category'].pop('refUnit')
        self.calc.write_text(json.dumps(self.data))
        report, code = review_evidence(calculation=self.calc)
        self.assertEqual(code, 0)
        self.assertEqual([x['status'] for x in report['sections']['calculation']['issues']],
                         ['sum_mismatch', 'unit_missing'])
        self.assertEqual(report['sections']['factors']['status'], 'NOT_EVALUATED')

    def test_offline_cli_preserves_qualifiers_and_digest(self):
        item = record()
        item['cycles'][0]['effluent_concentration'].update(value=None, qualifier='below_lod', limit=1)
        item['cycles'][1]['effluent_concentration'].update(value=None, qualifier='below_loq', limit=2)
        item['dry_yield'].update(value=None, qualifier='missing')
        raw = json.dumps({'campaigns': [case('a', item)]}).encode('utf-8-sig')
        self.experiments.write_bytes(raw)
        run = subprocess.run([sys.executable, str(Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts/piezolca.py'),
                              'review', '--experiments', str(self.experiments)], capture_output=True)
        self.assertEqual(run.returncode, 0, run.stderr)
        report = json.loads(run.stdout)
        self.assertEqual(report['status'], 'REVIEW_REQUIRED')
        self.assertEqual(report['inputs_sha256']['experiments'], hashlib.sha256(raw).hexdigest())
        gaps = report['sections']['experiments']['non_exact']
        self.assertEqual({v['qualifier']: v['limit'] for v in gaps}, {'missing': None, 'below_lod': 1, 'below_loq': 2})
        self.assertTrue(all(v['value'] is None for v in gaps))
        for k in ('providers', 'factors', 'calculation'):
            self.assertEqual(report['sections'][k]['status'], 'NOT_EVALUATED')

    def test_offline_review_never_probes_ipc_and_keeps_zero(self):
        self.data['impacts'][0].update(amount=0, contributions=[{'amount': 0, 'techFlow': {}}])
        self.data['impacts'][1].pop('contributions')
        self.calc.write_text(json.dumps(self.data))
        with patch('research_review.Client') as client:
            report, code = review_evidence(calculation=self.calc)
            client.assert_not_called()
        self.assertEqual(code, 0)
        rows = report['sections']['calculation']['categories']
        self.assertTrue(rows[self.f.climate_id]['contributions_reconcile'])
        self.assertEqual(rows[self.f.climate_id]['amount'], 0)
        self.assertIsNone(rows[self.f.toxicity_id]['contributions_reconcile'])
        self.assertEqual(report['sections']['providers']['status'], 'NOT_EVALUATED')

    def test_invalid_experiment_preserves_valid_link_and_factor_request_requires_port(self):
        self.with_mapping()
        self.experiments.write_bytes(b'{"campaigns":[],"campaigns":[]}')
        result, code = self.run_review(mapping=self.mapping, experiments=self.experiments)
        self.assertEqual(code, 2)
        self.assertIn('duplicate JSON key', result['sections']['experiments']['reason'])
        self.assertEqual(result['sections']['providers']['status'], 'PASS')
        with self.assertRaisesRegex(ValueError, 'port'):
            review_evidence(calculation=self.calc, flow_ids=self.f.flow_ids)

    def test_zero_total_requires_exact_zero_sum_even_if_saved_flag_says_true(self):
        self.data['impacts'][0].update(amount=0, contributions=[{'techFlow': {}, 'amount': 1e-16}],
                                     reconciliation={'within_tolerance': True})
        self.calc.write_text(json.dumps(self.data))
        report, _ = review_evidence(calculation=self.calc)
        self.assertFalse(report['sections']['calculation']['categories'][self.f.climate_id]['contributions_reconcile'])
