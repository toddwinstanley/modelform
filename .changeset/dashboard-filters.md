---
'@modelform/react-native': minor
---

Dashboard filters: a local target's `where: [{ "field", "value" }]` keeps only entries saved with a matching value of another input. Matching is by save (and by item inside an `input-group`), and happens before aggregation. A `query` variable with `values(<metric>)` lists the values recorded in the time range, and All turns the filter off. `DashboardProvider` takes `initialVariables` and `onVariablesChange`, so an app can remember a viewer's picks. Metric renames on paste and when applying a template now reach `where` fields, `groupBy` fields and `values()` queries. `groupBy: { field }` now matches a field saved outside an input-group to every item of its save. The document guide has a Filters section.
