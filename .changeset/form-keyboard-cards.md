---
'@modelform/react-native': patch
---

The keyboard can always be closed from a form. While it's up, the footer's first button is Done (voice fill comes back once it's down), and dragging the form closes it too. Number pads have no return key, so on a small phone the keyboard used to cover the tab bar with no way out.

On a phone, form cards grow to fit their input. A multi-select whose choices wrap onto more rows than the layout allowed no longer runs into the bottom of its card. Input groups, which scroll inside their card, and the grid layout are unchanged.
