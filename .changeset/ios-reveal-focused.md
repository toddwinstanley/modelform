---
'@modelform/react-native': patch
---

On iOS, a form scrolls a focused field into view once the keyboard is up. A field near the bottom, such as a note, used to stay below what was visible, so you typed without seeing it. Fields already in view don't move, and Android, which does this itself, is unchanged.
