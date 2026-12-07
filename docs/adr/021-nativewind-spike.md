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

## What did not

`react-native-css`'s compiler throws on the design package's stylesheet:

```
Error: failed to deserialize; expected an object-like struct named Specifier, found ()
    at compile (react-native-css/dist/commonjs/compiler/compiler.js:123)
```

Narrowed down:

| input | result |
| --- | --- |
| `:root { --x: #ffffff }` | ok |
| our `css/tokens.css` | ok |
| our `css/tailwind.css` (`@theme`) | **fails** |
| `@theme` → `@theme {` (dropping `inline`) | **fails** |
| the full Tailwind output for `global.css` | **fails** |

So it is not `inline`, and not the import chain. Some construct in the generated
`@theme` stylesheet cannot be deserialised by the lightningcss binding that this
release of `react-native-css` ships against (1.33.0). The value of `tokens.css`
failing to appear in the compiled output is a second, smaller symptom of the same
area.

The bundle building is not evidence that the styles work: the exported bytecode
contained the class names but none of the design package's colour values, which
is why the export was not treated as a pass.

## Consequences

1. **Do not migrate screens yet.** A migration onto a pipeline that throws on the
   stylesheet would produce screens that silently render unstyled.
2. `src/theme.ts` stays the phone's source of truth until this is resolved — it
   is the drift the plan wants to remove, but it is at least correct.
3. The next attempt should bisect the offending construct out of the generated
   `@theme` block rather than retrying the whole stylesheet, and try
   `compile({ inlineVariables: … })`, which exists for exactly this case.

## Why the RC and not NativeWind 4.2.7

Stable NativeWind 4 is Tailwind CSS 3: it needs a `tailwind.config.js` object
built from a second, JS-shaped description of the palette. That trades one drift
(the hand-written theme) for another (two config dialects). The Tailwind v4 line
is a release candidate, and this spike is what "release candidate" costs.
