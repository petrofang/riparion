"""Turn the Harvard Forest files into small parameter sets, each traceable to its source.

Usage: python .research/derive_params.py [phenology hemlock_loss stand_mix tipup_geometry]
Writes .research/params/<name>.json. Standard library only. Stops if a data file does not match the
SHA-256 recorded in datasets/manifest.json.
"""
import csv
import hashlib
import io
import json
import subprocess
import sys
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from statistics import mean, median, stdev

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "params"
MANIFEST = json.loads((ROOT / "datasets" / "manifest.json").read_text(encoding="utf-8"))


class Reader:
    """Reads data files and remembers which ones were used."""

    def __init__(self):
        self.sources = []

    def rows(self, name):
        hf_id = name[:5].upper()
        raw = (ROOT / "datasets" / name[:5] / name).read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        if digest != MANIFEST[hf_id]["files"][name]["sha256"]:
            raise SystemExit(f"{name} does not match the recorded SHA-256; run fetch_datasets.py again")
        self.sources.append({"hf_id": hf_id, "file": name, "sha256": digest})
        return list(csv.DictReader(io.StringIO(raw.decode("utf-8", errors="replace"))))


def number(text):
    return None if text in ("", "NA", None) else float(text)


def quantiles(values):
    """10th, 50th and 90th percentiles, interpolated."""
    v = sorted(values)

    def at(q):
        k = (len(v) - 1) * q
        lo = int(k)
        hi = min(lo + 1, len(v) - 1)
        return round(v[lo] + (v[hi] - v[lo]) * (k - lo), 2)

    return {"n": len(v), "p10": at(0.1), "median": at(0.5), "p90": at(0.9)}


def phenology(read):
    names = {}
    for r in read.rows("hf003-01-plant.csv"):
        names.setdefault(r["tree_id"][:4], {"latin": r["latin"].capitalize(), "common": r["common"].lower()})
    measures = {
        "bud_break": ("hf003-06-spring-mean-spp.csv", "bb.doy"),
        "leaves_75pct": ("hf003-06-spring-mean-spp.csv", "l75.doy"),
        "leaf_colour": ("hf003-08-fall-mean-spp.csv", "lc.doy"),
        "leaf_fall": ("hf003-08-fall-mean-spp.csv", "lf.doy"),
    }
    files = {f: read.rows(f) for f in dict.fromkeys(f for f, _ in measures.values())}
    values = {}
    for code in sorted({r["species"] for rows in files.values() for r in rows}):
        entry = dict(names.get(code, {}))
        for key, (file, column) in measures.items():
            years = {r["year"]: number(r[column]) for r in files[file] if r["species"] == code}
            days = [d for d in years.values() if d is not None]
            if len(days) >= 5:
                entry[key] = {"mean_doy": round(mean(days), 1), "sd_days": round(stdev(days), 1), "n_years": len(days)}
        values[code] = entry
    return {
        "method": "Mean and standard deviation across years of the yearly species means. Measures with under 5 years are left out.",
        "caveats": [
            "Harvard Forest, Massachusetts, 335-365 m. Northern New Hampshire and Vermont run later in spring and earlier in autumn.",
            "The sd is between years, not between trees.",
            "Definitions of bud break, 75% leaf size, leaf colour and leaf fall are in the HF003 dataset page and R scripts.",
        ],
        "values": values,
    }


def hemlock_loss(read):
    totals = defaultdict(float)
    plots = defaultdict(set)
    for r in read.rows("hf443-04-tree-comp.csv"):
        key = (r["stratum"].lower(), r["trt"], r["year"])
        plots[key].add(r["plot"])
        group = {"tsca": "hemlock", "betula": "yellow_and_black_birch", "acru": "red_maple"}.get(r["species"])
        if group:
            totals[(*key, group)] += number(r["dens_ha"]) or 0
    values = defaultdict(lambda: defaultdict(dict))
    for key in sorted(plots):
        stratum, treatment, year = key
        if treatment == "hardwood":
            continue
        values[stratum][treatment][year] = {
            g: round(totals[(*key, g)] / 2) for g in ("hemlock", "yellow_and_black_birch", "red_maple")
        }
    return {
        "method": "Stems per hectare, averaged over the two plots of each treatment. A species not listed for a plot and year counts as none.",
        "caveats": [
            "Two plots per treatment. Seedlings were counted on only 0.001 ha per plot.",
            "Yellow and black birch are counted together in the source.",
            "Girdling imitates the adelgid but lacks its very long decline. The adelgid itself was seen in the plots in 2009.",
        ],
        "values": values,
    }


def stand_mix(read):
    names = {}
    for r in read.rows("hf253-02-species-codes.csv"):
        keys = list(r)
        names[r[keys[0]]] = " ".join(v for v in list(r.values())[1:3] if v)
    trees = [
        (r["sp"], number(r["dbh"]))
        for r in read.rows("hf253-04-trees-2014.csv")
        if r["df.status"] == "alive" and number(r["dbh"])
    ]
    area = sum(d * d for _, d in trees if d >= 10)
    poles = sum(d >= 10 for _, d in trees)
    by = defaultdict(list)
    for sp, d in trees:
        by[sp].append(d)
    values = {}
    for sp, d in sorted(by.items(), key=lambda kv: -sum(x * x for x in kv[1])):
        big = [x for x in d if x >= 10]
        values[sp] = {
            "name": names.get(sp, ""),
            "trees_1cm_up": len(d),
            "trees_10cm_up": len(big),
            "share_of_trees_10cm_up": round(len(big) / poles, 4),
            "share_of_basal_area_10cm_up": round(sum(x * x for x in big) / area, 4),
            "dbh_cm": quantiles(d),
            "dbh_cm_max": max(d),
        }
    return {
        "method": "Living trees in the 2014 census. Shares are of trees at least 10 cm across; basal area from the recorded trunk of each tree.",
        "caveats": [
            "One 35 ha plot in Massachusetts, partly swamp and partly old conifer plantation. Not a target for a northern hardwood forest.",
            "Trees with several trunks are represented by the one trunk given in this file.",
        ],
        "values": values,
    }


def tipup_geometry(read):
    rows = read.rows("hf002-05-pit-mound.csv")
    followed = [r for r in rows if r["remeas100"] == "yes"]
    years = ["1990", "2005", "2015", "2025"]
    dims = ["mound_ht", "mound_wdth", "mound_thck", "pit_dpth", "pit_wdth", "pit_thck"]
    first = [r for r in rows if r["year"] == "1990"]
    change = {}
    for dim in dims:
        by = {y: {r["mound_no"]: number(r[dim]) for r in followed if r["year"] == y} for y in years}
        ids = [i for i in by["1990"] if all(by[y].get(i) is not None for y in years)]
        change[dim] = {
            "n_paired": len(ids),
            "median_m": {y: round(median(by[y][i] for i in ids), 2) for y in years},
            "no_value": {y: sum(by[y].get(i) is None for i in by["1990"]) for y in years},
        }
    return {
        "method": "Sizes in metres from every mound measured in 1990, then change in those of the 100 followed mounds measured in all four surveys.",
        "caveats": [
            "Trees were pulled over by a winch in October 1990, on one oak and red maple site in Massachusetts.",
            "Paired medians leave out mounds and pits that had vanished, so they understate the softening.",
            "Four survey years only: 1990, 2005, 2015 and 2025. Sapling counts are too patchy to use.",
        ],
        "values": {"fresh_1990": {d: quantiles([v for v in (number(r[d]) for r in first) if v is not None]) for d in dims}, "change": change},
    }


TARGETS = {"phenology": phenology, "hemlock_loss": hemlock_loss, "stand_mix": stand_mix, "tipup_geometry": tipup_geometry}


def main():
    wanted = sys.argv[1:] or list(TARGETS)
    sha = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    OUT.mkdir(exist_ok=True)
    for name in wanted:
        read = Reader()
        result = TARGETS[name](read)
        doc = {
            "parameter_set": name,
            "version": 1,
            "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "generator": f"derive_params.py@{sha}",
            "sources": read.sources,
            **result,
        }
        (OUT / f"{name}.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"{name}: {len(doc['values'])} entries from {', '.join(s['file'] for s in read.sources)}")


if __name__ == "__main__":
    main()
