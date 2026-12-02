---
'@modelform/react-native': patch
---

Days and weeks are now calendar units, so ranges and buckets that cross a daylight saving change keep every entry. Before, `1d` and `1w` buckets stepped a fixed 24 hours (or 7 × 24) from the start of the range while entries were grouped at local midnight, so after the change the two were an hour apart and those entries dropped out: a stat summing daily buckets over the last 90 days could show 0. `now-90d` now means the same local time 90 days back, and rounding to the end of the day the clocks change lands on its last millisecond.
