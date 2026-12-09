---
'@modelform/react-native': minor
---

Required inputs record their value on every Save, as `record: "always"` does: Save can't happen without a value, so the one shown (a default such as `"last"`, for instance) is the one saved. `record: "changed"` keeps the old behaviour. New `recordsEverySave(options)` says whether an input does. The schema and document guide say so.
