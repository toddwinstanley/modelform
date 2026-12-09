---
'@modelform/react-native': patch
---

Query variables that refresh on time range change (`refresh: 2`) now re-run on every dashboard refresh too, as Grafana's refresh does: the refresh button, auto refresh, and a new `refreshKey`. A `values()` filter then lists a value recorded after the dashboard opened. A `values()` filter that finds nothing recorded keeps its pick, so a remembered pick survives until entries sync in.
