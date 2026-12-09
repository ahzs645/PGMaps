/**
 * Tells React the unit tests drive it through `act`. React 19 refuses `act` without it ("The
 * current testing environment is not configured to support act(...)"); React 18 only warned.
 */
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
