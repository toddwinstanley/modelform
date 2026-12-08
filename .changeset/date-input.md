---
'@modelform/react-native': minor
---

Dates: an `input-date` field picks a day on a calendar (with Today and Yesterday one tap away), recorded as noon that day so it reads the same across time zones. `default: "today"` starts it on today, and voice and AI fill understand "yesterday", "3 March" and "last Monday". Dashboards show those values with Grafana's `time:<format>` units (`time:D MMM YYYY`, `time:YYYY-MM-DD`), `dateTimeAsLocal`, and `dateTimeFromNow`, which counts calendar days for a date ("today", "3 days ago", "in 5 days").
