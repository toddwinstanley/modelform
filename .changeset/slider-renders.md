---
'@modelform/react-native': patch
---

Dragging a slider no longer freezes the form. The slider passed on every touch move, and the form re-rendered for each one even when the value hadn't changed: dozens of re-renders a second, which on a phone queued up enough work to leave every input unresponsive for seconds after letting go. The slider now passes on only the values it steps through, and setting a field to the value it already has no longer re-renders the form. Sliders and maps also keep the form from scrolling under a drag.
