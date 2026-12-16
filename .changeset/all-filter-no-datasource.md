---
'@modelform/react-native': patch
---

A dashboard filter set to All showed no data on panels that name no datasource (local by default): the `where` got the formatted string `(a|b|c)` in place of the picked values. Filters now resolve to the picked values whatever the datasource reference.
