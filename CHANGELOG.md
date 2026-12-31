# @modelform/react-native

## 0.35.1

### Patch Changes

- 65e5a3b: Changing a field to pick any or pick one now reads back as "Meal: pick any" / "Meal: pick one", not "multi true" / "no multi".

## 0.35.0

### Minor Changes

- 45d28e3: describeApp and describeEdit read choice lists better and can make them multi-select. A list's name can be a few words ("tasting notes: chocolate, fruity or nutty"), a list after a colon needs no "or" ("symptoms: headache, nausea, fatigue"), choices can be a few words with commas ("dark chocolate, red fruit"), and choices ending "… or c" after a comma are a list. "any of", "pick any", "one or more of", "all that apply" and the like make the field `multi`; in an edit, "make meal multi-select" and "make meal pick one" turn it on and off. A phrase still holding a colon is left out rather than read as a field named with one. "title …" names the app.

## 0.34.0

### Minor Changes

- 7987581: describeApp and describeEdit read speech better: a scale or a known unit ends one thing and starts the next when nothing separates them ("dose in grams yield in grams mood out of 5"), a scale said after a pause joins the thing before it, "out of 5 stars", "1-5" and "effort 1 to 5" are scales, "add" in front of a thing is dropped, and grams and ounces are units. A name of more than three words with no cue is left out instead of guessed as one number.

  Dictation takes `pauseMark`: what goes between phrases said with a pause, such as ", " for a list. `joinPhrases` joins two that way.

## 0.33.0

### Minor Changes

- 03b73c4: Edit an app by voice: `describeEdit` turns "make mood out of 10, add snack to meal and move sleep to the top" into changes to a form (or "add a chart of weight" on a dashboard), and `applyChanges` (moved here from the Forml API) makes them and says what each did. "How many hours I slept" is now read as a time by `describeApp` too.

## 0.32.0

### Minor Changes

- 5cf35fb: Describe an app by voice: `describeApp` turns "my weight in kilos, my mood out of 5 and whether I meditated" into a draft of fields (refined by talking again), `draftTemplate` makes a template of it with a dashboard, and `retypeField` changes a field's type. `ruleDescriber` is the default `AppDescriber`.

## 0.31.0

### Minor Changes

- dfaa258: Counters can count toward one Save: `per: "save"` holds the count in the form from 0, with a − to take a tap back. Voice counting adds to it, Save records the total (with `record: "always"`, a count of 0 too), and the counter then starts again from 0.

## 0.30.0

### Minor Changes

- d4c2976: A field the app's forms record as a day (input-date) shows as a date (8 Dec 2026) in tables and other panels, not a raw number, unless the panel picks another date format. Give `DashboardProvider` the app's forms with its new `forms` prop. A panel's non-date unit (for its other columns) no longer applies to date fields. New exports: `dateMetrics`, `DATE_UNIT`, `isDateUnit`.

### Patch Changes

- a7683c6: A form's "Done · Save" keyboard bar shows only while one of its own fields has focus, not while typing in a field outside the form (a share offer's name for the copy).

## 0.29.1

### Patch Changes

- 1e70a5d: A dashboard filter set to All showed no data on panels that name no datasource (local by default): the `where` got the formatted string `(a|b|c)` in place of the picked values. Filters now resolve to the picked values whatever the datasource reference.
- c3b780c: Save closes the keyboard once the save goes through. Saving from a form's last field left it up over the cleared form.

## 0.29.0

### Minor Changes

- 4717159: input-toggle takes `display: "checkbox"`: a box to tick, labelled with the panel's title, in place of the switch (e.g. for the items of a shopping list). It records exactly as a toggle does. The guide's input table lists it.

## 0.28.2

### Patch Changes

- 23b7c6c: Tables with several queries show every query as a column (one row per Save), instead of only the first query

## 0.28.1

### Patch Changes

- a3917ee: Forms on wide screens lay their fields out in lines, as on phones, so each field's card grows to fit: a text field's suggestions no longer get cut off under it.

## 0.28.0

### Minor Changes

- 3379aa9: Voice fill counts counters: in a form's voice session, each time a counter's title is said (either word form, "lap" or "laps") adds its increment once. A word that's part of a longer field name belongs to that field ("lap time" isn't a Lap). The counts are recorded when listening stops, as taps would be, with Undo; while listening, the footer shows the running counts. Forms with only counters now get the microphone too, and counters' names are recognizer hints. New in core: `countMentions(form, said)` and `FillForm.counters`.

## 0.27.1

### Patch Changes

- 9e6b02a: Editing a Save (`editing`) shows its time in the "Recording for" bar, where −1h and Custom can move it. A changed time counts as a change to save, and Discard puts it back.

## 0.27.0

### Minor Changes

- 6b22a1b: Forms pick their recording time with −1h and a new Custom sheet: the day at the top (tap it for a calendar) and hour and minute spinners, with AM/PM on 12-hour devices. A custom time stays put rather than moving with the clock, and times in the future are refused. The −1d and +1h buttons are gone.

## 0.26.0

### Minor Changes

- dcc9f8f: Required inputs record their value on every Save, as `record: "always"` does: Save can't happen without a value, so the one shown (a default such as `"last"`, for instance) is the one saved. `record: "changed"` keeps the old behaviour. New `recordsEverySave(options)` says whether an input does. The schema and document guide say so.

## 0.25.0

### Minor Changes

- 1e1054b: Charts show text fields: a local target on a text input (or a select whose values aren't numbers) with no aggregate now gives its text as a string field, not empty numbers. A table shows it as a column, beside other queries too, and a stat with `fields: "/.*/"` shows the latest one. Numeric fields, aggregates and `groupBy` are unchanged. The document guide says so.

## 0.24.2

### Patch Changes

- b208e06: Document guide: explain that a `default` only fills a field in (nothing is recorded unless it's changed or the field has `record: "always"`), and that a filter's field with a default needs `record: "always"` to match every save.

## 0.24.1

### Patch Changes

- 2ec4cce: Query variables that refresh on time range change (`refresh: 2`) now re-run on every dashboard refresh too, as Grafana's refresh does: the refresh button, auto refresh, and a new `refreshKey`. A `values()` filter then lists a value recorded after the dashboard opened. A `values()` filter that finds nothing recorded keeps its pick, so a remembered pick survives until entries sync in.

## 0.24.0

### Minor Changes

- b679df0: Dashboard filters: a local target's `where: [{ "field", "value" }]` keeps only entries saved with a matching value of another input. Matching is by save (and by item inside an `input-group`), and happens before aggregation. A `query` variable with `values(<metric>)` lists the values recorded in the time range, and All turns the filter off. `DashboardProvider` takes `initialVariables` and `onVariablesChange`, so an app can remember a viewer's picks. Metric renames on paste and when applying a template now reach `where` fields, `groupBy` fields and `values()` queries. `groupBy: { field }` now matches a field saved outside an input-group to every item of its save. The document guide has a Filters section.

## 0.23.0

### Minor Changes

- cc7c570: Dates: an `input-date` field picks a day on a calendar (with Today and Yesterday one tap away), recorded as noon that day so it reads the same across time zones. `default: "today"` starts it on today, and voice and AI fill understand "yesterday", "3 March" and "last Monday". Dashboards show those values with Grafana's `time:<format>` units (`time:D MMM YYYY`, `time:YYYY-MM-DD`), `dateTimeAsLocal`, and `dateTimeFromNow`, which counts calendar days for a date ("today", "3 days ago", "in 5 days").

## 0.22.2

### Patch Changes

- 5d1bf73: Number fields in whole numbers (step 1, the default) take no digits after a decimal point or comma: typing "8,5" shows "8," and keeps 8, instead of showing 8,5 while saving 8. The time range presets scroll to keep the selected one in view, which at large text sizes (or on a narrow screen) could sit out of sight.

## 0.22.1

### Patch Changes

- 5beef0f: Made-up entries for previews fit text fields better: team names for a team field, people's names for a name, places for a place, and short notes otherwise. A form's save bar wraps at large text sizes instead of cutting its status to "1 unsa…".

## 0.22.0

### Minor Changes

- b60bd89: `DashboardView` takes `onRefresh`, called on pull-to-refresh before the panels query again (for example, to sync new entries into the store first). The spinner shows until it settles. Pull-to-refresh used to only query again, with no spinner.

## 0.21.2

### Patch Changes

- 1a956d9: Number fields keep only what can be part of a number (digits, one decimal point or comma, a leading minus when negatives are allowed), and show the saved value when you leave them. Letters typed on a keyboard that can switch to them used to stay on screen while the field saved the last number it could read. Bar charts drop the gaps between bars when they'd leave the bars only a point or two wide, as weekly bars over a year with two series did.

## 0.21.1

### Patch Changes

- 65abe46: The authoring guide tells assistants to give `input-number` fields that are never negative `min: 0`, so they show the number pad on iPhones rather than a keyboard with a minus key.

## 0.21.0

### Minor Changes

- a6ddda9: Live forms, for scoreboards: a form can set `"live": true` to report its draft as it's filled in (`InputForm`'s new `onDraftChange`, and `draft` to start from a kept one), and `"saveLabel"` to name its Save button ("Game over"). `input-number` gets `display: "score"` (a big number with large − and + buttons) and `increments`. A new `modelform-live` datasource (`LiveDataSource`, over a `LiveDraftSource`) shows drafts on dashboards, and panels query again whenever a datasource with the new optional `subscribe` tells of a change. Stat panels show text fields that `reduceOptions.fields` names, and `noValue` when there's no value. `live` with `localOnly` is an error.

## 0.20.0

### Minor Changes

- a1ee731: Grafana's `filterByValue` transformation (greater, greaterOrEqual, lower, lowerOrEqual, equal, notEqual, range, regex, isNull, isNotNull; include or exclude; match any or all), so a panel can keep only some saves, e.g. count the games won. Bar charts with `color.mode: "thresholds"` color each bar by its threshold step. The authoring guide covers both, plus fixed series colors, the stat `count` calc, and the list of supported transformations.

## 0.19.1

### Patch Changes

- f2c32f4: Authoring guide: input-counter only adds (no −), saves on each tap and shows today's total; for a score or anything that goes down, the guide now points to input-number.

## 0.19.0

### Minor Changes

- a0a7f00: InputForm: while the keyboard is up, the footer's main button is Next until the last field, where it's Save, and Discard waits until the keyboard closes. Next focuses the next field in screen order, or, when that field takes no keyboard (a slider, choices, a rating), closes the keyboard and scrolls the field into view. Single-line fields' return key does the same.

## 0.18.10

### Patch Changes

- d76a948: On Android, sliders sit further in from the screen edges, so a drag that starts at the low end of the track no longer triggers the system Back gesture.

## 0.18.9

### Patch Changes

- f62c4df: Dragging a slider no longer freezes the form. The slider passed on every touch move, and the form re-rendered for each one even when the value hadn't changed: dozens of re-renders a second, which on a phone queued up enough work to leave every input unresponsive for seconds after letting go. The slider now passes on only the values it steps through, and setting a field to the value it already has no longer re-renders the form. Sliders and maps also keep the form from scrolling under a drag.

## 0.18.8

### Patch Changes

- 804d2a9: On iOS, a form scrolls a focused field into view once the keyboard is up. A field near the bottom, such as a note, used to stay below what was visible, so you typed without seeing it. Fields already in view don't move, and Android, which does this itself, is unchanged.

## 0.18.7

### Patch Changes

- 2f36077: Forms and dashboards hold together at the accessibility text sizes. Text in dense controls (chips, time range segments, step buttons, rating numbers, units, card and section titles, the form's footer) grows up to 1.5× (`CONTROL_TEXT_MAX`); values, notes and charts still follow the system size all the way. Card title rows grow with their text instead of clipping it, and the form's "Recording for" row moves its step buttons below the label when they don't fit beside it.

## 0.18.6

### Patch Changes

- 3569e4b: Sliders are announced with their field's title, so VoiceOver and TalkBack say which one you're on. A counter of exactly one uses the singular of its unit ("1 glass", not "1 glasses"); units that aren't plurals, like "kg", are unchanged.

## 0.18.5

### Patch Changes

- f6b3ebe: When the keyboard opens, a failed voice fill's message ("Didn’t hear anything", "Didn’t catch any fields") leaves the form's footer, which then shows the form's own state beside Done. A successful fill's "Check, then Save" stays.

## 0.18.4

### Patch Changes

- d9d9533: The keyboard can always be closed from a form. While it's up, the footer's first button is Done (voice fill comes back once it's down), and dragging the form closes it too. Number pads have no return key, so on a small phone the keyboard used to cover the tab bar with no way out.

  On a phone, form cards grow to fit their input. A multi-select whose choices wrap onto more rows than the layout allowed no longer runs into the bottom of its card. Input groups, which scroll inside their card, and the grid layout are unchanged.

## 0.18.3

### Patch Changes

- 382e15b: Bar chart axis labels fit. Each y axis is as wide as its longest tick, so a unit is no longer cut off ("400 min", not "400…"). X labels are spaced so each one has room for its text and centred on its bar, so a month of days reads "Nov 2 · Nov 7 · … · Dec 2" on a phone instead of single letters.

## 0.18.2

### Patch Changes

- 974cb7e: Bar charts with several queries draw a bar for each one, with a legend. They used to draw only the first query's series, so a "days per week" chart of three habits showed one. Frames are joined on time first, as Grafana does; bars grouped by a text field are unchanged.

  Date labels no longer read as a day of the month. A bar chart with a single bar labels it with its date ("Dec 2") rather than month and year, which read "Dec 26" for December 2026. Month-and-year labels on bar and time-series axes are now written "Dec ’26".

## 0.18.1

### Patch Changes

- 57a3a04: Days and weeks are now calendar units, so ranges and buckets that cross a daylight saving change keep every entry. Before, `1d` and `1w` buckets stepped a fixed 24 hours (or 7 × 24) from the start of the range while entries were grouped at local midnight, so after the change the two were an hour apart and those entries dropped out: a stat summing daily buckets over the last 90 days could show 0. `now-90d` now means the same local time 90 days back, and rounding to the end of the day the clocks change lands on its last millisecond.

## 0.18.0

### Minor Changes

- f0fa01d: Panels can chart values worked out from their series with Grafana's `calculateField` transformation: `binary` mode (two fields, or a field and a number, with + - \* / % ^) and `reduceRow` mode (sum, mean, min, max, first, last, count or range across fields), with `alias` and `replaceFields`. Several frames are joined on time first, as Grafana does, so the entries of one save meet in one row: a brew ratio of yield ÷ dose per shot. A row missing a value, or dividing by zero, gives null. Operands can be bare strings or Grafana's newer `{ matcher }` / `{ fixed }` objects. The document guide now shows assistants how to chart a ratio of two inputs instead of telling them it can't be done; fields inside an input-group still can't be combined, since every item of a save shares one time.

## 0.17.0

### Minor Changes

- 9c76b25: A number input's `step` is documented as its precision too: 1, the default, takes whole numbers only, and a step with decimals (0.1) takes decimals. The doc comment shows as help in editors that read the schema, and the document guide says to give `step: 0.1` for values like a weight. Fill fields for number, rating and slider inputs now carry `step`, prompts say "a whole number" where that's all a field takes, and `fillSchema` makes those fields `integer`.

## 0.16.0

### Minor Changes

- 430b480: Forms can set `"localOnly": true` to keep what they record on the device where it's recorded. modelform's types, schema and document guide know it; apps that sync entries leave those entries out.

## 0.15.0

### Minor Changes

- 65c74f5: The rule-based filler understands more natural speech

  - Field names match the forms they're said in ("slept", "weighed", "meditation") and a few everyday synonyms ("drink" for Alcohol, "jog" for Run, "bike" for Ride, "feeling" for Mood).
  - A named field takes only the value next to it ("slept badly, maybe five hours"), so the rest of what was said is left for other fields.
  - Toggles: "didn't drink", "no meditation" and "skipped the gym" are no; saying a toggle's own name ("I meditated") is yes. A synonym on its own never means yes.
  - Ratings in words when the field is named: "mood pretty low", "in a good mood", "effort hard".
  - Times convert to the field's unit ("an hour and a half" in a minutes field is 90), "5k" and "72kg" are read, and a unit that doesn't fit ("160 pounds" for a kg field) is left out.
  - **Changed:** when a field is named twice, the last value now wins ("mood 3, no wait, mood 4" → 4); before, the first did. "Actually" and "sorry" work the same way.
  - `parseSpokenDuration` reads "half an hour", "a quarter of an hour" and "three quarters of an hour". Before, "half an hour" came out as an hour.

  On the fill test cases it now gets 41 of 45 fields right, up from 31, and still none wrong.

## 0.14.0

### Minor Changes

- 1c8418b: Fill the whole form by voice

  InputForm gets a microphone beside Save when it has a speech recognizer. Say several values in one go, tap again to
  stop, and the form fills what it understood: filled inputs are outlined and marked "From voice", nothing is recorded
  until Save, and Undo restores the form as it was before the fill.

  - `filler` prop: a `FormFiller` (`(form, said) => Promise<FillResult>`). Defaults to `ruleFiller` (no model); `null` turns it off.
  - `modelFiller(generate, fallback?)` wraps a model in the filler interface through `fillPrompt`, `fillSchema` and `readFill`.
  - `fillForm`, `fillSchema`, `fillPrompt`, `parseFillAnswer`, `readFill`, `ruleFill` and `fillHints` are exported.
  - `DictationOptions.continuous`: keep listening through pauses and deliver one final transcript when stopped. The web recognizer supports it; adapters should pass it on.

## 0.13.0

### Minor Changes

- 863f847: Dictation. Number, duration, text and choice inputs get a microphone button that fills them from what's said: "seventy two point five" → 72.5, "one twenty-five" → 125, "one minute thirty two" → 92 seconds, "went for a swim" picks Swim, and dictated text is added after a multi-line field's text. Only one input listens at a time, what's heard shows under the input, and a phrase that doesn't fit ("Heard “banana”, not a number") leaves the value alone. `InputForm` takes `speech` (a `SpeechRecognizer`) and `speechLang`; on the web it uses the browser's speech recognition where there is one, elsewhere there's no microphone until the app passes a recognizer, and `speech={null}` turns it off. The parsing is exported for other fillers: `spokenValue`, `parseSpokenNumber`, `parseSpokenDuration`, `matchChoices`, `parseSpokenYesNo`.

## 0.12.0

### Minor Changes

- cc1c1ca: Config format versions. A manifest's `version` is now the oldest format that can show it (a whole number from 1; the schema no longer pins it to 1), and `MANIFEST_VERSION` is the newest this build shows. A newer config gets one error (`code: 'newer-version'`, "Update the app to open it") instead of whatever else a newer format might trip, and `ConfigLoader` sets `needsUpdate` while keeping the last good config. `requiredManifestVersion(bundle)` gives the version a config should declare (1 until a format change it uses), for editors to set when saving.

## 0.11.0

### Minor Changes

- 8ad052b: Changing one form or dashboard with an AI assistant. `documentPrompt(request, document, { recorded })` asks for the whole changed document back, with the document guide (`DOCUMENT_GUIDE`, now also part of `AUTHORING_GUIDE`); `readDocumentAnswer(text, kind)` reads it (a bare document or a one-document template), refuses the wrong kind (going by inputs when the answer leaves `kind` out), and lists warnings; `fixDocumentPrompt(problems, kind)` asks for fixes; `documentChanges(before, after)` lists the panels added, removed and changed (by id, inside rows too) and the document settings that changed.

## 0.10.0

### Minor Changes

- 4ebf3dd: Prompts for making templates with an AI assistant the user already has. `templatePrompt(request, { recorded, icons })` writes a prompt with an authoring guide (`AUTHORING_GUIDE`) and a complete example (`EXAMPLE_TEMPLATE`); `readTemplateAnswer(text)` pulls the template out of the reply (code blocks or bare JSON), validates it with `parseTemplate`, and lists warnings for anything dropped or inconsistent; `fixTemplatePrompt(problems)` asks the assistant to fix them. Nothing calls a model.

## 0.9.0

### Minor Changes

- fbcb1f9: Documents can state their kind: an optional top-level `"kind": "form" | "dashboard"` (Grafana ignores it). `documentKind()` reads it, falling back to the old guess (a document with inputs is a form). `newDocument` and `applyTemplate` write it, `makeTemplate` uses it, `parseTemplate` refuses a document whose `kind` contradicts its listing, and `validateBundle` warns when a screen shows a document as the other kind.

## 0.8.0

### Minor Changes

- 9e92863: Local queries for input-group data.

  - `groupBy: { field: metric }` makes one series per value of another input recorded in the same Save and, inside an input-group, the same item: the top weight of each exercise. Entries recorded before saves had ids are matched by time. Series carry the field as their label, and `LocalDataSourceOptions.label` is asked with the field's metric.
  - `bucket: "save"` makes one point per Save, at its time: the calories of each meal rather than of each day.
  - `sampleEntries` records a group's fields together (a few items a day sharing `save` and `item`), so previews of these queries have something to show.
  - `groupField(target)` is exported.

## 0.7.0

### Minor Changes

- e8bd7f2: Input groups: collapse items and drag them to reorder.

  - Tapping an item's title collapses it to one line with a summary of its values ("100 kg · 5"). Adding or duplicating an item collapses the other filled ones; an item with a problem stays open; a save or discard opens them all again.
  - The handle (≡) drags an item past the others. The list keeps its order until the item is dropped, so the gesture isn't interrupted on the web. The ↑/↓ buttons stay for accessibility.
  - `FormGroup` gains an optional `edited` flag.
  - Fix: a group's field problems showed as soon as any field in it was edited. Like plain inputs, they now show for edited fields, and for all fields once a Save is refused.

## 0.6.0

### Minor Changes

- 3ea82e8: Input groups: fields a form repeats once per item, such as the entree and sides of a meal or the sets of a workout.

  - New panel type `input-group`. Its `options.fields` are input panels without `id` or `gridPos`, each with an optional `span` (out of 24). Other options: `itemTitle`, `titleFrom`, `min`, `max`, `start` (a number of empty items, or `"last"` to start from the last save's items) and `addLabel`.
  - Each item shows as a card that can be duplicated, moved and removed. Items left completely empty aren't recorded. Problems name the item: "Set 3: Reps is required".
  - Every field records under its own metric, so existing local queries chart group data as they are.
  - `Entry` gains `save` (the id of the Save that recorded it, now set on every entry an `InputForm` records) and `item` (the position of the group item it belongs to). Both are optional, so existing stores keep working; a store has to keep them for groups to be read back.
  - `entriesSavedWith` matches by `save` where entries have one, and falls back to the timestamp for older entries.
  - Helpers: `isInputGroup`, `inputGroups`, `plainInputPanels`, `groupFields`, `groupToEntries`, `entriesToItems`, `groupProblems`, `isEmptyItem`, `sameSave`, `newSaveId`. `inputPanels` now includes groups' fields.
  - Validation warns about a group with no fields, a counter in a group, a field metric another input also records, and a `titleFrom` that isn't one of the group's fields.

## 0.5.0

### Minor Changes

- 8efde64: Templates: ready-made forms and dashboards, with the tabs that show them.

  - `AppTemplate` (`$modelform: "template"`) holds any number of forms and dashboards, optional tabs, and the metrics they record or read.
  - `makeTemplate(manifest, documents, ids, { title, description })` builds one from a config's documents, with the tabs that show only those documents.
  - `parseTemplate(text)` reads one or says why it can't. Documents must render; tabs pointing outside the template are dropped; metrics are worked out again.
  - `templateNeeds(template, recorded, chosen?, metrics?)` lists metrics worth asking to map, and the template's forms whose data the config already records.
  - `applyTemplate(manifestText, paths, template, { documents, metrics, tabs })` returns new files and the manifest's new text. Clashing ids and paths are renamed (`workout-2`), metrics are mapped, and the tabs asked for point at the new ids. The manifest's formatting is kept.
  - `renameMetrics` and `panelMetrics` are exported.

## 0.4.0

### Minor Changes

- e2702a9: Panel snippets, for copying panels between dashboards and, later, templates:

  - `copyPanels(dashboard, indices)` lifts panels out as a snippet: no ids, positions relative to the copied block, the variables they use (and the ones those use), and the metrics they record or read. A row brings its panels.
  - `parseSnippet(text)` reads a snippet, a Grafana panel, an array of panels or a whole dashboard, or says why it can't.
  - `pasteSnippet(dashboard, snippet, options)` drops one in. It gives every panel a fresh id, places the block under a panel or at the bottom (panels below move down), adds missing variables, renames clashing ones (`host_2`) along with the panels that use them, applies a metric mapping, and leaves inputs out of dashboards, reporting them. `previewPaste` says what a paste would add or rename.
  - `settleLayout` accepts several fixed panels.

## 0.3.0

### Minor Changes

- 1cd75f4: Show Grafana's grid on wide screens, and edit it freely:

  - In grid mode, `DashboardView` puts panels where their `gridPos` says, floated up the way Grafana does, instead of packing them into lines. A tall panel can now sit beside two stacked ones. Phones still reflow into lines. Each `LayoutSection` gains a `grid` with every panel's x/y/w/h. `rows` is unchanged.
  - New `compactGrid` (Grafana's vertical compaction) and `gridOffsetPx`.
  - Layout editing works on the grid: new `placePanel`, `settleLayout`, `snapToGrid` and `collapseRow`. `resizePanel`, `insertPanel`, `duplicatePanel`, `removePanel` and `expandRow` keep free placement, and panels in the way move down. `movePanel` (phone reordering) takes the target's place on the grid. `layoutCanvas` lays out the grid like the app does, and can preview a panel being dragged (`SizeOverride` gains `x`/`y`). `panelEdits` accepts several removed indices.
  - `repack` is deprecated: packing into lines throws placement away.

## 0.2.0

### Minor Changes

- 880ad80: Make `ConfigLoader` more robust:

  - `dispose()` cancels a fetch in flight and stops later state and cache writes, so a replaced loader can't overwrite the cache.
  - Fetches time out (`timeoutMs`, 15 seconds by default) instead of leaving the loader stuck in `loading`.
  - A cached copy is checked again on `start()` and ignored if it no longer loads (new `revalidateBundle`).
  - `ConfigState.unreachable` tells a server that couldn't be reached apart from a config with errors; `error` then says why ("HTTP 503", "no answer in 15s").
  - A repeated failure no longer notifies listeners when nothing changed.
  - `defaultFetchJson` and `fetchJsonWithToken` send `If-None-Match` with the last ETag and answer a 304 from memory (new `httpFetchJson`). `FetchJson` takes an optional `signal`.

## 0.1.1

### Patch Changes

- 677cc9b: The README describes how releases are published, with npm provenance.
