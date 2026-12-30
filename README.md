# modelform

Render Grafana-compatible dashboard JSON as native React Native panels, and build input forms in the
same format. One JSON model describes both what an app records and how it charts it.

- **Dashboards:** `timeseries`, `barchart`, `stat`, `gauge`, `bargauge`, `piechart`, `table`, `text`, `xychart`,
  `trend`, `geomap` and rows, with field config, overrides, value mappings, thresholds, transformations,
  template variables and repeats. Layouts reflow into a single column on phones.
- **Forms:** a form is a dashboard whose panels are `input-*` types (number, slider, select, toggle, rating, text,
  counter, duration). Entries go to an `EntryStore` you provide, and dashboards chart them through the local
  datasource. A document can say what it is with `"kind": "form"` or `"kind": "dashboard"`; without it, one with
  inputs counts as a form.
- **Datasources:** a local one over recorded entries, and a Grafana one that runs panel queries through a Grafana
  instance's HTTP API. You can also implement your own.
- **Configs:** a manifest format for whole apps (tabs, forms and dashboards), with JSON Schemas, validation that
  reports issues instead of throwing, and a loader with caching and last-good fallback. A manifest's `version` is the
  oldest format that can show it; an app older than that gets `needsUpdate` and keeps its last good config.
- **AI assistants:** `templatePrompt()` writes a prompt for making a template with any assistant (Claude, ChatGPT…),
  and `readTemplateAnswer()` reads the template back out of its reply. `documentPrompt()` and `readDocumentAnswer()` do
  the same for changing one form or dashboard, and `documentChanges()` lists what a change does. Nothing calls a model.

modelform is not affiliated with or endorsed by Grafana Labs. It reads the dashboard JSON model that Grafana
exports, and ignores keys it doesn't understand.

## Install

```sh
npm install @modelform/react-native react-native-svg react-native-safe-area-context
```

`react` and `react-native` are peer dependencies too. It works in Expo apps, including Expo Go.

## Render a dashboard

```tsx
import { DashboardProvider, DashboardToolbar, DashboardView, LocalDataSource, MemoryEntryStore } from '@modelform/react-native';
import dashboard from './dashboards/weight.json';

const store = new MemoryEntryStore();
const local = new LocalDataSource(store);

export function Weight() {
  return (
    <DashboardProvider dashboard={dashboard} resolve={() => local}>
      <DashboardView header={<DashboardToolbar />} />
    </DashboardProvider>
  );
}
```

`resolve` maps each panel's `datasource` to a `DataSource`. Panels read recorded entries with
`"datasource": { "type": "modelform-local" }` and targets such as:

```json
{ "refId": "A", "metric": "weight" }
{ "refId": "A", "metric": "water", "aggregate": "sum", "bucket": "1d" }
{ "refId": "A", "metric": "sets-weight", "aggregate": "max", "bucket": "1w", "groupBy": { "field": "sets-exercise" } }
{ "refId": "A", "metric": "meal-calories", "aggregate": "sum", "bucket": "save" }
```

`groupBy: { "field": metric }` makes one series per value of another input saved alongside (in an `input-group`,
the same item's), and `bucket: "save"` one point per Save.

To filter by another input's value, give the target `"where": [{ "field": "track", "value": "$track" }]` and the
dashboard a `query` variable with `"query": "values(track)"`, which lists the values recorded in the time range.
Only entries saved with a picked value are kept, before any aggregate. All turns the filter off. To start from a
viewer's last picks, pass `initialVariables` to `DashboardProvider`, and save them from `onVariablesChange`.

To chart a Grafana instance instead, use `new GrafanaDataSource(new GrafanaClient({ url, token }))` with a
service-account token. Grafana runs the queries, so any of its datasources works.

## Record with a form

```tsx
import { InputForm } from '@modelform/react-native';
import form from './forms/daily.json';

<InputForm dashboard={form} store={store} onSaved={(count) => console.log(`saved ${count}`)} />;
```

```json
{
  "title": "Daily",
  "panels": [
    {
      "type": "input-number",
      "title": "Weight",
      "gridPos": { "x": 0, "y": 0, "w": 12, "h": 3 },
      "options": { "metric": "weight", "unit": "kg", "step": 0.1, "default": "last" }
    }
  ]
}
```

Fields that repeat once per item, like the sets of a workout, go in an `input-group`. Each field records under its own
metric, and entries of one item share `save` and `item`:

```json
{
  "type": "input-group",
  "title": "Sets",
  "gridPos": { "x": 0, "y": 3, "w": 24, "h": 12 },
  "options": {
    "itemTitle": "Set", "titleFrom": "sets-exercise", "start": "last",
    "fields": [
      { "type": "input-text", "title": "Exercise", "options": { "metric": "sets-exercise", "suggest": true, "required": true } },
      { "type": "input-number", "title": "Weight", "span": 12, "options": { "metric": "sets-weight", "unit": "kg", "step": 2.5 } },
      { "type": "input-number", "title": "Reps", "span": 12, "options": { "metric": "sets-reps" } }
    ]
  }
}
```

For anything beyond a demo, implement `EntryStore` over your own storage, such as SQLite. Keep each entry's `save` and
`item` so groups can be read back.

### Live forms and scoreboards

A form with `"live": true` reports its draft (what it shows before Save) as it's filled in, so another screen can
show it live, such as a scoreboard while the score is kept on a phone. `"saveLabel"` names the Save button, and
`input-number` with `"display": "score"` gives big − and + buttons (`"increments": [1, 2, 3]` for one + per amount):

```tsx
<InputForm dashboard={game} store={store} draft={kept} onDraftChange={(draft, ended) => send(draft, ended)} />
```

How the draft travels between devices is up to the app. Dashboards read it through the `modelform-live` datasource
(targets `{ "form": "game", "metric": "home-score" }`), given a `LiveDraftSource`:

```tsx
const drafts = new MemoryLiveDrafts(); // or your own LiveDraftSource, fed from a server
const live = new LiveDataSource(drafts);
const resolve = (ref) => (isLiveDatasource(ref) ? live : local);
```

Panels reading a datasource with `subscribe` query again whenever it tells of a change.

### Dictation

Number, duration, text and choice inputs show a microphone button when the form has a speech recognizer. What's said
becomes the value ("seventy two point five" → 72.5, "went for a swim" picks Swim), and dictated text is added after a
multi-line field's text. On the web, the browser's speech recognition is used where there is one (Chrome, Edge,
Safari; not Firefox). On phones, pass a `SpeechRecognizer`, for example over
[expo-speech-recognition](https://github.com/jamsch/expo-speech-recognition):

```tsx
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import type { SpeechRecognizer } from '@modelform/react-native';

const speech: SpeechRecognizer = {
  start(o) {
    const subs: { remove(): void }[] = [];
    const end = () => {
      subs.forEach((s) => s.remove());
      o.onEnd();
    };
    ExpoSpeechRecognitionModule.requestPermissionsAsync().then(({ granted }) => {
      if (!granted) return o.onError('Microphone access is off'), end();
      subs.push(
        ExpoSpeechRecognitionModule.addListener('result', (e) => o.onText(e.results[0]?.transcript ?? '', e.isFinal)),
        ExpoSpeechRecognitionModule.addListener('error', (e) => e.error !== 'aborted' && o.onError(e.message)),
        ExpoSpeechRecognitionModule.addListener('end', end),
      );
      ExpoSpeechRecognitionModule.start({ lang: o.lang ?? 'en-US', interimResults: true, contextualStrings: o.hints });
    });
    return { stop: () => ExpoSpeechRecognitionModule.stop(), abort: () => ExpoSpeechRecognitionModule.abort() };
  },
};

<InputForm dashboard={form} store={store} speech={speech} />;
```

`speech={null}` turns dictation off. `spokenValue(panel, text)` and the parsers behind it are exported for filling
forms by other means. The native recognizer is shared, so a real adapter should also wait for the previous session's
`end` before starting the next one; otherwise that late event ends the new session too.

### Filling the whole form by voice

With a recognizer, the form also gets a microphone beside Save. Say several values in one go ("weight seventy two
point five, slept seven hours, mood four, went for a swim"), tap again to stop, and the form fills what it understood.
Filled inputs are outlined and marked "From voice" until edited; nothing is recorded until Save, and Undo puts the form
back as it was before the fill. Listening is `continuous`, so pauses don't cut it off: an adapter should pass that on
(expo-speech-recognition takes `continuous: true`) and deliver the whole transcript as one final `onText` when it
stops.

What was said goes to a `FormFiller`, `(form, said) => Promise<FillResult>`. The default, `ruleFiller`, needs no model.
A named field takes the value said next to it, and it finds names in the forms people say them in ("slept", "weighed",
"meditation") plus a few everyday synonyms ("drink" for Alcohol, "jog" for Run, "feeling" for Mood). That covers
"slept badly, maybe five hours", "didn't drink", "no meditation", "mood pretty low" and "in a good mood". If a field
is named twice, the last value wins ("mood 3, no wait, 4"). Fields not named are found by what only they could take: a
number with their unit ("72.5 kilos", "5k"), a time when only one field takes times ("for an hour and a half" fills a
minutes field with 90), or a choice only one field has ("went for a jog"). It leaves a field empty rather than guess. To use a model, wrap whatever generates text in `modelFiller`; it prompts with `fillPrompt`, passes
`fillSchema` for guided generation, reads the reply with `readFill` (so a model can only enter what typing could), and
with a fallback fills what the model left out:

```tsx
import { modelFiller, ruleFiller } from '@modelform/react-native';

const filler = modelFiller((instructions, prompt, schema) => myModel.generate({ instructions, prompt, schema }), ruleFiller);
<InputForm dashboard={form} store={store} speech={speech} filler={filler} />;
```

`filler={null}` turns whole-form filling off and keeps per-field dictation. Groups' fields and counters aren't filled.

### Describing an app by voice

`describeApp(said, draft?)` turns a description into an `AppDraft`: "I want to track my weight in kilos, my mood out of
5, whether I meditated and how long I slept" gives a number in kg, a 1–5 rating, a toggle and a duration. It reads cue
words ("in kilos", "out of 10", "from 1 to 10", "whether", "did I", "how long", "how many", "glasses of", "notes",
"which meal, breakfast, lunch or dinner", "tasting notes: chocolate, fruity or nutty", "the date of"), and works without commas, as recognizers often leave them
out. A thing with no cue ("coffee") becomes a number marked `guessed`; a phrase it can't read is listed in `missed`
rather than turned into a field. A choice list allows more than one pick (`multi`) when that's said: "symptoms, any of
headache, nausea or fatigue", "flavors: …, all that apply". Pass the draft back to refine it: "also water in glasses" adds a field, "no, mood out of
10" replaces one (keeping its metric), "remove meditation" takes one out, and "call it Daily log" or "title Daily log" names the app.
`retypeField` changes a field's type for a preview's type picker, and `draftTemplate(draft)` makes a template from it
(the form, a dashboard charting what can be charted, and a tab each) for the usual template preview. An
`AppDescriber`, `(said, draft?) => Promise<AppDraft>`, is the shape a model describer takes; `ruleDescriber` is the
default. `DESCRIBE_HINTS` are words to give the recognizer.

`describeEdit(doc, kind, said, appFields?)` reads what was said as changes to an existing form or dashboard, for
`applyChanges`: "add a comments field", "also water in glasses", "remove meditation", "rename mood to energy", "make
mood out of 10", "change weight to pounds", "make coffee a count", "make meal multi-select" (or "pick one"), "turn meditation into a checkbox", "add snack to
meal", "move sleep to the top", "move coffee after weight", and on a dashboard "add a chart of weight" or "chart coffee
per week" (from `appFields`, the app's fields). Names are the document's own field titles or keys, compared loosely,
and "it" is the field named last. It returns `{ changes, missed, guessed }`: a phrase naming no field, or more than
one, is in `missed` rather than guessed at, and a field added with no cue ("add stretching") is listed in `guessed`.
`ruleEditDescriber` is the default `EditDescriber`, and `EDIT_HINTS` are its recognizer words.

`applyChanges(doc, kind, changes, appMetrics)` makes a list of `DocChange`s (`add_field`, `update_field`,
`remove_field`, `move_field`, `add_panel`, `remove_panel`, `move_panel`) on a copy of a document, all or nothing,
and says what each did ("Mood: max 5 → 10", "added Water (counter)") for `changeSummary` to join into one line. A
change that can't be made throws a `ChangeError` saying why. A field's key never changes, so renaming keeps its entries.

## Bundled dashboards

`modelform dashboards [dir] [--watch]` writes an `index.ts` that imports every `.json` file in a folder, so
the app can bundle them by name. From `metro.config.js`, `require('@modelform/react-native/dashboards').watchDashboards(dir)`
keeps that file current while Metro runs.

## Validation and schemas

`@modelform/react-native/core` holds everything that doesn't render: the types, validation, layout, transformations, the
datasources and the config loader. It runs in Node too, for example to check configs on a server.

`@modelform/react-native/schema/app.schema.json` (app manifests) and `@modelform/react-native/schema/dashboard.schema.json` (dashboards
and forms) give editors completion and inline checks.

## Releases

From 0.1.1 on, versions are built and staged on npm by this repo's GitHub Actions release workflow, through trusted publishing, so each
one carries npm provenance linking it to the commit it was built from. A maintainer approves each staged version,
with 2FA, before it goes live. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## License

MIT
