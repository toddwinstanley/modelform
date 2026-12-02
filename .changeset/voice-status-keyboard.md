---
'@modelform/react-native': patch
---

When the keyboard opens, a failed voice fill's message ("Didn’t hear anything", "Didn’t catch any fields") leaves the form's footer, which then shows the form's own state beside Done. A successful fill's "Check, then Save" stays.
