"""Shared checks for absolute LCIA results, independent of the calculation backend."""
import math


def valid_impact_unit(value: object) -> bool:
    """Check the label without normalizing or replacing the original evidence."""
    return isinstance(value, str) and bool(value.strip())


def contribution_balance(impact, contribution_sum):
    """Compare a signed sum to an absolute impact. None means no contributions."""
    relative, absolute = 1e-6, 0.0
    difference = matches = None
    if contribution_sum is not None:
        difference = contribution_sum - impact
        matches = math.isclose(contribution_sum, impact, rel_tol=relative, abs_tol=absolute)
    return {'sum': contribution_sum, 'difference': difference, 'within_tolerance': matches,
            'relative_tolerance': relative, 'absolute_tolerance': absolute}
