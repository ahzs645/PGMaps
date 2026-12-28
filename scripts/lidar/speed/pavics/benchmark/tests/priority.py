"""Choose the next task inside the existing ready queue, without guessing future tile sizes."""


def next_read(ready, detail, started):
    """Give the oldest download every fourth slot so a small border cannot starve."""
    if started % 4 == 3:
        return ready[0]
    return max(ready, key=lambda key: detail[key]["download_bytes"])


def next_product(todo, pending, decoded, by, detail, started):
    """Only compare products with all their borders, breaking ties in plan order."""
    eligible = (
        key
        for key in todo
        if key in pending and key in decoded and all(n in decoded for n in by[key]["neighbours"])
    )
    if started % 4 == 3:
        return next(eligible, None)
    return max(eligible, key=lambda key: detail[key]["returns"], default=None)
