---
'@modelform/react-native': patch
---

Forms and dashboards hold together at the accessibility text sizes. Text in dense controls (chips, time range segments, step buttons, rating numbers, units, card and section titles, the form's footer) grows up to 1.5× (`CONTROL_TEXT_MAX`); values, notes and charts still follow the system size all the way. Card title rows grow with their text instead of clipping it, and the form's "Recording for" row moves its step buttons below the label when they don't fit beside it.
