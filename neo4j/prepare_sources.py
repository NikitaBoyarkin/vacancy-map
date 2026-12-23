#!/usr/bin/env python3
"""Prepare flat JSON sources + graph specs for loading vacancy-map into Neo4j.

Inputs (read-only, no network, no credentials):
  - graphify-out/graph.json        : code knowledge graph (nodes/links/hyperedges)
  - src/content/vacancies/*.md     : vacancy snapshot notes (frontmatter)

Outputs under neo4j/ (this script's directory):
  - sources/code_nodes.json, sources/code_links_<rel>.json,
    sources/hyperedges.json, sources/hyperedge_members.json
  - sources/vacancies.json, sources/roles.json, sources/cities.json,
    sources/companies.json, sources/similar_to.json
  - graph-spec.json (code graph), mini-graph-spec.json (market graph + mini-graphs)

Relation selection for SIMILAR_TO reproduces `pickNeighbours` from
`src/lib/mini-graph.ts`: passes city(city+role) -> role -> company, pool order,
limit 4, no self, no duplicates.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(__file__).resolve().parent
SRC = OUT / "sources"
IDENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
MINI_LIMIT = 4

NODE_COLS = [
    "id",
    "label",
    "norm_label",
    "file_type",
    "source_file",
    "source_location",
    "community",
    "_origin",
]
LINK_COLS = [
    "src",
    "dst",
    "relation",
    "weight",
    "confidence",
    "confidence_score",
    "source_file",
    "source_location",
]
HYPER_COLS = [
    "id",
    "label",
    "relation",
    "confidence",
    "confidence_score",
    "source_file",
]
VACANCY_COLS = [
    "id",
    "title",
    "company",
    "city",
    "role",
    "grade",
    "experience",
    "workplace",
    "salaryFrom",
    "salaryTo",
    "mid",
    "currency",
    "gross",
    "published",
    "snapshot",
    "url",
    "lat",
    "lng",
]


def dump(name: str, rows: list[dict]) -> None:
    SRC.mkdir(parents=True, exist_ok=True)
    (SRC / name).write_text(
        json.dumps(rows, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )


def prepare_code_graph() -> dict:
    data = json.loads((ROOT / "graphify-out/graph.json").read_text(encoding="utf-8"))
    nodes = [
        {c: n.get(c) for c in NODE_COLS if n.get(c) is not None} for n in data["nodes"]
    ]
    ids = {n["id"] for n in nodes}
    dump("code_nodes.json", nodes)

    links = [
        {
            "src": l["source"],
            "dst": l["target"],
            **{c: l[c] for c in LINK_COLS[2:] if l.get(c) is not None},
        }
        for l in data["links"]
        if l["source"] in ids and l["target"] in ids
    ]
    by_rel: dict[str, list[dict]] = {}
    for l in links:
        by_rel.setdefault(l["relation"], []).append(l)
    for rel, rows in sorted(by_rel.items()):
        dump(f"code_links_{rel}.json", rows)

    hyperedges = [
        {c: h.get(c) for c in HYPER_COLS if h.get(c) is not None}
        for h in data["hyperedges"]
    ]
    dump("hyperedges.json", hyperedges)

    members = []
    for h in data["hyperedges"]:
        for order, node_id in enumerate(h["nodes"]):
            if node_id in ids:
                members.append(
                    {
                        "hyperedge_id": h["id"],
                        "node_id": node_id,
                        "ord": order,
                        "hyperedge_relation": h["relation"],
                    }
                )
    dump("hyperedge_members.json", members)

    edge_specs = [
        {
            "type": rel.upper(),
            "source": f"sources/code_links_{rel}.json",
            "from": {"label": "CodeNode", "key": "id", "column": "src"},
            "to": {"label": "CodeNode", "key": "id", "column": "dst"},
            "properties": LINK_COLS[2:],
        }
        for rel in sorted(by_rel)
    ]
    edge_specs.append(
        {
            "type": "HAS_MEMBER",
            "source": "sources/hyperedge_members.json",
            "from": {"label": "Hyperedge", "key": "id", "column": "hyperedge_id"},
            "to": {"label": "CodeNode", "key": "id", "column": "node_id"},
            "properties": ["ord", "hyperedge_relation"],
        }
    )
    spec = {
        "name": "vacancy-map code graph (graphify-out/graph.json)",
        "nodes": [
            {
                "label": "CodeNode",
                "key": "id",
                "properties": NODE_COLS,
                "source": "sources/code_nodes.json",
            },
            {
                "label": "Hyperedge",
                "key": "id",
                "properties": HYPER_COLS,
                "source": "sources/hyperedges.json",
            },
        ],
        "edges": edge_specs,
    }
    (OUT / "graph-spec.json").write_text(
        json.dumps(spec, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return {
        "nodes": len(nodes),
        "links": len(links),
        "hyperedges": len(hyperedges),
        "members": len(members),
        "rels": sorted(by_rel),
    }


def frontmatter(path: Path) -> dict:
    text = path.read_text(encoding="utf-8")
    match = re.match(r"\A---\s*\n(.*?)\n---\s*\n", text, re.S)
    if not match:
        raise ValueError(f"no frontmatter: {path}")
    return yaml.safe_load(match.group(1))


def prepare_market_graph() -> dict:
    vacancies = []
    for path in sorted((ROOT / "src/content/vacancies").glob("[0-9]*.md")):
        fm = frontmatter(path)
        vacancies.append({c: fm.get(c) for c in VACANCY_COLS if fm.get(c) is not None})
    vacancies.sort(key=lambda r: r["id"])
    dump("vacancies.json", vacancies)

    unique = lambda key: sorted(
        {r[key] for r in vacancies if isinstance(r.get(key), str) and r[key].strip()}
    )
    dump("roles.json", [{"name": v} for v in unique("role")])
    dump("cities.json", [{"name": v} for v in unique("city")])
    dump("companies.json", [{"name": v} for v in unique("company")])

    # pickNeighbours from src/lib/mini-graph.ts
    passes = [
        ("city", lambda s, r: r["city"] == s["city"] and r["role"] == s["role"]),
        ("role", lambda s, r: r["role"] == s["role"]),
        (
            "company",
            lambda s, r: (
                bool(s.get("company", "").strip())
                and r.get("company", "").strip() == s["company"].strip()
            ),
        ),
    ]
    similar = []
    for seed in vacancies:
        taken = {str(seed["id"])}
        rank = 0
        for reason, match in passes:
            for row in vacancies:
                if rank >= MINI_LIMIT:
                    break
                key = str(row["id"])
                if key in taken or not match(seed, row):
                    continue
                taken.add(key)
                similar.append(
                    {
                        "src": seed["id"],
                        "dst": row["id"],
                        "reason": reason,
                        "rank": rank,
                    }
                )
                rank += 1
    dump("similar_to.json", similar)
    at_company = [
        {"src": r["id"], "company": r["company"]}
        for r in vacancies
        if r.get("company", "").strip()
    ]
    dump("at_company.json", at_company)

    spec = {
        "name": "vacancy-map market graph and mini-graphs (src/content/vacancies)",
        "nodes": [
            {
                "label": "Vacancy",
                "key": "id",
                "properties": VACANCY_COLS,
                "source": "sources/vacancies.json",
            },
            {
                "label": "Role",
                "key": "name",
                "properties": ["name"],
                "source": "sources/roles.json",
            },
            {
                "label": "City",
                "key": "name",
                "properties": ["name"],
                "source": "sources/cities.json",
            },
            {
                "label": "Company",
                "key": "name",
                "properties": ["name"],
                "source": "sources/companies.json",
            },
        ],
        "edges": [
            {
                "type": "HAS_ROLE",
                "source": "sources/vacancies.json",
                "from": {"label": "Vacancy", "key": "id", "column": "id"},
                "to": {"label": "Role", "key": "name", "column": "role"},
                "properties": [],
            },
            {
                "type": "IN_CITY",
                "source": "sources/vacancies.json",
                "from": {"label": "Vacancy", "key": "id", "column": "id"},
                "to": {"label": "City", "key": "name", "column": "city"},
                "properties": [],
            },
            {
                "type": "AT_COMPANY",
                "source": "sources/at_company.json",
                "from": {"label": "Vacancy", "key": "id", "column": "src"},
                "to": {"label": "Company", "key": "name", "column": "company"},
                "properties": [],
            },
            {
                "type": "SIMILAR_TO",
                "source": "sources/similar_to.json",
                "from": {"label": "Vacancy", "key": "id", "column": "src"},
                "to": {"label": "Vacancy", "key": "id", "column": "dst"},
                "properties": ["reason", "rank"],
            },
            {
                "type": "RELATED_TO",
                "source": "sources/related_to.json",
                "from": {"label": "Vacancy", "key": "id", "column": "src"},
                "to": {"label": "Vacancy", "key": "id", "column": "dst"},
                "properties": ["reason", "rank"],
            },
        ],
    }
    (OUT / "mini-graph-spec.json").write_text(
        json.dumps(spec, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    return {
        "vacancies": len(vacancies),
        "roles": len(unique("role")),
        "cities": len(unique("city")),
        "companies": len(unique("company")),
        "similar": len(similar),
        "reasons": dict(Counter(s["reason"] for s in similar)),
    }


def main() -> None:
    for spec in (OUT / "graph-spec.json", OUT / "mini-graph-spec.json"):
        if spec.exists():
            doc = json.loads(spec.read_text(encoding="utf-8"))
            for n in doc["nodes"]:
                assert IDENT.fullmatch(n["label"]) and IDENT.fullmatch(n["key"])
                for c in n["properties"]:
                    assert IDENT.fullmatch(c), c
            for e in doc["edges"]:
                assert IDENT.fullmatch(e["type"])
                for side in ("from", "to"):
                    assert IDENT.fullmatch(e[side]["label"]) and IDENT.fullmatch(
                        e[side]["key"]
                    )
                    assert IDENT.fullmatch(e[side]["column"])
                for c in e.get("properties", []):
                    assert IDENT.fullmatch(c), c
    print("code graph:", prepare_code_graph())
    print("mini graphs:", prepare_market_graph())


if __name__ == "__main__":
    main()
