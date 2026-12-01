"""Jython fixture for actual openLCA per-sample LCIA on fictional data."""
import json
import sys

from java.io import File
from org.python.core import Py
from org.openlca.core.database import (Derby, FlowDao, FlowPropertyDao, ImpactCategoryDao,
                                      ImpactMethodDao, ProcessDao, ProductSystemDao, UnitGroupDao)
from org.openlca.core.model import (Flow, FlowProperty, ImpactCategory, ImpactMethod,
                                   Parameter, Process, ProductSystem, UnitGroup)


# The two factors in each row are expressed per listed reference unit.
ROWS = [
    ('precursor', 'g', 'input', 0.1, 0.25),
    ('prep-electricity', 'kWh', 'input', 2, 0.5),
    ('ultrasound-1', 'kWh', 'input', 2, 1),
    ('clean-water-1', 'L', 'input', 0.5, 2),
    ('clean-waste-1', 'L', 'output', 0.25, 3),
    ('ultrasound-2', 'kWh', 'input', 2, 1),
    ('clean-water-2', 'L', 'input', 0.5, 2),
    ('clean-waste-2', 'L', 'output', 0.25, 3),
    ('final-recovered-catalyst', 'g', 'output', 1, 0.5),
]

if len(sys.argv) == 5:
    with open(sys.argv[4]) as rows_file:
        ROWS = json.load(rows_file)

root = File(Py.fileSystemDecode(sys.argv[1]))
if root.exists():
    raise ValueError('fixture already exists')
root.getParentFile().mkdirs()
db = Derby(root)
try:
    properties = {}
    for unit in ('FU', 'g', 'kWh', 'L'):
        group = UnitGroupDao(db).insert(UnitGroup.of('Fictional ' + unit + ' units', unit))
        properties[unit] = FlowPropertyDao(db).insert(FlowProperty.of('Fictional ' + unit, group))
    service = FlowDao(db).insert(Flow.product('100 mg apparent pollutant removal', properties['FU']))
    process = Process.of('Fictional foreground per functional unit', service)
    categories = (ImpactCategory.of('Fictional impact A', 'synthetic A'),
                  ImpactCategory.of('Fictional impact B', 'synthetic B'))
    missing_category = ImpactCategory.of('Fictional incomplete impact', 'synthetic incomplete')
    bindings = {}
    for index, (activity, unit, direction, factor_a, factor_b) in enumerate(ROWS):
        flow = FlowDao(db).insert(Flow.elementary('Fictional indicator ' + activity, properties[unit]))
        name = 'amount_%d' % index
        process.parameters.add(Parameter.process(name, 1.0))
        process.output(flow, 1.0).formula = name
        categories[0].factor(flow, float(factor_a))
        categories[1].factor(flow, float(factor_b))
        if index:
            missing_category.factor(flow, float(factor_a))
        bindings[activity] = {'flow_id': flow.refId, 'parameter': name, 'unit': unit, 'direction': direction}

    process = ProcessDao(db).insert(process)
    system = ProductSystemDao(db).insert(ProductSystem.of('Synthetic foreground sampling system', process))
    method = ImpactMethod.of('Synthetic complete method')
    expected = {}
    for category, unit in zip(categories, ('synthetic A', 'synthetic B')):
        category = ImpactCategoryDao(db).insert(category)
        method.add(category)
        expected[category.refId] = unit
    method = ImpactMethodDao(db).insert(method)
    missing_category = ImpactCategoryDao(db).insert(missing_category)
    incomplete = ImpactMethod.of('Synthetic incomplete method')
    incomplete.add(missing_category)
    incomplete = ImpactMethodDao(db).insert(incomplete)
    config = {'schema_version': 'piezolca.foreground-lcia-binding/1',
              'system_id': system.refId, 'process_id': process.refId, 'method_id': method.refId,
              'unit_id': properties['FU'].unitGroup.referenceUnit.refId,
              'flow_property_id': properties['FU'].refId,
              'service': 'apparent_pollutant_removal',
              'functional_unit': {'value': 100, 'unit': 'mg', 'source': 'synthetic scenario',
                                  'evidence_class': 'scenario'},
              'categories': expected, 'activities': bindings}
    bad = dict(config, method_id=incomplete.refId,
               categories={missing_category.refId: 'synthetic incomplete'})
    for path, binding in zip(sys.argv[2:4], (config, bad)):
        with open(path, 'w') as f:
            json.dump(binding, f, sort_keys=True, indent=2)
            f.write('\n')
finally:
    db.close()
