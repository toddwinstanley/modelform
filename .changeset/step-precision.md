---
'@modelform/react-native': minor
---

A number input's `step` is documented as its precision too: 1, the default, takes whole numbers only, and a step with decimals (0.1) takes decimals. The doc comment shows as help in editors that read the schema, and the document guide says to give `step: 0.1` for values like a weight. Fill fields for number, rating and slider inputs now carry `step`, prompts say "a whole number" where that's all a field takes, and `fillSchema` makes those fields `integer`.
