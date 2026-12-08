---
'@modelform/react-native': patch
---

Number fields in whole numbers (step 1, the default) take no digits after a decimal point or comma: typing "8,5" shows "8," and keeps 8, instead of showing 8,5 while saving 8. The time range presets scroll to keep the selected one in view, which at large text sizes (or on a narrow screen) could sit out of sight.
