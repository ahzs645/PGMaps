# Published figures redrawn in PGMaps

These small tables describe positions in two open-access papers. They carry the original authors’ [CC BY 4.0 licence](https://creativecommons.org/licenses/by/4.0/). They are suitable for checking a redraw. Request the researchers’ original observations before running new statistical analyses.

From the PGMaps repository, use a new destination directory.

```sh
npm run publication:studies -- --out my-figures --print
```

This creates three independent SVG drawings, vector PDFs, PNGs and caption files. Omit `--print` to skip Chromium. The optional `--data` directory supplies the geospatial examples described in the [publication guide](../../../publication-maps.md). Keep the caption and attribution with every figure. Each redraw uses substitute type.

## Urban heat islands in China

Chang Cao, Xuhui Lee, Shoudong Liu, Natalie Schultz, Wei Xiao, Mi Zhang and Lei Zhao (2016). [Urban heat islands in China enhanced by haze pollution](https://doi.org/10.1038/ncomms12509), *Nature Communications* 7, 12509, Figure 1b–c. © The Authors 2016, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

![PGMaps redraw of two nighttime urban heat panels for 39 cities, adapted from Cao et al.](../../../assets/publication-maps/cao.svg)

- `cao-figure1bc.csv` records 39 digitized marker centres in each panel of the publisher’s vector PDF. Plot positions were calibrated against the ticks and frames. The vertical measurement is nighttime surface urban heat island intensity in kelvin. The horizontal measurement is log₁₀(population) in b and the urban–rural difference in aerosol optical depth in c.
- `implied_population` is inferred from the plot. A row index denotes local drawing order. Do not use it as a city identifier or join key. The three marker colours denote population classes.
- `cao-figure1bc.json` contains the panel geometry, axes and line endpoints. The rendered annotations preserve the printed numbers. `statistics.json` reports separate fits to the digitized dots. Rounding in the published plot can make these results differ.
- The source PDF has SHA-256 `21513ff92fb951ee5c53f075bb1e095583436d2a509fb72055b0db5ca70de6fc`.

## Air temperature near canals

M. D. Tomkins, H. McDonald, J. J. Huck and J. Tippett (2026). [A national-scale assessment of the impact of canals on urban temperatures](https://doi.org/10.1038/s41467-026-75731-0), *Nature Communications* 17, 7849, Figure 4. © The Authors 2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

![Weekly daytime and nighttime temperature changes, with frequency plots, adapted from Tomkins et al.](../../../assets/publication-maps/tomkins.svg)

- `tomkins-figure4-weekly.csv` describes 51 positions in each of two modelled series for 2022. The lines compare locations near canals in Great Britain and Ireland with an equivalent asphalt surface. Dates are interpolated plot positions. The medians and both ribbons were digitized independently. Small differences between drawn boundaries and values recomputed from the quartiles can occur.
- `tomkins-figure4-day-histogram.csv` and `tomkins-figure4-night-histogram.csv` encode contiguous runs of equal width. The paper has no numbered horizontal frequency ticks. Widths are graphical measurements and do not yield absolute sample counts.
- `tomkins-figure4-events.csv` records the dates cited in the original caption and the positions of the Roman numerals. PGMaps keeps these specific annotations confined to the paper reproduction.
- The source PDF has SHA-256 `a04c4f2832c393837a4b0731cd13eca184d07aa431ed77b95ba7249dd2f29d4c`.

## Landslide susceptibility in Zhouqu County

Dai, Li, Lu and Zhang (2023). [Remote Sensing 15, 596](https://doi.org/10.3390/rs15030596), Figure 9. © The Authors 2023, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

![Redrawn four-class area inset from Dai et al.](../../../assets/publication-maps/dai.svg)

The stand-alone inset in `scripts/publication/plots.ts` uses the published shares of 57.55%, 17.25%, 10.37% and 14.83%. PGMaps constructs a perspective projection of four labelled sectors. The optional county example replaces the paper’s susceptibility data with SRTM elevation and computes new percentages from the polygons. The original landslide study data are available from the corresponding author on reasonable request.
