---
'@modelform/react-native': minor
---

Live forms, for scoreboards: a form can set `"live": true` to report its draft as it's filled in (`InputForm`'s new `onDraftChange`, and `draft` to start from a kept one), and `"saveLabel"` to name its Save button ("Game over"). `input-number` gets `display: "score"` (a big number with large − and + buttons) and `increments`. A new `modelform-live` datasource (`LiveDataSource`, over a `LiveDraftSource`) shows drafts on dashboards, and panels query again whenever a datasource with the new optional `subscribe` tells of a change. Stat panels show text fields that `reduceOptions.fields` names, and `noValue` when there's no value. `live` with `localOnly` is an error.
