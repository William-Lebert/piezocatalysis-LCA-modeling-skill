"""JSON-RPC integration checks with an invented loopback server; no openLCA data."""
import importlib.util
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import subprocess
import sys
import threading
import socket
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().parents[1] / 'piezocatalysis-lca-modeling/scripts/openlca_readonly.py'
SYSTEM = '11111111-1111-4111-8111-111111111111'
METHOD = '22222222-2222-4222-8222-222222222222'
UNIT = '33333333-3333-4333-8333-333333333333'
PROPERTY = '44444444-4444-4444-8444-444444444444'
PROVIDER = '77777777-7777-4777-8777-777777777777'
CONSUMER = '88888888-8888-4888-8888-888888888888'
CAT = {'@type': 'ImpactCategory', '@id': '55555555-5555-4555-8555-555555555555', 'name': 'synthetic climate', 'refUnit': 'kg CO2-eq'}
INVENTORY_FLOW = {'@id': '66666666-6666-4666-8666-666666666666', 'flowType': 'WASTE_FLOW'}


def encode_reply(response, method, failure):
    raw = json.dumps(response).encode()
    if method == 'result/total-impacts' and failure == 'duplicate-amount':
        raw = raw.replace(b'"amount": ', b'"amount": 90, "amount": ', 1)
    if failure == 'deep-' + method:
        # Python 3.15 can decode thousands of levels before hitting its stack limit.
        depth = 200_000
        raw = raw[:-1] + b', "extra":' + b'[' * depth + b']' * depth + b'}'
    return raw


class FakeServer(ThreadingHTTPServer):
    def __init__(self):
        super().__init__(('127.0.0.1', 0), Handler); self.calls=[]; self.fail=''; self.states=0

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_POST(self):
        req=json.loads(self.rfile.read(int(self.headers['Content-Length']))); self.server.calls.append(req)
        method=req['method']; params=req.get('params', {}); result=None
        if self.server.fail == 'disconnect-' + method:
            self.close_connection = True
            return
        provider = method == 'data/get' and params.get('@id') == PROVIDER
        if provider and self.server.fail == 'provider-http-404':
            self.send_error(404)
            return
        if self.server.fail == method:
            response={'jsonrpc':'2.0','id':req['id'],'error':{'code':-32000,'message':'synthetic error'}}
        elif provider and self.server.fail == 'provider-error':
            response={'jsonrpc':'2.0','id':req['id'],'error':{'code':-32000,'message':'provider lookup failed'}}
        elif ((method == 'data/get' and self.server.fail == 'missing-entity') or
              (provider and self.server.fail == 'provider-404')):
            response={'jsonrpc':'2.0','id':req['id'],'error':{'code':404,'message':'resource not found'}}
        else:
            if method == 'data/get':
                if params['@type'] == 'ProductSystem':
                    result = {**params, 'processes': [{'@id': CONSUMER}], 'processLinks': []}
                elif params['@id'] == CONSUMER:
                    result = {**params, 'exchanges': [{'internalId': 4}]}
                elif provider and self.server.fail != 'provider-null':
                    result = {**params, 'name': 'Synthetic supplier'}
            elif method == 'data/get/descriptors':
                typ=params['@type']; ident={'ProductSystem':SYSTEM,'ImpactMethod':METHOD}.get(typ)
                result=[{'@type':typ,'@id':ident,'name':'synthetic '+typ}] if ident else []
            elif method == 'data/get/parameters': result=[{'name':'power','value':2.0}]
            elif method == 'result/calculate':
                result = {'@id': 'result-synthetic', 'isReady': False}
                if self.server.fail in ('queued-result', 'stuck-queued'):
                    result['isScheduled'] = True
            elif method == 'result/state':
                if self.server.disconnected_states_remaining:
                    self.server.disconnected_states_remaining -= 1
                    self.close_connection = True
                    return
                self.server.states += 1
                if self.server.fail == 'slow-state':
                    disposed = self.server.disposed
                    received = self.server.state_disposal_observed
                    if disposed.wait(2):
                        received.set()
                result={'@id':'result-synthetic','isReady':self.server.fail != 'never-ready'}
                if self.server.fail in ('queued-result', 'stuck-queued'):
                    pending = self.server.fail == 'stuck-queued' or self.server.states < 2
                    result.update(isScheduled=pending, isReady=not pending)
                if self.server.fail == 'state-error': result['error']='synthetic calculation failed'
            elif method == 'result/total-impacts':
                result=[] if self.server.fail == 'empty-impacts' else [{'impactCategory':CAT,'amount':1e-13 if self.server.fail == 'tiny-mismatch' else 3.2}]
                if self.server.fail == 'duplicate-impacts':
                    result *= 2
            elif method == 'result/impact-contributions-of':
                result=[] if self.server.fail == 'empty-contributions' else [{'techFlow':{'provider':{'name':'A'}},'amount':0.0 if self.server.fail == 'tiny-mismatch' else 1.2}, {'techFlow':{'provider':{'name':'B'}},'amount':0.0 if self.server.fail == 'tiny-mismatch' else (1.0 if self.server.fail == 'mismatch' else 2.0)}]
            elif method == 'result/total-flows':
                env_flow = {} if self.server.fail == 'missing-inventory-flow' else {'flow': INVENTORY_FLOW, 'isInput': False}
                result=[{'enviFlow':env_flow,'amount':0.5}]
            elif method == 'result/dispose':
                if self.server.fail == 'queued-result':
                    self.server.disposed_before_ready = self.server.states < 2
                self.server.disposed.set()
                result = self.server.dispose_ack
            else: raise AssertionError(method)
            response={'jsonrpc':'2.0','id':True if self.server.fail == 'boolean-id' else req['id'],'result':result}
        if provider and self.server.fail == 'provider-conflict':
            response['error'] = {'code': 404, 'message': 'synthetic conflicting response'}
        raw = encode_reply(response, method, self.server.fail)
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(raw)))
        try:
            self.end_headers()
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionAbortedError, ConnectionResetError):
            if method != 'result/state':
                raise

class ReadOnlyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(SCRIPT.parent))
        cls.addClassCleanup(sys.path.remove, str(SCRIPT.parent))
        cls.server=FakeServer(); cls.thread=threading.Thread(target=cls.server.serve_forever,daemon=True);cls.thread.start()
    @classmethod
    def tearDownClass(cls): cls.server.shutdown();cls.server.server_close();cls.thread.join()
    def setUp(self):
        self.server.calls = []
        self.server.fail = ''
        self.server.states = 0
        self.server.disconnected_states_remaining = 0
        self.server.disposed = threading.Event()
        self.server.state_disposal_observed = threading.Event()
        self.server.disposed_before_ready = None
        self.server.dispose_ack = {'@id': 'result-synthetic'}
    def invoke(self, *args, imported=False):
        entry = ['-c', 'import openlca_readonly as api; raise SystemExit(api.main())'] if imported else [str(SCRIPT)]
        return subprocess.run([sys.executable, *entry, '--port', str(self.server.server_port), *args],
                              cwd=SCRIPT.parent if imported else None, text=True, capture_output=True)
    def calc(self, *extra, imported=False):
        return self.invoke('calculate','--system-id',SYSTEM,'--method-id',METHOD,'--amount','1',
            '--unit-id',UNIT,'--flow-property-id',PROPERTY,'--unit-label','kg', '--database-label','synthetic DB',
            '--database-version','synthetic 1','--system-model','synthetic','--software-version','synthetic 2.7',
            '--functional-unit','1 kg synthetic service', *extra, imported=imported)
    def test_list_is_only_read_descriptor(self):
        r=self.invoke('list','--type','ProductSystem');self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(json.loads(r.stdout)['descriptors'][0]['@id'], SYSTEM)
        self.assertEqual([x['method'] for x in self.server.calls], ['data/get/descriptors'])
    def test_boolean_rpc_id_is_rejected(self):
        self.server.fail='boolean-id'
        result=self.invoke('list','--type','ProductSystem')
        self.assertNotEqual(result.returncode,0)
        self.assertIn('mismatched request ID',result.stderr)
    def test_openlca_missing_entity_has_a_distinct_error(self):
        from mapping_coverage import read_entity
        from openlca_readonly import Client,IPCError
        client=Client(self.server.server_port)
        self.server.fail='missing-entity'
        self.assertIsNone(read_entity(client,'Process',SYSTEM))
        self.server.fail='data/get'
        with self.assertRaisesRegex(IPCError,'synthetic error'):
            read_entity(client,'Process',SYSTEM)

    def test_isolated_cli_can_load_the_shared_ipc_client(self):
        result = subprocess.run([sys.executable, '-I', str(SCRIPT), '--port', str(self.server.server_port),
                                 'list', '--type', 'ProductSystem'], text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)['descriptors'][0]['@id'], SYSTEM)

    def test_isolated_mapping_coverage_rejects_duplicate_and_recovers(self):
        request = SCRIPT.parents[1] / 'assets/examples/synthetic-coverage/request.json'
        command = [str(SCRIPT.with_name('mapping_coverage.py')), '--port',
                   str(self.server.server_port), '--request']
        with tempfile.TemporaryDirectory() as tmp:
            invalid = Path(tmp) / 'duplicate.json'
            key = b'"process_uuid":'
            invalid.write_bytes(request.read_bytes().replace(key, key + b'"other", ' + key, 1))
            bad = subprocess.run([sys.executable, '-I', *command, str(invalid)], capture_output=True)
            self.assertEqual((bad.returncode, bad.stdout), (1, b''))
            self.assertIn(b"duplicate JSON key 'process_uuid'", bad.stderr)
            self.assertEqual(self.server.calls, [])
        for flags in ([], ['-I']):
            run = subprocess.run([sys.executable, *flags, *command, str(request)], capture_output=True)
            self.assertEqual(run.returncode, 0, run.stderr)
            report = json.loads(run.stdout)
            self.assertEqual(report['process']['status'], 'process_not_found')
            self.assertEqual(report['method']['status'], 'method_not_found')

    def test_foreground_provider_missing_and_errors_match_across_entry_points(self):
        with tempfile.TemporaryDirectory() as directory:
            mapping = Path(directory) / 'mapping.csv'
            mapping.write_text(
                'exchange_key,foreground_sha256,consumer_uuid,exchange_internal_id,provider_uuid\n'
                f'activity:x,{"a" * 64},{CONSUMER},4,{PROVIDER}\n', encoding='utf-8')
            digests = {'present': set(), 'missing': set()}
            errors = {'provider-conflict': 'both result and error',
                      'provider-error': 'provider lookup failed', 'provider-http-404': 'HTTP 404',
                      'missing-entity': 'product system or its link records unavailable'}
            for failure in ('', 'provider-null', 'provider-404', *errors):
                for imported in (False, True):
                    with self.subTest(failure=failure, imported=imported):
                        self.server.calls.clear()
                        self.server.fail = failure
                        result = self.calc('--foreground-mapping', str(mapping), imported=imported)
                        methods = [call['method'] for call in self.server.calls]
                        if failure in errors:
                            self.assertEqual(result.returncode, 1)
                            self.assertIn(errors[failure], result.stderr)
                            self.assertEqual(result.stdout, '')
                            self.assertNotIn('result/calculate', methods)
                            continue
                        self.assertEqual(result.returncode, 0, result.stderr)
                        report = json.loads(result.stdout)
                        self.assertEqual(report['impacts'][0]['amount'], 3.2)
                        self.assertEqual(methods.count('result/calculate'), 1)
                        self.assertEqual(methods.count('result/dispose'), 1)
                        self.assertEqual(methods.count('data/get'), 6)
                        state = 'missing' if failure else 'present'
                        digests[state].add(report['foreground_links_sha256'])
            # Both entry points must bind the same report. A missing provider and
            # an explicit null represent the same evidence, distinct from a present one.
            self.assertEqual(len(digests['present']), 1)
            self.assertEqual(len(digests['missing']), 1)
            self.assertNotEqual(digests['present'], digests['missing'])

    def test_invalid_result_json_stops_both_entry_points_and_attempts_disposal(self):
        cases = [('duplicate-amount', 'result/total-impacts', 'duplicate JSON key'),
                 ('deep-result/total-impacts', 'result/total-impacts', 'nesting'),
                 ('deep-result/dispose', 'result/dispose', 'failed to dispose result')]
        for failure, method, message in cases:
            for imported in (False, True):
                with self.subTest(failure=failure, imported=imported):
                    self.server.calls.clear()
                    self.server.fail = failure
                    result = self.calc(imported=imported)
                    self.assertEqual(result.returncode, 1)
                    self.assertEqual(result.stdout, '')
                    self.assertNotIn('Traceback', result.stderr)
                    self.assertIn(method, result.stderr)
                    self.assertIn(message, result.stderr)
                    self.assertEqual([c['params'] for c in self.server.calls
                                      if c['method'] == 'result/dispose'], [{'@id': 'result-synthetic'}])

    def test_invalid_impact_unit_warns_without_losing_result_or_cleanup(self):
        for unit in ('   ', True, ['kg']):
            with self.subTest(unit=unit), patch.dict(CAT, refUnit=unit):
                run = self.calc()
                self.assertEqual(run.returncode, 0, run.stderr)
                report = json.loads(run.stdout)
                self.assertEqual(report['impacts'][0]['category']['refUnit'], unit)
                self.assertTrue(any('refUnit' in warning for warning in report['warnings']))
                self.assertEqual(self.server.calls[-1]['method'], 'result/dispose')

    def test_synthetic_calculation_and_cleanup(self):
        r=self.calc();self.assertEqual(r.returncode,0,r.stderr); x=json.loads(r.stdout)
        self.assertEqual(x['impacts'][0]['amount'],3.2);self.assertTrue(x['impacts'][0]['reconciliation']['within_tolerance'])
        self.assertEqual(x['database']['identity_verification'], 'user_asserted_not_verified')
        self.assertEqual([c['method'] for c in self.server.calls],['data/get/descriptors','data/get/descriptors','result/calculate','result/state','result/total-impacts','result/impact-contributions-of','result/dispose'])
        setup=self.server.calls[2]['params'];self.assertEqual(setup['unit']['@id'],UNIT);self.assertEqual(setup['flowProperty']['@id'],PROPERTY)
    def test_inventory_read_and_failure_both_dispose(self):
        r=self.calc('--include-total-flows'); self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(json.loads(r.stdout)['total_flows'][0]['enviFlow']['flow']['flowType'],'WASTE_FLOW')
        self.assertEqual(self.server.calls[-1]['method'],'result/dispose')
        self.server.fail='result/total-flows'; r=self.calc('--include-total-flows')
        self.assertNotEqual(r.returncode,0); self.assertEqual(self.server.calls[-1]['method'],'result/dispose')

    def test_incomplete_inventory_and_duplicate_impacts_fail_and_dispose(self):
        for failure, message in [('missing-inventory-flow', 'inventory flow'),
                                 ('duplicate-impacts', 'duplicate impact category')]:
            with self.subTest(failure=failure):
                self.server.calls.clear()
                self.server.fail = failure
                result = self.calc('--include-total-flows')
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertEqual(self.server.calls[-1]['method'], 'result/dispose')

    def test_interrupted_calculation_disposes_the_result(self):
        spec = importlib.util.spec_from_file_location('olca_readonly', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        args = SimpleNamespace(system_id=SYSTEM, method_id=METHOD, unit_id=UNIT,
                               flow_property_id=PROPERTY, amount=1, wait_seconds=5)
        with patch.object(module.time, 'sleep', side_effect=KeyboardInterrupt):
            with self.assertRaises(KeyboardInterrupt):
                module.calculate(module.Client(self.server.server_port), args)
        self.assertEqual(self.server.calls[-1]['method'], 'result/dispose')

    def test_rpc_failure_is_error_and_disposes(self):
        self.server.fail='result/total-impacts'; r=self.calc()
        self.assertNotEqual(r.returncode,0);self.assertEqual(r.stdout,'');self.assertIn('synthetic error',r.stderr)
        self.assertEqual(self.server.calls[-1]['method'],'result/dispose')
    def test_cleanup_failure_is_error(self):
        self.server.fail='result/dispose';r=self.calc();self.assertNotEqual(r.returncode,0);self.assertEqual(r.stdout,'')

    def test_cleanup_requires_acknowledgement_for_the_requested_result(self):
        for ack in (None, {'@id': 'another-result'}, {'@id': 'result-synthetic', 'error': 'not released'}):
            with self.subTest(ack=ack):
                self.server.dispose_ack = ack
                result = self.calc()
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stdout, '')
                self.assertIn('failed to dispose result result-synthetic', result.stderr)
                self.assertIn('result/dispose:', result.stderr)

    def test_connection_loss_does_not_retry_allocation_and_releases_known_result(self):
        for method, expected_disposals in (('result/calculate', 0), ('result/total-impacts', 1)):
            with self.subTest(method=method):
                self.server.calls.clear()
                self.server.fail = 'disconnect-' + method
                result = self.calc()
                self.assertEqual(result.returncode, 1)
                self.assertEqual(result.stdout, '')
                self.assertIn(method + ': connection or JSON error', result.stderr)
                methods = [entry['method'] for entry in self.server.calls]
                self.assertEqual(methods.count('result/calculate'), 1)
                self.assertEqual(methods.count('result/dispose'), expected_disposals)
        self.server.fail = ''
        result = self.calc()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)['impacts'][0]['amount'], 3.2)

    def test_empty_impacts_and_failed_calculation_stop_and_dispose(self):
        for failure in ('empty-impacts', 'state-error'):
            with self.subTest(failure=failure):
                self.server.calls=[]; self.server.fail=failure; r=self.calc()
                self.assertNotEqual(r.returncode,0); self.assertEqual(r.stdout,'')
                self.assertEqual(self.server.calls[-1]['method'],'result/dispose')
    def test_empty_contributions_are_not_zero_filled(self):
        self.server.fail='empty-contributions';r=self.calc();self.assertEqual(r.returncode,0,r.stderr)
        result=json.loads(r.stdout)
        self.assertIsNone(result['impacts'][0]['reconciliation']['sum'])
        self.assertTrue(any('reconciliation unavailable' in x for x in result['warnings']))
    def test_nonreconciling_contributions_are_flagged(self):
        self.server.fail='mismatch'; r=self.calc(); self.assertEqual(r.returncode,0,r.stderr)
        result=json.loads(r.stdout)
        self.assertFalse(result['impacts'][0]['reconciliation']['within_tolerance'])
        self.assertTrue(any('do not reconcile' in x for x in result['warnings']))
    def test_small_impact_is_not_reconciled_to_zero(self):
        self.server.fail='tiny-mismatch';r=self.calc();self.assertEqual(r.returncode,0,r.stderr)
        result=json.loads(r.stdout)
        self.assertFalse(result['impacts'][0]['reconciliation']['within_tolerance'])
    def test_timeout_disposes_result(self):
        self.server.fail='never-ready'
        r=self.invoke('calculate','--system-id',SYSTEM,'--method-id',METHOD,'--amount','1',
            '--unit-id',UNIT,'--flow-property-id',PROPERTY,'--unit-label','kg','--database-label','test',
            '--database-version','1','--system-model','test','--software-version','2.7',
            '--functional-unit','test','--wait-seconds','0.05')
        self.assertNotEqual(r.returncode,0);self.assertIn('timed out',r.stderr)
        self.assertEqual(self.server.calls[-1]['method'],'result/dispose')
    def test_slow_ready_response_times_out_and_disposes(self):
        self.server.fail = 'slow-state'
        result = self.calc('--wait-seconds', '0.5')
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('timed out', result.stderr)
        self.assertEqual(result.stdout, '')
        self.assertEqual([call['method'] for call in self.server.calls], [
            'data/get/descriptors', 'data/get/descriptors', 'result/calculate',
            'result/state', 'result/dispose',
        ])
        self.assertTrue(self.server.state_disposal_observed.wait(1))

    def test_timeout_waits_for_a_scheduled_result_before_disposal(self):
        spec = importlib.util.spec_from_file_location('olca_readonly', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.server.fail = 'queued-result'
        wait_seconds = 0.5
        args = SimpleNamespace(system_id=SYSTEM, method_id=METHOD, unit_id=UNIT,
                               flow_property_id=PROPERTY, amount=1, wait_seconds=wait_seconds)
        elapsed = 0.0

        def sleep(seconds):
            nonlocal elapsed
            # Simulate a scheduler reaching the deadline before the first poll.
            elapsed += wait_seconds if elapsed == 0.0 else seconds

        clock = SimpleNamespace(monotonic=lambda: elapsed, sleep=sleep)
        for disconnects in range(3):
            with self.subTest(disconnects_before_settling=disconnects):
                elapsed = 0.0
                self.server.calls.clear()
                self.server.states = 0
                self.server.disconnected_states_remaining = disconnects
                self.server.disposed_before_ready = None
                with patch.object(module, 'time', clock), patch('openlca_ipc.time', clock):
                    with self.assertRaises(module.IPCError) as failure:
                        module.calculate(module.Client(self.server.server_port), args)
                self.assertIs(self.server.disposed_before_ready, False)
                self.assertEqual(str(failure.exception), module.RESULT_WAIT_TIMEOUT)
                self.assertEqual([call['method'] for call in self.server.calls], [
                    'data/get/descriptors', 'data/get/descriptors', 'result/calculate',
                    *(['result/state'] * (2 + disconnects)), 'result/dispose',
                ])

    def test_cleanup_deadline_retains_connection_failure_and_disposal_acknowledgement(self):
        spec = importlib.util.spec_from_file_location('olca_readonly', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.server.fail = 'queued-result'
        self.server.disconnected_states_remaining = 5
        wait_seconds, elapsed = 0.5, 0.0
        args = SimpleNamespace(system_id=SYSTEM, method_id=METHOD, unit_id=UNIT,
                               flow_property_id=PROPERTY, amount=1, wait_seconds=wait_seconds)

        def sleep(seconds):
            nonlocal elapsed
            elapsed += wait_seconds if elapsed == 0.0 else seconds

        clock = SimpleNamespace(monotonic=lambda: elapsed, sleep=sleep)
        with (patch.object(module, 'time', clock), patch('openlca_ipc.time', clock),
              patch.object(module, 'RESULT_CLEANUP_WAIT_SECONDS', 0.45)):
            with self.assertRaises(module.IPCError) as failure:
                module.calculate(module.Client(self.server.server_port), args)
        self.assertEqual([call['method'] for call in self.server.calls[2:]], [
            'result/calculate', 'result/state', 'result/state', 'result/state', 'result/dispose',
        ])
        self.assertAlmostEqual(elapsed, 0.95)
        self.assertRegex(str(failure.exception),
                         'calculation timed out.*cleanup status deadline exceeded.*'
                         'Remote end closed connection without response.*disposal acknowledged')

    def test_unsettled_result_still_gets_bounded_best_effort_disposal(self):
        spec = importlib.util.spec_from_file_location('olca_readonly', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.server.fail = 'stuck-queued'
        args = SimpleNamespace(system_id=SYSTEM, method_id=METHOD, unit_id=UNIT,
                               flow_property_id=PROPERTY, amount=1, wait_seconds=0.000001)
        with patch.object(module, 'RESULT_CLEANUP_WAIT_SECONDS', 0.05):
            with self.assertRaisesRegex(module.IPCError,
                                        'timed out.*cleanup status deadline exceeded.*disposal acknowledged'):
                module.calculate(module.Client(self.server.server_port), args)
        self.assertEqual(self.server.calls[-1]['method'], 'result/dispose')
        self.assertGreaterEqual(self.server.states, 1)

    def test_cleanup_reports_both_unsettled_result_and_failed_disposal(self):
        spec = importlib.util.spec_from_file_location('olca_readonly', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        self.server.fail = 'stuck-queued'
        self.server.dispose_ack = {'@id': 'another-result'}
        args = SimpleNamespace(system_id=SYSTEM, method_id=METHOD, unit_id=UNIT,
                               flow_property_id=PROPERTY, amount=1, wait_seconds=0.000001)
        with patch.object(module, 'RESULT_CLEANUP_WAIT_SECONDS', 0.05):
            with self.assertRaisesRegex(module.IPCError,
                                        'timed out.*could not confirm calculation settled.*result/dispose:'):
                module.calculate(module.Client(self.server.server_port), args)
        self.assertEqual(self.server.calls[-1]['method'], 'result/dispose')

    def test_invalid_wait_budget_is_rejected_before_ipc(self):
        spec = importlib.util.spec_from_file_location('olca_readonly', SCRIPT)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        client = module.Client(self.server.server_port)
        for budget in (True, float('nan'), float('inf'), 0, -1):
            with self.subTest(budget=budget):
                args = SimpleNamespace(system_id=SYSTEM, method_id=METHOD, unit_id=UNIT,
                                       flow_property_id=PROPERTY, amount=1, wait_seconds=budget,
                                       software_version='2.7', database_label='test', database_version='1',
                                       system_model='test', functional_unit='test', unit_label='kg')
                with self.assertRaisesRegex(module.IPCError, 'wait_seconds'):
                    module.calculate(client, args)
                self.assertEqual(self.server.calls, [])

    def test_missing_system_stops_before_calculation(self):
        r=self.invoke('calculate','--system-id','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','--method-id',METHOD,'--amount','1','--unit-id',UNIT,'--flow-property-id',PROPERTY,'--unit-label','kg','--database-label','test','--database-version','1','--system-model','test','--software-version','2.7','--functional-unit','test')
        self.assertNotEqual(r.returncode,0);self.assertNotIn('result/calculate',[c['method'] for c in self.server.calls])
    def test_client_rejects_write_methods(self):
        spec=importlib.util.spec_from_file_location('olca_readonly', SCRIPT);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
        client=mod.Client(self.server.server_port)
        with self.assertRaises(ValueError):client.call('data/put',{})
        self.assertEqual(self.server.calls,[])

    def test_product_system_parameters_are_readable(self):
        spec=importlib.util.spec_from_file_location('olca_readonly', SCRIPT);mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
        client=mod.Client(self.server.server_port)
        values=client.call('data/get/parameters',{'@type':'ProductSystem','@id':SYSTEM})
        self.assertEqual(values[0]['name'],'power')
        self.assertEqual(self.server.calls[-1]['method'],'data/get/parameters')

    def test_cli_lists_parameters_for_existing_product_system(self):
        result=self.invoke('parameters','--system-id',SYSTEM)
        self.assertEqual(result.returncode,0,result.stderr)
        self.assertEqual(json.loads(result.stdout)['parameters'][0]['name'],'power')
        self.assertEqual([x['method'] for x in self.server.calls],['data/get/descriptors','data/get/parameters'])

    def test_auto_connect_finds_local_service_using_read_only_probe(self):
        r=subprocess.run([sys.executable,str(SCRIPT),'--candidate-ports',str(self.server.server_port),
                          'list','--type','ProductSystem'],capture_output=True,text=True)
        self.assertEqual(r.returncode,0,r.stderr)
        result=json.loads(r.stdout)
        self.assertEqual(result['connection']['port'],self.server.server_port)
        self.assertEqual(result['connection']['mode'],'automatic')
        self.assertEqual([c['method'] for c in self.server.calls],['data/get/descriptors']*2)
        self.assertEqual(self.server.calls[0]['params']['@type'],'FlowProperty')

    def test_auto_connect_rejects_ambiguous_services(self):
        other=FakeServer();thread=threading.Thread(target=other.serve_forever,daemon=True);thread.start()
        try:
            ports=f'{self.server.server_port},{other.server_port}'
            r=subprocess.run([sys.executable,str(SCRIPT),'--candidate-ports',ports,
                              'list','--type','ProductSystem'],capture_output=True,text=True)
            self.assertNotEqual(r.returncode,0)
            self.assertIn('multiple',r.stderr)
            self.assertEqual([c['method'] for c in other.calls],['data/get/descriptors'])
        finally:
            other.shutdown();other.server_close();thread.join()

    def test_auto_connect_reports_absent_service(self):
        with socket.socket() as reserved:
            reserved.bind(('127.0.0.1',0))
            port=reserved.getsockname()[1]
            r=subprocess.run([sys.executable,str(SCRIPT),'--candidate-ports',str(port),
                              'list','--type','ProductSystem'],capture_output=True,text=True)
        self.assertNotEqual(r.returncode,0)
        self.assertIn('no compatible',r.stderr)

    def test_auto_connect_calculates_and_disposes(self):
        r=subprocess.run([sys.executable,str(SCRIPT),'--candidate-ports',str(self.server.server_port),
            'calculate','--system-id',SYSTEM,'--method-id',METHOD,'--amount','1',
            '--unit-id',UNIT,'--flow-property-id',PROPERTY,'--unit-label','kg',
            '--database-label','synthetic DB','--database-version','1','--system-model','synthetic',
            '--software-version','2.7','--functional-unit','1 synthetic unit'],capture_output=True,text=True)
        self.assertEqual(r.returncode,0,r.stderr)
        self.assertEqual(json.loads(r.stdout)['impacts'][0]['amount'],3.2)
        self.assertEqual(self.server.calls[-1]['method'],'result/dispose')

    def test_candidate_ports_reject_duplicates_and_out_of_range(self):
        for ports in ('0', '65536', '8080,8080', '8080,invalid'):
            r=subprocess.run([sys.executable,str(SCRIPT),'--candidate-ports',ports,
                              'list','--type','ProductSystem'],capture_output=True,text=True)
            self.assertNotEqual(r.returncode,0)
        self.assertEqual(self.server.calls,[])

    def test_autostart_requires_a_database_and_does_not_change_input_when_app_missing(self):
        with tempfile.TemporaryDirectory() as temp:
            workspace=Path(temp)
            original=workspace/'databases'/'example'
            original.mkdir(parents=True)
            sentinel=original/'service.properties';sentinel.write_text('preserve me')
            missing=workspace/'missing-openLCA.app'
            r=subprocess.run([sys.executable,str(SCRIPT),'--start-local','--workspace',str(workspace),
                              '--database','example','--openlca-app',str(missing),
                              'list','--type','ProductSystem'],capture_output=True,text=True)
            self.assertNotEqual(r.returncode,0)
            self.assertEqual(sentinel.read_text(),'preserve me')
        r=subprocess.run([sys.executable,str(SCRIPT),'--start-local',
                          'list','--type','ProductSystem'],capture_output=True,text=True)
        self.assertNotEqual(r.returncode,0)
        self.assertIn('requires --workspace and --database',r.stderr)

if __name__=='__main__': unittest.main()
