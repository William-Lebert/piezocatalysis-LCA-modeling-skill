"""Optional real openLCA validation against the fictional T-1002 sample ledger."""
import argparse
import json
import math
from pathlib import Path
import statistics
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT/'piezocatalysis-lca-modeling'
sys.path.insert(0, str(SKILL/'scripts'))
from evidence_chain import build_foreground, read_json
from foreground_lcia import database_digest, run
from foreground_uncertainty import REPORT_SCHEMA
from openlca_local_launch import launch
from openlca_readonly import Client
from integration_openlca_manual_ipc import require_released
from openlca_fixture_launch import fixture_command


EXPECTED = {1: {'synthetic A': 12.25, 'synthetic B': 16.375},
            2: {'synthetic A': 16.8, 'synthetic B': 17.4}}


class RecordingClient(Client):
    def __init__(self, port):
        super().__init__(port)
        self.calculations = []
        self.request_methods = []

    def call(self, method, params):
        self.request_methods.append(method)
        response = super().call(method, params)
        if method == 'result/calculate':
            self.calculations.append({'setup':params,'result_id':response['@id']})
        return response


def close(actual, expected):
    assert math.isclose(actual, expected, rel_tol=1e-10, abs_tol=1e-12), (actual, expected)


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False)+'\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('samples', type=Path)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--openlca-app', type=Path, default=Path('/Applications/openLCA.app'))
    args = parser.parse_args()
    out = args.output.resolve()
    out.mkdir()
    workspace = out/'workspace'
    database = 'synthetic_joint'
    db = workspace/'databases'/database
    engine = args.openlca_app/'Contents/Eclipse'
    command = fixture_command(
        engine/'jre/Contents/Home/bin/java', engine/'plugins/olca-app_2.7.0/libs',
        ROOT/'tests/fixtures/create_openlca_foreground_sampling.py', db,
        out/'binding.json', out/'missing-binding.json',
        jvm_options=('-Xmx1024M', '-Dderby.stream.error.file='+str(out/'derby.log')),
    )
    build = subprocess.run(command, capture_output=True, timeout=90)
    (out/'fixture.log').write_bytes(build.stdout+build.stderr)
    build.check_returncode()
    binding, binding_hash = read_json(out/'binding.json')
    missing_binding, missing_binding_hash = read_json(out/'missing-binding.json')
    source, sample_hash = read_json(args.samples)
    fingerprint = database_digest(db)
    context = {'database': database, 'database_sha256': fingerprint, 'openlca_version': '2.7.0',
               'samples_sha256': sample_hash, 'binding_sha256': binding_hash}
    assert source['seed']==37 and source['valid_samples']==71 and source['invalid_samples']==49

    first = next(r for r in source['samples'] if r['status']=='valid')
    invalid = next(r for r in source['samples'] if r['status']=='invalid')
    small = {**source,'samples':[dict(first,sample_id=1),dict(invalid,sample_id=2)],
             'attempted_samples':2,'valid_samples':1,'invalid_samples':1}
    fixed, service = build_foreground(read_json(SKILL/'assets/examples/synthetic-cycles/constant.json')[0])
    frozen = {'schema_version':REPORT_SCHEMA,'seed':37,'attempted_samples':1,'valid_samples':1,'invalid_samples':0,
              'samples':[{'sample_id':1,'status':'valid','paired_row':None,'parameter_values':{},
                          'foreground':{**fixed,'service':service}}]}
    neg_context={**context,'samples_sha256':None}
    with launch(args.openlca_app, workspace, database) as port:
        client = RecordingClient(port)
        report=run(client,source,binding,context,60)
        assert report['calculated_samples']==71 and report['invalid_foreground']==49
        assert report['engine_or_binding_failures']==0
        assert len(client.calculations)==71
        assert client.request_methods.count('data/get/descriptors')==2
        assert 'result/impact-contributions-of' not in client.request_methods
        main_calls=list(client.calculations)
        assert len({r['result_id'] for r in main_calls})==71
        for call in main_calls:
            require_released(client,call['result_id'])
        fixed_result=run(client,frozen,binding,neg_context,60)
        assert fixed_result['calculated_samples']==1
        fixed_value = {r['unit']:r['amount'] for r in fixed_result['samples'][0]['impacts']}
        for unit, expected in {'synthetic A':13.5,'synthetic B':17}.items():
            close(fixed_value[unit],expected)
        count=len(client.calculations)
        failure=run(client,small,binding,neg_context,1e-9)
        assert len(client.calculations)==count+1
        first_timeout=failure['samples'][0]
        timed_out_id=client.calculations[-1]['result_id']
        assert (first_timeout['status'],first_timeout['stage'])==('failed','calculation')
        assert 'timed out' in first_timeout['reason'] and 'impacts' not in first_timeout
        require_released(client,timed_out_id)
        recovery=run(client,frozen,binding,neg_context,60)
        assert recovery['calculated_samples']==1
        assert recovery['samples'][0]['impacts'] == fixed_result['samples'][0]['impacts']
        require_released(client,timed_out_id)
        count=len(client.calculations)
        no_factor = run(client, small, missing_binding,
                        {**neg_context, 'binding_sha256': missing_binding_hash}, 60)
        assert len(client.calculations)==count
        assert 'no_characterization_factor' in no_factor['samples'][0]['reason']
        assert no_factor['samples'][0]['stage']=='preflight' and 'impacts' not in no_factor['samples'][0]
        assert no_factor['samples'][1]['reason'] == invalid['reason']
        assert all(row['mean'] is None and row['quantiles'] is None for row in no_factor['impact_statistics'])
    assert database_digest(db)==fingerprint
    assert all(item['setup'].keys()==main_calls[0]['setup'].keys() for item in main_calls)
    for call in main_calls:
        assert {k:v for k,v in call['setup'].items() if k!='parameters'}=={
            k:v for k,v in main_calls[0]['setup'].items() if k!='parameters'}
    differences=[]
    for sample, item in zip(source['samples'],report['samples']):
        assert sample['sample_id']==item['sample_id'] and sample['paired_row']==item['paired_row']
        if sample['status']=='invalid':
            assert item['status']=='invalid_foreground' and item['reason']==sample['reason'] and 'impacts' not in item
            continue
        for impact in item['impacts']:
            expected=EXPECTED[item['paired_row']][impact['unit']]
            close(impact['amount'],expected)
            differences.append({'sample_id':item['sample_id'],'paired_row':item['paired_row'],'unit':impact['unit'],
                                'engine':impact['amount'],'hand':expected,'absolute_error':abs(impact['amount']-expected)})
    assert len(differences)==142
    for category in report['impact_statistics']:
        expect = [row['hand'] for row in differences if row['unit']==category['unit']]
        close(category['mean'],statistics.mean(expect))
        close(category['prefix_half_mean'],statistics.mean(expect[:len(expect)//2]))
        for q, expected in zip(('0.025', '0.5', '0.975'), (min(expect), min(expect), max(expect))):
            close(category['quantiles'][q], expected)
        # Known finite support bounds sampling variability for this synthetic example.
        theoretical = statistics.mean(EXPECTED[i][category['unit']] for i in (1,2))
        sigma = abs(EXPECTED[1][category['unit']]-EXPECTED[2][category['unit']])/2
        assert abs(category['mean']-theoretical) <= 4*sigma/math.sqrt(len(expect))
    for name,data in [('lcia',report),('hand-comparisons',differences),('fixed-anchor',fixed_result),
                      ('timeout',failure),('recovery',recovery),('missing-factor',no_factor),('ipc-calculations',main_calls)]:
        write(out/(name+'.json'),data)
    artifact={'engine_samples':71,'invalid_foreground':49,'lcia_checks':142,'engine_inventory_checks':71*9,
              'maximum_absolute_error':max(r['absolute_error'] for r in differences),
              'released_main_ids':71,'timeout_id':timed_out_id,'timeout_released_after_recovery':True,
              'fixed_anchor':fixed_value,'source_database_sha256':fingerprint}
    write(out/'verification.json',artifact)
    print('PASS 71 actual calculations, 49 preserved invalid samples, 142 hand LCIA checks and 639 inventory checks')
    print('PASS fixed anchor, missing factors, real timeout and recovery, result release and frozen database digest')


if __name__=='__main__':
    main()
