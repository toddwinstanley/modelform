---
'@modelform/react-native': minor
---

Voice fill counts counters: in a form's voice session, each time a counter's title is said (either word form, "lap" or "laps") adds its increment once. A word that's part of a longer field name belongs to that field ("lap time" isn't a Lap). The counts are recorded when listening stops, as taps would be, with Undo; while listening, the footer shows the running counts. Forms with only counters now get the microphone too, and counters' names are recognizer hints. New in core: `countMentions(form, said)` and `FillForm.counters`.
