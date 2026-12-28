# Ask the map

Open **Dev Library → Ask the map** at `/dev/ask-map`. It is a plain map with a box to ask it things. The answer comes
back in words and on the map: a glowing head traces every outline at once, the lines thicken, the fills come up, and
each lettered badge pushes its label out sideways. The letters and colours in the text are the ones on the map; hovering
one lights the other, and pressing one flies there.

`/dev/ask-map?ask=What are all the national parks in Utah?` opens on a question.

## What it answers

| Ask                                                                   | Tool            | Source                                 |
| --------------------------------------------------------------------- | --------------- | -------------------------------------- |
| How far is it from Prince George to Vancouver?                        | `measure_drive` | OSRM, OpenStreetMap                    |
| As the crow flies?                                                    | `straight_line` | arithmetic                             |
| How far would it be if I went through Kamloops vs the original route? | `compare_via`   | OSRM                                   |
| What are all the national parks in BC / Utah?                         | `find_parks`    | CPCAD (Canada), PAD-US (United States) |
| Are there any provincial parks along the way?                         | `find_parks`    | the same, within 3 km of the drive     |
| Show me some places to stay near downtown Prince George               | `find_places`   | OpenStreetMap                          |
| Is there any construction along the way?                              | `read_layer`    | DriveBC, B.C. only                     |
| What are the road conditions near Quesnel? Any wildfires?             | `read_layer`    | DriveBC, BC Wildfire Service           |
| Turn off the construction                                             | `set_layer`     |                                        |

Follow-ups lean on the last answer: "along the way" is the last drive, and "what about Alberta?" repeats the last park
question there. Gas prices, tolls, traffic and weather have no open source wired in, and it says so.

## How it is built

A question becomes a **plan**, one tool call (`Plan` in `src/lib/askMap/types.ts`). `runPlan` (`tools.ts`) reads the
sources and returns an `AskReply`: text whose parts can name an annotation, the annotations, the sources and what the
next question may refer to.

**There is no language model.** `planQuestion` (`intent.ts`) is a set of rules for the shapes of question above, and
returns `none` for the rest. Whatever else can return a `Plan` takes its place: call `run(question, plan)` from
`useAskMap` instead of `ask(question)`. `useAskMapTools` already offers the same tools to an agent in the browser through
WebMCP. The site is static, so a model needs a key the visitor brings or a small server that holds one.

`src/lib/askMap/` has no DOM access (`npm run typecheck:core`). `src/components/ask-map/` is the interface; `AskMap` takes
a centre, a zoom and the example questions, so another page can use it as it is.

- `trace.ts` cuts the outlines and picks which get a head; `traceEffect.ts` draws them on the toolkit's `MapEffects`
  canvas for 1.15 s. The settled shapes are ordinary map layers, mounted see-through from the start so their tiles are
  ready when the outline closes.
- `labels.ts` puts each label right or left of its badge, or hides it until hovered.
- With reduced motion the camera jumps and everything appears settled.

## Limits

- The place search (Nominatim) and the routing server (OSRM) are public demonstration servers with fair-use rules: at
  most one search a second, which `sources.ts` keeps to, and no service guarantee. Heavier use needs a host of its own.
- Place names typed here are sent to those servers. The page says so.
- OSRM's times have no traffic and run long. The distance is the figure to trust.
- A provincial park beside the route may have its entrance elsewhere, and seasonal closures are not read.
