"""Exercise the real foreground batch and JSON-RPC client against a synthetic process."""
from copy import deepcopy
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import threading
import unittest
from unittest.mock import patch

from test_foreground_lcia import fixture, ledger, uuid
from test_openlca_readonly import encode_reply
from foreground_lcia import run
from openlca_readonly import Client


def batch():
    binding, template = fixture()
    samples = ledger(template)
    samples.update(attempted_samples=4, valid_samples=3, invalid_samples=1, samples=[])
    for i in range(1, 5):
        row = deepcopy(template)
        row.update(sample_id=i, paired_row=i)
        row['foreground']['functional_unit_flows'][0]['amount'] = i
        if i == 3:
            row.update(status='invalid', reason='synthetic missing input')
        samples['samples'].append(row)
    return samples, binding


def ref(i):
    return {'@id': uuid(i)}


PROCESS = {**ref(2), '@type': 'Process'}
FLOW = {**ref(7), 'flowType': 'ELEMENTARY_FLOW'}
UNIT = {**ref(9), 'name': 'kWh'}
OUTPUT = dict(internalId=1, flow={**ref(8), 'flowType': 'PRODUCT_FLOW'},
              isInput=False, amount=1, isQuantitativeReference=True)
CATEGORY = {**ref(6), 'refUnit': 'impact units'}
ENTITIES = {
    'ProductSystem': dict(refProcess=PROCESS, processes=[PROCESS], refExchange=OUTPUT,
                          targetAmount=1, targetUnit=ref(4), targetFlowProperty=ref(5)),
    'Process': dict(exchanges=[OUTPUT, dict(flow=FLOW, isInput=False, amountFormula='kwh',
                                            unit=UNIT, flowProperty=ref(10))]),
    'ImpactMethod': dict(impactCategories=[CATEGORY]),
    'ImpactCategory': dict(refUnit='impact units', impactFactors=[
        dict(flow=FLOW, unit=UNIT, flowProperty=ref(10), value=1.5)]),
}


class BatchHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        self.server.calls.append(request)
        method, params = request['method'], request['params']
        # Only the second calculation is faulted. Its result ID is the requested kWh.
        failure = self.server.faults.get(method) if params.get('@id') == '2' else None
        reply = {'jsonrpc': '2.0', 'id': request['id']}
        if failure == 'reject':
            reply['error'] = {'code': -32000, 'message': 'synthetic disposal refused'}
        else:
            reply['result'] = self.result(method, params)
        raw = encode_reply(reply, method, failure)
        self.send_response(200)
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def result(self, method, params):
        if method == 'data/get':
            return {**params, **ENTITIES[params['@type']]}
        if method == 'data/get/descriptors':
            return [ref({'ProductSystem': 1, 'ImpactMethod': 3}[params['@type']])]
        if method == 'data/get/parameters':
            return [dict(context=PROCESS, name='kwh')]
        if method == 'result/calculate':
            return {'@id': str(int(params['parameters'][0]['value'])), 'isReady': True}
        if method == 'result/total-impacts':
            return [dict(impactCategory=CATEGORY, amount=1.5 * int(params['@id']))]
        if method == 'result/total-flows':
            return [dict(enviFlow=dict(flow=FLOW), amount=int(params['@id']))]
        if method == 'result/dispose':
            return params
        raise AssertionError(method)


class BatchIsolationTests(unittest.TestCase):
    def setUp(self):
        self.server = HTTPServer(('127.0.0.1', 0), BatchHandler)
        self.addCleanup(self.server.server_close)
        thread = threading.Thread(target=self.server.serve_forever, args=(0.01,), daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(self.server.shutdown)

    def calculate_batch(self, impacts=None, dispose=None):
        self.server.calls = []
        self.server.faults = {'result/total-impacts': impacts, 'result/dispose': dispose}
        context = dict(database='synthetic', database_sha256='a' * 64)
        return run(Client(self.server.server_port), *batch(), context, 5)

    def run_batch(self, impacts=None, dispose=None):
        report = self.calculate_batch(impacts, dispose)
        calls = self.server.calls
        # Each valid row must attempt cleanup before the next calculation.
        events = []
        for call in calls:
            params = call['params']
            if call['method'] == 'result/calculate':
                events.append(('calculate', params['parameters'][0]['value']))
            elif call['method'] == 'result/dispose':
                events.append(('dispose', params['@id']))
        self.assertEqual(events, [('calculate', 1), ('dispose', '1'),
                                  ('calculate', 2), ('dispose', '2'),
                                  ('calculate', 4), ('dispose', '4')])
        self.assertEqual([c['params']['@id'] for c in calls if c['method'] == 'result/total-flows'],
                         ['1', '4'] if impacts else ['1', '2', '4'])
        return report

    def assert_batch(self, report, failures, mean):
        self.assertEqual(report['attempted_samples'], 4)
        self.assertEqual(report['invalid_foreground'], 1)
        self.assertEqual(report['engine_or_binding_failures'], failures)
        self.assertEqual(report['calculated_samples'], 3 - failures)
        stats, = report['impact_statistics']
        self.assertEqual((stats['count'], stats['mean']), (3 - failures, mean))

    def test_ambiguous_or_malformed_factors_fail_before_batch_calculation(self):
        category = ENTITIES['ImpactCategory']
        factor, = category['impactFactors']
        compact = dict(factor, flow={'@id': uuid(7).replace('-', '')}, value=8.8)
        for factors, reason in (
            ([factor, factor], 'multiple_factors_review_required'),
            ([factor, compact], 'multiple_factors_review_required'),
            ([compact, factor], 'multiple_factors_review_required'),
            ([factor, None], 'factor_data_unavailable'),
            ([factor, dict(factor, flow={'@id': uuid(7) + ' '})], 'factor_data_unavailable'),
        ):
            with self.subTest(factors=factors), patch.dict(category, impactFactors=factors):
                report = self.calculate_batch()
                self.assertFalse(any(c['method'].startswith('result/') for c in self.server.calls))
                self.assert_batch(report, 3, None)
                for row in report['samples']:
                    self.assertFalse({'impacts', 'inventory', 'result_id'} & row.keys())
                    if row['sample_id'] == 3:
                        self.assertEqual((row['status'], row['reason']), ('invalid_foreground', 'synthetic missing input'))
                    else:
                        self.assertEqual((row['status'], row['stage']), ('failed', 'preflight'))
                        self.assertIn(uuid(6), row['reason'])
                        self.assertIn(reason, row['reason'])
        self.assert_batch(self.run_batch(), 0, 3.5)

    def test_single_compact_factor_id_is_not_missing(self):
        category = ENTITIES['ImpactCategory']
        factor, = category['impactFactors']
        compact = dict(factor, flow={'@id': uuid(7).replace('-', '')})
        with patch.dict(category, impactFactors=[compact]):
            self.assert_batch(self.run_batch(), 0, 3.5)

    def test_normal_batch_matches_absolute_impacts_and_inventory(self):
        report = self.run_batch()
        self.assert_batch(report, 0, 3.5)
        rows = report['samples']
        self.assertEqual([r['sample_id'] for r in rows], [1, 2, 3, 4])
        self.assertEqual((rows[2]['status'], rows[2]['reason']),
                         ('invalid_foreground', 'synthetic missing input'))
        self.assertFalse({'impacts', 'inventory', 'result_id'} & rows[2].keys())
        for i, impact in [(1, 1.5), (2, 3.0), (4, 6.0)]:
            row = rows[i - 1]
            self.assertEqual((row['status'], row['result_id']), ('calculated', str(i)))
            self.assertEqual(row['inventory'], {uuid(7): i})
            self.assertEqual(row['impacts'], [dict(category_id=uuid(6), unit='impact units', amount=impact)])

    def assert_isolated(self, reason, **faults):
        normal = self.run_batch()['samples']
        report = self.run_batch(**faults)
        self.assert_batch(report, 1, 3.75)
        rows = report['samples']
        self.assertEqual(len(rows), 4)
        for i in (0, 2, 3):
            self.assertEqual(rows[i], normal[i])
        failed = rows[1]
        self.assertEqual((failed['sample_id'], failed['status'], failed['stage']), (2, 'failed', 'calculation'))
        self.assertFalse({'impacts', 'inventory', 'result_id'} & failed.keys())
        self.assertRegex(failed['reason'], reason)

    def test_duplicate_impact_amount_isolated(self):
        self.assert_isolated(r'^result/total-impacts: .*duplicate JSON key', impacts='duplicate-amount')

    def test_deep_impact_reply_isolated(self):
        self.assert_isolated(r'^result/total-impacts: JSON response exceeds nesting limit',
                             impacts='deep-result/total-impacts')

    def test_disposal_refused_after_successful_calculation(self):
        self.assert_isolated(r'^failed to dispose result 2: result/dispose: .*synthetic disposal refused',
                             dispose='reject')

    def test_deep_disposal_reply_isolated(self):
        self.assert_isolated(r'^failed to dispose result 2: result/dispose: JSON response exceeds nesting limit',
                             dispose='deep-result/dispose')

    def test_disposal_failure_preserves_original_impact_error(self):
        self.assert_isolated(r'^result/total-impacts: .*duplicate JSON key.*additionally failed to dispose '
                             r'result 2: result/dispose: JSON response exceeds nesting limit',
                             impacts='duplicate-amount', dispose='deep-result/dispose')
