# 021 — NativeWind and the design tokens: the spike result

**Status:** blocked on the compiler; the token source is not the problem.

**Question.** The redesign plan wants the three surfaces to draw from one token
source. On web that is done: `localreel-design` emits `css/tokens.css` and a
`@theme` mapping, `localreel-web` vendors both. Can the phone do the same — import
those same two files through NativeWind — instead of keeping a hand-written
`src/theme.ts` that has already drifted (`paper` vs `daylight`, different light
values, its own accent table)?

**Answer as of this spike: not yet.** Measured, not assumed.

## What was tried

Expo 57 / React Native 0.86.3 / React 19.2.3, in this repository:

```
nativewind      5.0.0-rc.2     (the Tailwind v4 line)
tailwindcss     4.3.5
react-native-css 4.0.0-rc.1
react-native-reanimated 4.5.1  (Expo-pinned; 4.8.x demands RN 0.87–0.89)
```

`global.css` imported `tailwindcss`, the design package's `fonts.css`,
`tokens.css` and `tailwind.css`; `metro.config.js` wrapped the config with
`withNativewind`; `index.ts` imported the stylesheet.

## What worked

- the dependency set installs cleanly once Reanimated is taken from Expo's
  SDK-compatible pin rather than `latest`;
- `npx expo export --platform android` bundles: 3 827 modules, 6.5 MB Hermes
  bytecode;
- Tailwind compiles the design stylesheet correctly — its output carries the
  token values (`--media-stage: #050506` is present).

## What did not work

`react-native-css`'s compiler is the blocker, in two distinct ways. Both were
bisected down to a single construct each.

### 1. Arbitrary-value classes with parentheses

```
.bg-\[color\:var\(--media-stage\)\] { background-color: var(--media-stage) }
→ Error: failed to deserialize; expected an object-like struct named Specifier, found ()
```

| selector | result |
| --- | --- |
| `.x { … }` | ok |
| `@layer base { .x { … } }` | ok |
| `*`, `::before`, `::backdrop`, `::file-selector-button` | ok |
| `:where(.a, .b)` | ok |
| `.a\:b` (escaped colon) | ok |
| `.bg-\[color\:var\(--media-stage\)\]` | **fails** |

Named utilities are fine: `.bg-background { background-color: var(--bg) }`
compiles to `{"backgroundColor": "#0a0a0b"}`.

This matters because the web app leans on arbitrary values heavily
(`bg-[color:var(--bg)]`, `[background:radial-gradient(…)]`). A native stylesheet
has to be written in named utilities only, which means the design package has to
name every value a screen needs.

### 2. Variables do not survive, and asking for them crashes

The compiler inlines `:root` variables by default — `.bg-background` becomes a
literal `#0a0a0b`, not `var(--bg)`. That is a build-time-fixed theme:
`cinema`/`daylight` and four accents could not be switched at runtime.

The documented escape hatch for exactly this is `inlineVariables`:

```
compile(css, { inlineVariables: false })        → same deserialize error
compile(css, { inlineVariables: { exclude: ['--bg'] } }) → same deserialize error
```

So on `react-native-css@4.0.0-rc.1` there is no path to runtime theming through
CSS variables. `react-native-css` has no 4.x beyond this rc (`latest` is 3.0.7,
which is the NativeWind 4 line).

### What the earlier note got wrong

The first pass of this spike used `bg-bg` and `bg-media-stage` — class names that
do not exist (the generated mapping produces `bg-background`, `text-foreground`).
That produced a false negative about the pipeline as a whole. The corrected run
above separates the parts that work from the parts that do not.

A bundle that builds is still not evidence that styles work: the exported
bytecode held the class names but none of the design package's colour values,
which is why the export was never treated as a pass.


## Consequences

1. **Do not migrate screens onto the utility pipeline yet.** Two of the three
   things the app needs (arbitrary values, runtime theming) do not work on this
   compiler release.
2. `src/theme.ts` stays the phone's source of truth — it is the drift this ADR
   argues against, but it is at least correct.
3. The token source is not implicated. `localreel-design` already emits
   `native/tokens.ts` with `themes` and `accents`; the cheapest way to remove the
   drift is to have `src/theme.ts` **derive from that file** instead of
   re-declaring colours, and treat utility classes as a later, optional layer.
   That needs two colours the design sources do not yet carry (`overlay`,
   `white`), which the phone uses for text over posters.
4. Revisit the utility layer when `react-native-css` publishes a 4.x that keeps
   variables. The spike is cheap to re-run: the bisect in `.tmp/nw-bisect*.cjs`
   is four commands' worth of work.


## Why the RC and not NativeWind 4.2.7

Stable NativeWind 4 is Tailwind CSS 3: it needs a `tailwind.config.js` object
built from a second, JS-shaped description of the palette. That trades one drift
(the hand-written theme) for another (two config dialects). The Tailwind v4 line
is a release candidate, and this spike is what "release candidate" costs.
