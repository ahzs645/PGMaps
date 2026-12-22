"""Species groups for the City's tree inventory."""

SPECIES = {"White Spruce": "white spruce", "Colorado Blue Spruce": "blue spruce"}
GENUS = {
    "Abies": "fir",
    "Pinus": "pine",
    "Pseudotsuga": "Douglas-fir",
    "Larix": "larch",
    "Betula": "birch",
    "Populus": "aspen/poplar",
    "Fraxinus": "ash",
    "Ulmus": "elm",
    "Acer": "maple",
}
CONIFERS = ("white spruce", "blue spruce", "fir", "pine", "Douglas-fir")  # larch drops its needles: left out


def group(a):
    if a["CommonName"] in SPECIES:
        return SPECIES[a["CommonName"]]
    if a["GenusName"] in GENUS:
        return GENUS[a["GenusName"]]
    return "other broadleaf" if a["Type"] == "Deciduous" else None


def old_enough(a, age=15):
    """Planted before 2012 and at least `age` years old, where the inventory says."""
    return (a["YearPlanted"] or 0) < 2012 and (a["TreeAge"] or 99) >= age
