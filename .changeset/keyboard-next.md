---
'@modelform/react-native': minor
---

InputForm: while the keyboard is up, the footer's main button is Next until the last field, where it's Save, and Discard waits until the keyboard closes. Next focuses the next field in screen order, or, when that field takes no keyboard (a slider, choices, a rating), closes the keyboard and scrolls the field into view. Single-line fields' return key does the same.
