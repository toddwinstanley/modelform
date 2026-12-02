---
'@modelform/react-native': patch
---

Bar charts with several queries draw a bar for each one, with a legend. They used to draw only the first query's series, so a "days per week" chart of three habits showed one. Frames are joined on time first, as Grafana does; bars grouped by a text field are unchanged.

Date labels no longer read as a day of the month. A bar chart with a single bar labels it with its date ("Dec 2") rather than month and year, which read "Dec 26" for December 2026. Month-and-year labels on bar and time-series axes are now written "Dec ’26".
