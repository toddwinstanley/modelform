---
'@modelform/react-native': minor
---

describeApp and describeEdit read choice lists better and can make them multi-select. A list's name can be a few words ("tasting notes: chocolate, fruity or nutty"), a list after a colon needs no "or" ("symptoms: headache, nausea, fatigue"), choices can be a few words with commas ("dark chocolate, red fruit"), and choices ending "… or c" after a comma are a list. "any of", "pick any", "one or more of", "all that apply" and the like make the field `multi`; in an edit, "make meal multi-select" and "make meal pick one" turn it on and off. A phrase still holding a colon is left out rather than read as a field named with one. "title …" names the app.
