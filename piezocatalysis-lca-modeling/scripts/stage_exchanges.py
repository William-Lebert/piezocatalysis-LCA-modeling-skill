"""Process-local exchange matching for captured scenarios and stage plots."""


class StageExchangeIndex:
    def __init__(self, rows, binding):
        stages = binding.get('stages')
        if not isinstance(stages, list) or not stages:
            raise ValueError('invalid foreground stage list')
        self.stages = set(stages)
        if len(self.stages) != len(stages):
            raise ValueError('duplicate foreground stage')
        activities = binding.get('activities', [])
        self.activities = {item['activity_id']: item for item in activities}
        if len(self.activities) != len(activities):
            raise ValueError('binding contains duplicate activities')

        root = binding.get('root_uuid')
        self.root_rows = []
        self.by_id = {}
        self._by_flow = {}
        for row in rows:
            ref = row.get('process')
            process = ref.get('@id') if isinstance(ref, dict) else None
            if process == root:
                self.root_rows.append(row)
            if process not in self.stages:
                continue
            number = row.get('exchange_internal_id')
            # A report may contain integer zero. Never index True or 1.0 as 1.
            if type(number) is not int:
                raise ValueError(f'invalid foreground exchange ID {number!r} in process {process}')
            key = (process, number)
            if key in self.by_id:
                raise ValueError('actual foreground exchange ID is ambiguous: ' + str(key))
            self.by_id[key] = row
            flow = row.get('flow')
            if isinstance(flow, dict):
                self._by_flow.setdefault((process, flow.get('@id')), []).append(key)

    def candidates(self, activity, used, *, require_id=False):
        """Yield unused matches. Only older bindings without an ID may search by flow."""
        process = activity['process_uuid']
        flow = activity['flow_uuid']
        if require_id or 'exchange_internal_id' in activity:
            number = activity.get('exchange_internal_id')
            if type(number) is not int or number <= 0:
                raise ValueError(activity['activity_id'] + ': invalid openLCA internal exchange ID')
            key = (process, number)
            if key not in self.by_id:
                raise ValueError(f"{activity['activity_id']}: exchange {number} not found in process {process}")
            keys = [key]
        else:
            keys = self._by_flow.get((process, flow), ())
        for key in keys:
            row = self.by_id[key]
            if (key not in used and isinstance(row.get('flow'), dict)
                    and row['flow'].get('@id') == flow
                    and row.get('is_input') is activity['is_input']
                    and (row.get('unit') or {}).get('name') == activity['unit']):
                yield key, row
