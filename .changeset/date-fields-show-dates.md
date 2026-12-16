---
'@modelform/react-native': minor
---

A field the app's forms record as a day (input-date) shows as a date (8 Dec 2026) in tables and other panels, not a raw number, unless the panel picks another date format. Give `DashboardProvider` the app's forms with its new `forms` prop. A panel's non-date unit (for its other columns) no longer applies to date fields. New exports: `dateMetrics`, `DATE_UNIT`, `isDateUnit`.
