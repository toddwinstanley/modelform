---
'@modelform/react-native': minor
---

Charts show text fields: a local target on a text input (or a select whose values aren't numbers) with no aggregate now gives its text as a string field, not empty numbers. A table shows it as a column, beside other queries too, and a stat with `fields: "/.*/"` shows the latest one. Numeric fields, aggregates and `groupBy` are unchanged. The document guide says so.
