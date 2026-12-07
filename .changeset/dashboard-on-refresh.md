---
"@modelform/react-native": minor
---

`DashboardView` takes `onRefresh`, called on pull-to-refresh before the panels query again (for example, to sync new entries into the store first). The spinner shows until it settles. Pull-to-refresh used to only query again, with no spinner.
