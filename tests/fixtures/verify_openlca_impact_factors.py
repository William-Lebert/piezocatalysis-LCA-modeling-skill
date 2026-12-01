"""Synthetic openLCA fixtures for factor formulas, cache scope and query fallback."""
import json
import shutil
import sys
from java.io import File
from org.python.core import Py
from java.lang import Class, Object
from java.util import Collections
from jarray import array
from org.openlca.core.database import (Derby, FlowDao, FlowPropertyDao, ImpactCategoryDao,
                                      ImpactMethodDao, LocationDao, NativeSql, ParameterDao, ProcessDao,
                                      ProductSystemDao, UnitGroupDao)
from org.openlca.core.math import SystemCalculator
from org.openlca.core.matrix.index import ImpactIndex
from org.openlca.core.model import (CalculationSetup, Flow, FlowProperty, ImpactCategory, ImpactMethod,
                                   Location, Parameter, ParameterRedef, Process, ProductSystem, Unit, UnitGroup)


def total_impact(database, setup):
    result = SystemCalculator(database).calculate(setup)
    try:
        return result.getTotalImpactValueOf(result.impactIndex().at(0))
    finally:
        result.dispose()

root = File(Py.fileSystemDecode(sys.argv[1]))
assert not root.exists()
db = Derby(root)
try:
    units = UnitGroup.of('Fixture mass', 'kg')
    grams = Unit.of('g', 0.001)
    units.units.add(grams)
    units = UnitGroupDao(db).insert(units)
    mass = FlowPropertyDao(db).insert(FlowProperty.of('Fixture mass', units))
    area = Location.of('Fixture region', 'FX')
    area = LocationDao(db).insert(area)
    flow_dao = FlowDao(db)
    product = flow_dao.insert(Flow.product('Fixture service', mass))
    emission = flow_dao.insert(Flow.elementary('Fixture region-dependent emission', mass))
    other = flow_dao.insert(Flow.elementary('Fixture default-only emission', mass))
    process = Process.of('Fixture process', product)
    process.location = area
    process.output(emission, 2.0)
    process.output(other, 3.0)
    process = ProcessDao(db).insert(process)
    target = ProductSystemDao(db).insert(ProductSystem.of('Fixture system', process))

    category_dao = ImpactCategoryDao(db)
    geography = ImpactCategory.of('regional default', 'fixture impact')
    geography.factor(emission, 2.0)
    geography.factor(emission, 4.0).location = area
    geography.factor(other, 3.0)
    geography = category_dao.insert(geography)

    parameter = ParameterDao(db).insert(getattr(Parameter, 'global')('fixture_coefficient', 2.0))
    formula = ImpactCategory.of('formula', 'fixture impact')
    formula.factor(emission, 999.0).formula = 'fixture_coefficient + 3'
    formula = category_dao.insert(formula)

    duplicate = ImpactCategory.of('duplicate', 'fixture impact')
    duplicate.factor(emission, 7.0)
    duplicate.factor(emission, 11.0)
    duplicate = category_dao.insert(duplicate)

    method_dao = ImpactMethodDao(db)
    totals = {}
    methods = {}
    for category in (geography, formula, duplicate):
        method = ImpactMethod.of('Fixture ' + category.name)
        method.add(category)
        method = method_dao.insert(method)
        methods[category.name] = method
        amounts = []
        for regionalized in (False, True):
            setup = CalculationSetup.of(target).withImpactMethod(method).withRegionalization(regionalized)
            amounts.append(total_impact(db, setup))
        if category.name == 'formula':
            override = Collections.singletonList(ParameterRedef.of(parameter, 6.0))
            setup = CalculationSetup.of(target).withImpactMethod(method).withParameters(override)
            amounts.append(total_impact(db, setup))
        totals[category.name] = amounts
    assert totals['regional default'] == [13.0, 17.0], totals
    assert totals['formula'] == [10.0, 10.0, 18.0], totals
    assert all(value in (14.0, 22.0) for value in totals['duplicate']), totals
    print('FACTORS ' + json.dumps(totals, sort_keys=True))

    formula_setup = CalculationSetup.of(target).withImpactMethod(methods['formula'])
    assert total_impact(db, formula_setup) == 10.0
    assert total_impact(db, formula_setup.withUnit(grams).withAmount(1000.0)) == 10.0
    assert total_impact(db, formula_setup.withAmount(500.0)) == 5.0
    geo_setup = CalculationSetup.of(target).withImpactMethod(methods['regional default'])
    assert total_impact(db, geo_setup) == 13.0
    print('CACHE method returns, parameter reset and kg/g calculation verified')

    helper = Class.forName('ImpactFactorQuery')
    scan_field = helper.getDeclaredField('SCAN')
    scan_field.setAccessible(True)
    scan = scan_field.get(None)
    query = next(m for m in helper.getMethods() if m.name == 'query')

    class Handler(NativeSql.QueryResultHandler):
        def __init__(self):
            self.rows = []

        def accept(self, row):
            self.rows.append((row.getLong(1), row.getDouble(3)))
            return True

    def rows_read(database, method):
        handler = Handler()
        arguments = array([NativeSql.on(database), scan, handler, database, ImpactIndex.of(method)], Object)
        query.invoke(None, arguments)
        return sorted(handler.rows)

    assert {row[0] for row in rows_read(db, methods['regional default'])} == {geography.id}
    assert {row[0] for row in rows_read(db, methods['duplicate'])} == {geography.id, formula.id, duplicate.id}
    print('FALLBACK selected rows and duplicate fallback verified')
    geography_ref = geography.refId
    method_ref = methods['regional default'].refId
finally:
    db.close()

# Clone only the closed fictional fixture. Identical category IDs make stale
# reuse observable even when the selected category keys have not changed.
clone = File(root.getPath() + '-changed')
shutil.copytree(root.getPath(), clone.getPath())
original = Derby(root)
try:
    changed = Derby(clone)
    try:
        categories = ImpactCategoryDao(changed)
        changed_category = categories.getForRefId(geography_ref)
        assert changed_category.id == geography.id
        next(factor for factor in changed_category.impactFactors if factor.value == 2.0).value = 20.0
        categories.update(changed_category)
        original_method = ImpactMethodDao(original).getForRefId(method_ref)
        changed_method = ImpactMethodDao(changed).getForRefId(method_ref)
        original_rows = [(geography.id, amount) for amount in (2.0, 3.0, 4.0)]
        changed_rows = [(geography.id, amount) for amount in (3.0, 4.0, 20.0)]
        assert rows_read(original, original_method) == original_rows
        assert rows_read(original, original_method) == original_rows
        assert rows_read(changed, changed_method) == changed_rows
        assert rows_read(original, original_method) == original_rows
        print('CACHE same IDs in different databases used fresh factor rows')
    finally:
        changed.close()
finally:
    original.close()
