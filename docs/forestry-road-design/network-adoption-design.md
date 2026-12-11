# Design: adopting a whole network

Status: design, not built. Written on 9 December 2026 as step 1 of **Connected road
networks** in [the follow-up list](design-intent-and-networks-follow-up-2026-11-20.md). When
it is built, describe the feature in [network planning](network-planning.md), move its rules
into `docs/agent-rules/forestry-road-design.md`, and delete this file.

## The problem in one example

A planner run finds a trunk from the existing road to a fork, then two spurs to two
landings. Today **Adopt** takes one projected path at a time (`networkPathAlignment`,
`roads/workspace.ts`). Adopting both spurs gives two roads that each start at the existing
road, so both contain the trunk. Their quantities, costs and the package totals
(`packageSummary.ts` sums roads) count the trunk twice. A path that runs new, then
existing, then new again is refused. The search knew which edges each path shared, but the
worker removes the graph before it returns (`summarizeRoadsResult`, `roads/stages.ts`), so
the page cannot recover the sharing afterwards.

## What changes

1. The worker describes the network's shape while it still holds the graph: physical
   edges, junctions, terminals, and which paths use which edge.
2. A pure function turns that shape into an **adoption plan**: one road per new physical
   edge, each stationed outward from the end nearer the existing road. It states the roads
   and points it would add and whether the project can hold them.
3. The page commits the plan in one `update`, so it is one undo step, or commits nothing.
4. The project records which network and edge each adopted road came from, and the
   junctions between them. A project holding these records is written as
   `pgmaps-road-project-v2`, so an older build refuses the file rather than dropping the
   records.

Sharing is kept by construction: the trunk is one road, so every sum over roads (quantities,
costs, the package's totals) counts it once. Nothing in `packageSummary.ts` has to change for
step 1.

## The worker's network description

New, in `roads/networkShape.ts`. It is PGMaps' own code, not adapted from LandSciTech roads,
and says so in its header beside the folder's `NOTICE.md`. It is free of DOM and network
access and is called by `network.worker.ts` before `summarizeRoadsResult`.

```ts
interface NetworkShape {
  version: 1
  /** Cells where an edge ends: degree other than 2 in the union of paths, a landing, a seed boundary. */
  nodes: { cell: number; kind: 'junction' | 'landing' | 'existing-road' | 'end' }[]
  edges: NetworkEdge[]
}
interface NetworkEdge {
  /** Stable for the same result: a hash of the cell sequence read from its lower end cell. */
  id: string
  cells: number[] // first and last are nodes, every other cell has degree 2
  kind: 'new' | 'existing'
  /** The first stage that built it; an existing edge has none. */
  stage?: number
  pathIds: string[] // every projected path that travels over it
  lengthM: number // from graph.lengths, so the shape adds up to the result's figures
}
```

To build it:

- Take the union of every path's cells as an undirected graph. Two consecutive cells form an
  edge. An edge is **existing** when both cells are seed road and neither the step's graph
  edge nor any later stage built it (`constructedEdges`).
- Nodes are cells whose degree in the union is not 2, landing cells, and cells where
  existing road meets new road. Walk from each node along degree-2 cells to the next node.
  Each walk is one physical edge, and its kind does not change along it.
- A ring with no node gets one at its lowest cell number.

These checks hold the shape to the result:

- The sum of `lengthM` over new edges equals `result.newLengthM`.
- The sum over existing edges equals `result.reusedLengthM`.
- Each path's cells are the concatenation of its edges' cells.

`networkShape.test.ts` runs all three on every LandSciTech example in `roads/examples.ts`
and on the acceptance cases below. A shape that fails a check is not offered for adoption
(the result keeps single-path **Adopt**), and the dialog says why.

Size: at the 250,000-cell limit a path set's union is at most a few thousand cells, so the
shape is small. It travels in the summary as `RoadsResultSummary.shape`, and the graph is
still dropped.

## The adoption plan

New, in `roads/adoptNetwork.ts`, free of DOM and network access:

```ts
function planNetworkAdoption(
  prepared: PreparedNetworkScenario,
  result: RoadsResultSummary,
  template: RoadTemplate,
  room: { roads: number; points: number }, // what the project can still take
  choose?: { stages?: number[]; edgeIds?: string[] },
): NetworkAdoptionPlan | NetworkAdoptionRefusal
```

- **One road per new physical edge.** Existing edges are never made into roads. A new edge
  that meets existing road at both ends is still one road. This replaces the refusal
  "Split those branches before designing their construction quantities".
- **Merge through plain joins.** Two new edges joined at a node where nothing else meets,
  the landing is not there and the stage does not change are one road. This keeps a long
  spur from being cut at every planning-grid vertex.
- **Stationing.** A breadth-first walk from the seed cells over the union gives each node a
  depth. Each road runs from its shallower end to its deeper end, so 0+000 is the junction
  nearer the existing road and a landing is at the far end. This is the rule
  `networkPathAlignment` already applies to one branch.
- **Points.** These keep the existing rules: collinear thinning, radius 0 at every corner,
  no vertical design, the template copied in. The plan counts points after thinning.
- **Room.** If the roads or points the plan adds exceed `room`, the function returns a
  refusal that names the limit, the figures on both sides and the smallest choice that
  would fit (for example the first stage alone). It returns no plan. The project's limits
  stay as they are (`MAX_ALIGNMENTS` 20, `MAX_POINTS` 2,000, `project.ts`). Raise them only
  after measuring, as the follow-up list says.
- **Names.** `<METHOD> network · stage <n> · edge <k>`, with *trunk* in place of *edge
  <k>* where two or more paths use the edge. Names are labels only: nothing reads them.

```ts
interface NetworkAdoptionPlan {
  network: ProjectNetwork // the record below
  alignments: Alignment[] // in stationing order, each with `network` set
  adds: { roads: number; points: number; newLengthM: number }
  leftAsExisting: { lengthM: number; edges: number }
}
```

The dialog shows `adds` and `leftAsExisting` before **Adopt network**. The page commits
with the call that exists today, `update(() => parseProject(withAddedAlignments(project,
plan.alignments)))`, plus the network record. It is one update, so one undo step. If
`parseProject` throws, nothing is committed and the error is shown. Single-path **Adopt**
stays for one branch.

## What the project records

```ts
// on Alignment
network?: { networkId: string; edgeId: string; stage?: number }

// on RoadProject
networks?: ProjectNetwork[]
interface ProjectNetwork {
  id: string
  name: string
  method: RoadsMethod
  adoptedAt: string // ISO date
  junctions: {
    id: string
    coordinate: Coordinate
    /** Each road meeting here, by which end; a road's interior is not a junction in step 1. */
    roads: { roadId: string; end: 'start' | 'end' }[]
    /** Set where the junction is on existing road that is not a project road. */
    onExistingRoad?: true
  }[]
}
```

- The parser checks that every `roadId` names a road. A junction left with fewer than two
  roads (after a road is deleted) is kept and shown as broken, never dropped.
- Deleting a road keeps the network record and the junctions it was in, so a later step can
  rejoin them. Editing a road's line does not move a junction in step 1. A junction whose
  road end has moved more than `NETWORK_JUNCTION_TOLERANCE_M` from it is reported in the
  dialog and in Review as *Junction moved*. It is not repaired.
- These records are drawing and accounting only. No calculation reads them in step 1.
  Junction levels that follow the other road are step 4 and live on the vertical control
  (`VerticalControl.followsRoad`), not here.

**File version.** `parseProject` builds the project from the fields it knows, so a v1
reader would drop `networks` and `Alignment.network` without a word. A project with neither
is written as `pgmaps-road-project-v1`, byte for byte as today. A project with either is
written as `pgmaps-road-project-v2`, which an older build refuses ("Use a
pgmaps-road-project-v1 project file."). The v2 reader accepts v1 unchanged. `project.test.ts`
round-trip tests pin both.

## Junction overlap, for now

Two roads meeting at a junction each build their own sections to their ends, so the pad
where they meet is counted in both. With one road per edge this overlap is roughly one
formation width per junction, not a duplicated trunk. Step 1 states it in the dialog and in
the package's assumptions ("junction overlaps not deducted: N junctions"). Step 5 deducts
it against original ground.

## Tests

| Case                                     | Test                                                                         |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| Trunk with two spurs                     | 3 roads; trunk length counted once; `adds.newLengthM === result.newLengthM`  |
| Existing road inside a found path        | 2 roads, existing stretch in `leftAsExisting`, no refusal                    |
| Two siblings from one start              | One junction with both roads' `start` ends                                   |
| Lines crossing with no shared cell       | No junction between them                                                     |
| Plain join between two stages            | Kept as two roads (stage changes)                                            |
| Plain join within a stage                | One road                                                                     |
| Over the road or point limit             | Refusal naming the limit; project unchanged                                  |
| Adopt, then Undo                         | One step back to the project before adoption                                 |
| Save and reopen (v2)                     | Ids, junctions and `network` on each road unchanged                          |
| v2 file in a v1 reader                   | Refused, not read                                                            |
| Project without networks                 | Written as v1, byte for byte as before                                       |
| Every `roads/examples.ts` example        | Shape's lengths equal the result's; each path is its edges' concatenation    |

`tests/e2e/forestry-road-network.spec.ts` gains one run: plan the trunk-and-spurs example,
adopt the network, check the road count and the package summary's total length, then undo.

## Not in step 1

- Junctions in a road's interior (a spur leaving mid-trunk joins at the trunk's node, and
  the trunk is split there by the plan, so step 1 does not need them).
- Junction levels, curve fitting across the network, and network defaults (step 4).
- Junction overlap deduction, shared pits, one bridge charged once (step 5).
- Raising the project's road and point limits.
