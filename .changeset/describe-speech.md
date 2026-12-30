---
'@modelform/react-native': minor
---

describeApp and describeEdit read speech better: a scale or a known unit ends one thing and starts the next when nothing separates them ("dose in grams yield in grams mood out of 5"), a scale said after a pause joins the thing before it, "out of 5 stars", "1-5" and "effort 1 to 5" are scales, "add" in front of a thing is dropped, and grams and ounces are units. A name of more than three words with no cue is left out instead of guessed as one number.

Dictation takes `pauseMark`: what goes between phrases said with a pause, such as ", " for a list. `joinPhrases` joins two that way.
