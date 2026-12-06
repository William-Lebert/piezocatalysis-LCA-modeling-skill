"""Recompute public parity anchors from the checked-out Skill, without an engine."""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import sys

SITE = Path(__file__).resolve().parents[1]
SKILL = SITE.parent / "piezocatalysis-lca-modeling"
SCRIPTS = SKILL / "scripts"
sys.path.insert(0, str(SCRIPTS))
import experimental_foreground as fg
from audit_and_scale_inventory import UNITS, unit_factor
from piezocatalysis_calculations import batch_energy_kwh

def generate():
    path = SKILL / "assets/examples/synthetic-foreground/case-b.json"
    case = json.loads(path.read_text(encoding="utf-8"))
    case["flows"] = []  # Limit the fixture to the quantities under test.
    def q(value, unit):
        return {"value": value, "unit": unit, "source": "synthetic web parity", "evidence_class": "scenario"}
    cases = []
    for v, start, end, energy in [(1,20,5,0.1),(0.5,40,10,0),(2,0,0,0.1),(4,10,10,0),(1,1,2,0)]:
        record = copy.deepcopy(case)
        record["treatment"].update(volume=q(v,"L"), influent=q(start,"mg/L"), effluent=q(end,"mg/L"))
        inputs = list(map(str,(v,start,end,energy)))
        try:
            built = fg.build(record)
            removed = built["removal"]["apparent_removed_mg_per_run"]
        except ValueError as exc:
            if "effluent exceeds influent" not in str(exc):
                raise
            cases.append({"input":inputs,"status":"BLOCKED"})
        else:
            cases.append({"input":inputs,"status":"CALCULATED","mass":removed,
                          "target_mg":record["treatment_target"]["value"],
                          "runs":built["treatment"]["treatment_runs"],
                          "percent":None if not start else 100*(start-end)/start,
                          "intensity":None if not removed else energy/(removed/1000)})
    record = copy.deepcopy(case)
    record["flows"] = [{"activity_id":"precursor","stage":"preparation","flow_name":"precursor",
                        "direction":"input","included":True,"quantity":q(20,"g")}]
    record.update(dry_yield=q(10,"g"),production_target=q(100,"g"))
    production = fg.build(record)["production"]
    conversions = []
    for factors in [UNITS,fg.TIME,{"mg/L":1,"µg/L":fg.CONCENTRATION["µg/L"],"g/L":fg.CONCENTRATION["g/L"]}]:
        for a in factors:
            for b in factors:
                if factors is UNITS and factors[a][0] != factors[b][0]:
                    continue
                factor = unit_factor(a,b) if factors is UNITS else factors[a]/factors[b]
                conversions.append([a,b,factor])
    return {"baseline":"25d94f7e0dcae4d88eed6c541f4af787676e1d6e","sources":{
        p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in [path,SCRIPTS/"experimental_foreground.py",
          SCRIPTS/"audit_and_scale_inventory.py",SCRIPTS/"piezocatalysis_calculations.py"]},
        "units":{"mass":"mg","percent":"%","intensity":"kWh/g","energy":"kWh","production":"g"},
        "removal":cases,"production":{"input":[10,100,20],"factor":production["preparation_batches"],
        "amount":production["flows"][0]["amount"]},"energy":{"segments":[[100,1],[50,2]],
        "per_segment":[batch_energy_kwh(0.1,1),batch_energy_kwh(0.05,2)]},"conversion":conversions}

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write",action="store_true")
    args = parser.parse_args()
    result = json.dumps(generate(),indent=2,ensure_ascii=False)+"\n"
    target = SITE/"tests/fixtures/science.json"
    if args.write:
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_text(result,encoding="utf-8")
    elif target.read_text(encoding="utf-8") != result:
        raise SystemExit("Python contract or fixtures changed. Review before regenerating.")
    print("Science parity fixture verified.")
