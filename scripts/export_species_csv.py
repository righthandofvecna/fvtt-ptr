#!/usr/bin/env python3
"""Export species JSON files from packs/_source/species to a CSV file."""

import csv
import json
from pathlib import Path
import sys

SPECIES_DIR = Path("packs/_source/species")
DEFAULT_OUTPUT = Path("species.csv")

STATS = [
    ("HP", "hp"),
    ("Atk", "atk"),
    ("Def", "def"),
    ("SpAtk", "spatk"),
    ("SpDef", "spdef"),
    ("Spd", "spd"),
]

CAPABILITIES = [
    ("Overland", "overland"),
    ("Sky", "sky"),
    ("Swim", "swim"),
    ("Levitate", "levitate"),
    ("Burrow", "burrow"),
    ("High Jump", "highJump"),
    ("Long Jump", "longJump"),
    ("Power", "power"),
    ("Teleporter", "teleporter"),
]

SKILLS = [
    ("Acrobatics", "acrobatics"),
    ("Athletics", "athletics"),
    ("Charm", "charm"),
    ("Combat", "combat"),
    ("Command", "command"),
    ("Focus", "focus"),
    ("General Ed", "generalEd"),
    ("Guile", "guile"),
    ("Intimidate", "intimidate"),
    ("Intuition", "intuition"),
    ("Medicine Ed", "medicineEd"),
    ("Occult Ed", "occultEd"),
    ("Perception", "perception"),
    ("Pokemon Ed", "pokemonEd"),
    ("Stealth", "stealth"),
    ("Survival", "survival"),
    ("Tech Ed", "techEd"),
]


def format_skill(skill: dict | None) -> str:
    if not skill:
        return ""
    value = skill.get("value", 0)
    modifier = skill.get("modifier", 0)
    if modifier:
        return f"{value}d6{modifier:+d}"
    return f"{value}d6"


def main() -> None:
    output_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_OUTPUT
    files = sorted(p for p in SPECIES_DIR.rglob("*.json") if p.name != "_folder.json")

    header = (
        ["Species"]
        + [label for label, _ in STATS]
        + ["Height", "Weight"]
        + [label for label, _ in CAPABILITIES]
        + [label for label, _ in SKILLS]
    )

    with output_path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(header)

        for path in files:
            data = json.loads(path.read_text(encoding="utf-8"))
            system = data.get("system", {})
            stats = system.get("stats", {})
            size = system.get("size", {})
            capabilities = system.get("capabilities", {})
            skills = system.get("skills", {})

            row = (
                [data.get("name", path.stem)]
                + [stats.get(key, "") for _, key in STATS]
                + [size.get("height", ""), size.get("weight", "")]
                + [capabilities.get(key, 0) for _, key in CAPABILITIES]
                + [format_skill(skills.get(key)) for _, key in SKILLS]
            )
            writer.writerow(row)

    print(f"Wrote {len(files)} species to {output_path}")


if __name__ == "__main__":
    main()
