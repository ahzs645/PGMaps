# `point-table`

Use `src/maps/project-explorer/features/PointTableFeature.tsx` with measured
points supplied by `iea-hubs-v1`.

```json
{ "type": "point-table", "title": "Hub capacity", "groupLabel": "Market", "limit": 15 }
```

Use an integer page size from 1 to 100. Sorting keeps unknown values last.
Selecting a name focuses its location and closes the phone sheet. All matching
rows are exported in sort order, including rows outside the visible page.
Verify empty results, nulls, coincident points, filters, sorting and exports.
