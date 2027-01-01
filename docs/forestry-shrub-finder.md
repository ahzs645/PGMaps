# Shrub finder

`/dev/forestry/shrub-finder`. BC's forest inventory (VRI) says how much of a polygon is shrub and not where in it. This
page puts the shrub on the ground, on seven real polygons, and scores the rule against the inventory on more.

The idea is TerraTrace's (liam_rex, day 54), which finds chaparral in California. The code here is written from what the
video shows and says; none of theirs was seen.

## The rule

`src/lib/forestry/shrubs/findShrubs.ts`, pure. Each square metre inside the polygon is one of:

1. **Shrub by height**: the laser stands between a floor and a ceiling.
2. **Low but green** (optional): under the floor, and the satellite's NDVI is at or over a threshold.
3. **Filled in** (optional): the tallest low ground, down to 0.25 m, until the total reaches the recorded percentage. It
   puts shrub where it is likeliest; it cannot be scored, because it is told the answer.

| Rule | Floor | Ceiling | Green |
|---|---|---|---|
| Video's | 0.5 m | 5 m | NDVI 0.6 |
| Fitted to BC | 1 m | 5 m, or 3 × the recorded height | not used |

## How well it does

43 VRI shrub polygons near Revelstoke, Golden and Squamish. The even-numbered 25 chose the BC rule, the odd-numbered 18
score it. Every figure is points of the polygon's area against the recorded percentage, on the 18.

| Rule | Typical miss | Lean | Correlation |
|---|---|---|---|
| Fitted to BC | 15.5 | −13.2 | 0.86 |
| Video's, height step only | 17.9 | −9.1 | 0.75 |
| Video's, with the green step | 24.4 | +12.4 | 0.45 |
| Guessing the middle value for all | 23.3 | | |

- **The green step makes it worse here.** At 10 m a herb meadow is as green as a thicket. One Golden polygon is recorded
  at 20% shrub; the laser finds 5% and the green step calls it 84%.
- **Tall shrub needs the higher ceiling.** Revelstoke's slide alder passes 5 m: 70% recorded, 32% under the video's
  ceiling, 76% under the BC one (the page counts the drawn picture's own cells, which can differ by some points).
- **It tells thick from thin, not fine differences.** Within tall shrub alone (5 polygons) or low shrub alone (13), the
  miss is no smaller than guessing that kind's middle value.
- It leans low: shrub under a metre is missed.

The record is not the truth either: an interpreter's estimate from an air photo, some from the 1990s, while the laser and
the satellite saw the ground years later. Eighteen polygons in three valleys is a small test. Do not read a found share
as a survey.

## Data

`scripts/forestry/shrub-examples.py` reads it all again: VRI polygons (DataBC, Open Government Licence – British
Columbia), NRCan's HRDEM 1 m surface less ground (Open Government Licence – Canada) and one summer Sentinel-2 scene per
area (Copernicus). It writes `public/data/forestry-shrubs/plots.json` (each polygon's heights as a histogram, in 0.25 m
steps, for five greenness thresholds) and one picture per example: red the height in 0.1 m (255 no reading), green NDVI
× 250, blue 1 inside. Of 390 polygons read, 335 had laser heights over less than 80% of them and 12 crossed two HRDEM
sheets.

Sentinel-2 scenes from Earth Search may have the −1000 offset taken off already (`earthsearch:boa_offset_applied`): take
it off twice and every NDVI is too high.
