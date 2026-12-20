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


CONTEXT = dict(database='synthetic', database_sha256='a' * 64)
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
        if (method == 'result/dispose' and params['@id'] == '2'
                and self.server.faults.get('published') and self.server.faults.pop('bad_ack', False)):
            reply['result'] = {'@id': 'not-the-late-result'}
        elif failure == 'disconnect-once':
            self.server.faults.pop(method)
            self.close_connection = True
            return
        elif failure == 'reject':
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
            rid = str(int(params['parameters'][0]['value']))
            if rid == '2' and self.server.faults.get('late'):
                return {'@id': rid, 'isReady': False, 'isScheduled': True}
            return {'@id': rid, 'isReady': True, 'isScheduled': False}
        if method == 'result/state':
            if self.server.faults.get('published'):
                return self.server.faults['published']
            return {**params, 'isReady': False, 'isScheduled': True}
        if method == 'result/total-impacts':
            return [dict(impactCategory=CATEGORY, amount=1.5 * int(params['@id']))]
        if method == 'result/total-flows':
            return [dict(enviFlow=dict(flow=FLOW), amount=int(params['@id']))]
        if method == 'result/dispose':
            if params['@id'] == '4' and self.server.faults.get('late'):
                self.server.faults['published'] = self.server.faults['late']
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
        return run(Client(self.server.server_port), *batch(), CONTEXT, 5)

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

    def test_invalid_method_categories_fail_before_calculation_and_recover(self):
        baseline = self.run_batch()
        method = ENTITIES['ImpactMethod']
        alias = {'@id': uuid(6).replace('-', '')}
        for refs, reason in (
            (None, 'expected an impactCategories list'), ({}, 'expected an impactCategories list'),
            ([None], 'impactCategories[0]'), ([dict(CATEGORY, **{'@type': 'Flow'})], 'invalid impact category reference'),
            ([CATEGORY, {'@id': 'invalid'}], 'impactCategories[1]: invalid impact category UUID'),
            ([CATEGORY, CATEGORY], 'duplicate category'), ([CATEGORY, alias], 'duplicate category'),
            ([], 'do not match'),
        ):
            with self.subTest(refs=refs), patch.dict(method, impactCategories=refs):
                report = self.calculate_batch()
                self.assert_batch(report, 3, None)
                self.assertFalse(any(c['method'].startswith('result/') for c in self.server.calls))
                self.assertEqual(report['samples'][2], baseline['samples'][2])
                for row in report['samples']:
                    if row['sample_id'] == 3:
                        continue
                    self.assertEqual((row['status'], row['stage']), ('failed', 'preflight'))
                    self.assertIn(reason, row['reason'])
                    self.assertFalse({'impacts', 'inventory', 'result_id'} & row.keys())
        self.assertEqual(self.run_batch(), baseline)

    def test_method_binding_and_result_aliases_preserve_sample_statistics(self):
        baseline = self.run_batch()
        compact = uuid(6).replace('-', '')
        with patch.dict(ENTITIES['ImpactMethod'], impactCategories=[{'@id': compact}]):
            self.assertEqual(self.run_batch(), baseline)
        samples, binding = batch()
        binding['categories'] = {compact: 'impact units'}
        original = deepcopy(binding)
        report = run(Client(self.server.server_port), samples, binding, CONTEXT, 5)
        self.assertEqual(binding, original)
        self.assert_batch(report, 0, 3.5)
        self.assertEqual(report['impact_statistics'][0]['category_id'], compact)
        for row, expected in zip(report['samples'], baseline['samples']):
            if row['status'] == 'calculated':
                self.assertEqual(row['inventory'], expected['inventory'])
                self.assertEqual(row['impacts'], [dict(expected['impacts'][0], category_id=compact)])

    def test_wrong_result_category_type_isolated_after_disposal(self):
        baseline = self.run_batch()
        original = BatchHandler.result

        def reply(handler, method, params):
            result = original(handler, method, params)
            if method == 'result/total-impacts' and params['@id'] == '2':
                result[0]['impactCategory'] = dict(CATEGORY, **{'@type': 'Flow'})
            return result

        with patch.object(BatchHandler, 'result', reply):
            report = self.run_batch()
        self.assert_batch(report, 1, 3.75)
        failed = report['samples'][1]
        self.assertEqual((failed['status'], failed['stage']), ('failed', 'result_check'))
        self.assertIn('invalid impact category reference', failed['reason'])
        self.assertFalse({'impacts', 'inventory', 'result_id'} & failed.keys())
        self.assertEqual(report['samples'][2:], baseline['samples'][2:])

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
        self.assert_failed_sample(self.run_batch(**faults), normal, reason)

    def assert_failed_sample(self, report, normal, reason):
        self.assert_batch(report, 1, 3.75)
        rows = report['samples']
        self.assertEqual(len(rows), 4)
        for i in (0, 2, 3):
            self.assertEqual(rows[i], normal[i])
        failed = rows[1]
        self.assertEqual((failed['sample_id'], failed['status'], failed['stage']), (2, 'failed', 'calculation'))
        self.assertFalse({'impacts', 'inventory', 'result_id'} & failed.keys())
        self.assertRegex(failed['reason'], reason)

    def late_batch(self, published, **faults):
        normal = self.run_batch()['samples']
        self.server.calls = []
        self.server.faults = {'late': published, **faults}
        client = Client(self.server.server_port)
        with patch('openlca_readonly.RESULT_CLEANUP_WAIT_SECONDS', 0.05):
            report = run(client, *batch(), CONTEXT, 0.05)
        self.assert_failed_sample(report, normal,
                                  'timed out.*result 2:.*cleanup status deadline exceeded.*disposal acknowledged')
        return client

    def disposals(self):
        return [c['params']['@id'] for c in self.server.calls if c['method'] == 'result/dispose']

    def recover_one(self, client, reply):
        # Don't reuse result ID 2 while exercising the original client's pending queue.
        self.server.faults = {'published': reply}
        samples, binding = batch()
        samples.update(samples=samples['samples'][:1], attempted_samples=1, valid_samples=1,
                       invalid_samples=0)
        row, = run(client, samples, binding, CONTEXT, 1)['samples']
        self.assertEqual(row['inventory'], {uuid(7): 1})
        self.assertEqual(row['impacts'], [dict(category_id=uuid(6), unit='impact units', amount=1.5)])

    def test_late_result_is_released_after_recovery_without_reading_its_impacts(self):
        client = self.late_batch({'@id': '2', 'isScheduled': False, 'isReady': True})
        self.assertEqual(self.disposals(), ['1', '2', '4', '2'])
        self.assertFalse(any(c['method'].startswith('result/total-') and c['params']['@id'] == '2'
                             for c in self.server.calls))
        self.assertFalse(client.pending_disposals)

    def test_late_result_requires_matching_ready_state_on_the_original_client(self):
        for reply in ({'error': 'does not exist'}, {'@id': 'other', 'isReady': True, 'isScheduled': False},
                      {'@id': '2', 'isReady': True, 'isScheduled': True}):
            with self.subTest(reply=reply):
                client = self.late_batch(reply)
                self.assertEqual(self.disposals(), ['1', '2', '4'])
                ready = {'@id': '2', 'isScheduled': False, 'isReady': True}
                self.recover_one(Client(client.port), ready)
                self.assertEqual(self.disposals()[-1:], ['1'])
                self.recover_one(client, ready)
                self.assertEqual(self.disposals()[-2:], ['1', '2'])

    def test_bad_late_ack_is_retried_without_failing_the_new_sample(self):
        client = self.late_batch({'@id': '2', 'isScheduled': False, 'isReady': True}, bad_ack=True)
        self.assertEqual(self.disposals(), ['1', '2', '4', '2'])
        self.assertIn('2', client.pending_disposals)
        self.server.faults.pop('late')
        self.assert_batch(run(client, *batch(), CONTEXT, 1), 0, 3.5)
        self.assertEqual(self.disposals()[4:], ['1', '2', '2', '4'])
        self.assertFalse(client.pending_disposals)

    def ready_disconnect(self, state):
        normal = self.run_batch()['samples']
        self.server.calls = []
        self.server.faults = {'result/dispose': 'disconnect-once', 'published': state}
        client = Client(self.server.server_port)
        report = run(client, *batch(), CONTEXT, 5)
        self.assert_failed_sample(report, normal, '^failed to dispose result 2: result/dispose:')
        return client

    def test_ready_disposal_disconnect_retries_only_a_confirmed_live_result(self):
        ready = {'@id': '2', 'isReady': True, 'isScheduled': False}
        for state, retry in [(ready, True), ({'error': 'does not exist'}, False),
                             ({**ready, '@id': 'other'}, False)]:
            with self.subTest(state=state):
                client = self.ready_disconnect(state)
                self.assertEqual(self.disposals(), ['1', '2', '4'] + (['2'] if retry else []))
                reads = [c['method'] for c in self.server.calls if c['params'].get('@id') == '2'
                         and c['method'] != 'result/dispose']
                self.assertEqual(reads, ['result/total-impacts', 'result/total-flows', 'result/state'])
                self.assertEqual(list(client.pending_disposals), [] if retry else ['2'])

    def test_missing_ready_disposal_stops_polling_after_two_confirmations(self):
        missing = {'error': 'does not exist'}
        client = self.ready_disconnect(missing)
        for _ in range(10):
            self.recover_one(client, missing)
        checks = [c['params'] for c in self.server.calls if c['method'] == 'result/state']
        self.assertEqual(checks, [{'@id': '2'}] * 2)
        self.assertFalse(client.pending_disposals)
        self.assertEqual(self.disposals().count('2'), 1)

    def test_ambiguous_reply_breaks_consecutive_absences(self):
        missing = {'error': 'does not exist'}
        for reply in ({**missing, '@id': 'other'}, {'error': 'unavailable'}):
            with self.subTest(reply=reply):
                client = self.ready_disconnect(missing)
                self.recover_one(client, reply)
                self.recover_one(client, missing)
                self.assertIn('2', client.pending_disposals)
                self.recover_one(client, {'@id': '2', 'isReady': True, 'isScheduled': False})
                self.assertEqual(self.disposals()[-2:], ['1', '2'])
                self.assertFalse(client.pending_disposals)

    def test_repeated_absence_does_not_forget_an_unsettled_result(self):
        missing = {'error': 'does not exist'}
        for initially_ready in (False, True):
            with self.subTest(initially_ready=initially_ready):
                if initially_ready:
                    client = self.ready_disconnect({'@id': '2', 'isScheduled': True, 'isReady': False})
                else:
                    client = self.late_batch(missing)
                for _ in range(3):
                    self.recover_one(client, missing)
                self.assertIn('2', client.pending_disposals)
                self.recover_one(client, {'@id': '2', 'isReady': True, 'isScheduled': False})
                self.assertEqual(self.disposals()[-2:], ['1', '2'])
                self.assertFalse(client.pending_disposals)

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
