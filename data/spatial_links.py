#!/usr/bin/env python3
"""Spatial proximity graph of vacancies for the `Связи` layer on `/`.

City2Graph 1.2.1; upstream reference: skills/city2graph/references/proximity.md.
Relation: per-city k=2 nearest neighbours (knn_graph) intersected with a
1500 m Euclidean radius (fixed_radius_graph), both in local AEQD metres.
Pairs closer than 20 m (identical or near-identical geocodes) are excluded:
they carry no reliable distance signal. Straight-line distance on geocoded points, not street or walking time.

Citation: Sato, Pietrostefani, Mahabir & Arribas-Bel (2026), Computers,
Environment and Urban Systems, 130, 102492, DOI 10.1016/j.compenvurbsys.2026.102492.
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
from pathlib import Path

import city2graph as c2g
import geopandas as gpd
import networkx as nx
from pyproj import CRS
from shapely.geometry import LineString, Point

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOT = ROOT / "public" / "assets" / "vacancies.json"
OUT_JSON = ROOT / "public" / "assets" / "spatial-links.json"
OUT_GPKG = ROOT / "data" / "spatial-links.gpkg"
RADIUS_M = 1500
K = 2
MIN_DISTANCE_M = 20


def build(snapshot: dict) -> dict:
    cities = snapshot["cities"]
    by_city: dict[int, list[tuple[int, float, float]]] = {}
    for row in snapshot["vacancies"]:
        lat, lng = row[3], row[4]
        if (
            lat is None
            or lng is None
            or not (math.isfinite(lat) and math.isfinite(lng))
        ):
            continue
        by_city.setdefault(int(row[2]), []).append(
            (int(row[0]), float(lat), float(lng))
        )

    pairs: dict[tuple[int, int], float] = {}
    node_rows: list[dict] = []
    all_edges = []
    zero_distance = 0
    radius_pairs = 0
    components = 0
    validated = 0
    gdf_to_nx_checked = 0

    for city_idx, points in sorted(by_city.items()):
        city_name, clat, clng = cities[city_idx][:3]
        crs = CRS.from_proj4(
            f"+proj=aeqd +lat_0={clat} +lon_0={clng} +datum=WGS84 +units=m +type=crs"
        )
        nodes = (
            gpd.GeoDataFrame(
                {"id": [p[0] for p in points], "city": [city_name] * len(points)},
                geometry=[Point(p[2], p[1]) for p in points],
                crs="EPSG:4326",
            )
            .to_crs(crs)
            .set_index("id")
        )
        nodes_metric = nodes.copy()
        nodes_ll = nodes.to_crs("EPSG:4326")
        for row in nodes_ll.itertuples():
            node_rows.append(
                {"id": int(row.Index), "city": row.city, "geometry": row.geometry}
            )

        _, knn = c2g.knn_graph(nodes_metric, k=K, distance_metric="euclidean")
        _, radius = c2g.fixed_radius_graph(
            nodes_metric, radius=RADIUS_M, distance_metric="euclidean"
        )
        radius_pairs += len(radius)
        # Zero-length edges come from identical geocodes; drop before validate_gdf.
        radius = radius[radius.geometry.is_valid & ~radius.geometry.is_empty]
        _, _, is_hetero = c2g.validate_gdf(nodes_metric, radius)
        if is_hetero:
            raise ValueError(f"unexpected heterogeneous graph for {city_name}")
        validated += 1
        graph = c2g.gdf_to_nx(nodes_metric, radius, multigraph=True)
        components += nx.number_connected_components(graph)
        gdf_to_nx_checked += 1

        knn_pairs = {}
        for (a, b), row in knn.iterrows():
            w = float(row["weight"])
            if w < MIN_DISTANCE_M:
                zero_distance += 1
                continue
            key = (int(min(a, b)), int(max(a, b)))
            knn_pairs[key] = min(knn_pairs.get(key, w), w)

        radius_keys = {(int(min(a, b)), int(max(a, b))) for a, b in radius.index}
        for (a, b), w in sorted(knn_pairs.items()):
            if (a, b) not in radius_keys:
                continue
            pairs[(a, b)] = w
            all_edges.append({"source_id": a, "target_id": b, "distance_m": w})

    by_id = {
        int(row[0]): (float(row[4]), float(row[3])) for row in snapshot["vacancies"]
    }
    edges_list = []
    edge_geoms = []
    for (a, b), w in sorted(pairs.items()):
        if a not in by_id or b not in by_id:
            raise ValueError(f"unknown vacancy id in edge ({a}, {b})")
        if not math.isfinite(w) or not (MIN_DISTANCE_M <= w <= RADIUS_M):
            raise ValueError(f"edge ({a}, {b}) outside distance bounds: {w}")
        edges_list.append([a, b, int(round(w))])
        edge_geoms.append(
            {
                "source_id": a,
                "target_id": b,
                "distance_m": int(round(w)),
                "geometry": LineString(
                    [(by_id[a][0], by_id[a][1]), (by_id[b][0], by_id[b][1])]
                ),
            }
        )

    nodes_gdf = (
        gpd.GeoDataFrame(node_rows, crs="EPSG:4326").set_index("id").sort_index()
    )
    edges_gdf = gpd.GeoDataFrame(edge_geoms, crs="EPSG:4326")
    if OUT_GPKG.exists():
        OUT_GPKG.unlink()
    nodes_gdf.to_file(OUT_GPKG, layer="nodes", driver="GPKG")
    edges_gdf.to_file(OUT_GPKG, layer="nearby_edges", driver="GPKG")

    lengths = list(pairs.values())
    degree: dict[int, int] = {}
    for a, b in pairs:
        degree[a] = degree.get(a, 0) + 1
        degree[b] = degree.get(b, 0) + 1
    stats = {
        "cities": len(by_city),
        "cities_validated": validated,
        "connected_components": components,
        "unit_disc_pairs_within_radius": radius_pairs,
        "zero_distance_pairs_excluded": zero_distance,
        "linked_nodes": len(degree),
        "median_distance_m": round(statistics.median(lengths)) if lengths else 0,
        "p90_distance_m": round(sorted(lengths)[int(0.9 * (len(lengths) - 1))])
        if lengths
        else 0,
        "max_distance_m": round(max(lengths)) if lengths else 0,
        "min_degree": min(degree.values()) if degree else 0,
        "max_degree": max(degree.values()) if degree else 0,
        "gdf_to_nx_checks": gdf_to_nx_checked,
    }
    return {
        "source": "public/assets/vacancies.json",
        "snapshot": snapshot["generated"],
        "library": "city2graph 1.2.1",
        "crs": "local AEQD per city (metres), EPSG:4326 for export",
        "relation": f"knn_graph(k={K}) ∩ fixed_radius_graph(radius={RADIUS_M}, euclidean)",
        "radius_m": RADIUS_M,
        "k": K,
        "min_distance_m": MIN_DISTANCE_M,
        "nodes": len(snapshot["vacancies"]),
        "edges": edges_list,
        "stats": stats,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--check", action="store_true", help="verify committed JSON against snapshot"
    )
    args = parser.parse_args()
    payload = build(json.loads(SNAPSHOT.read_text(encoding="utf-8")))
    body = f"{json.dumps(payload, ensure_ascii=False, sort_keys=True)}\n"
    if args.check:
        if not OUT_JSON.exists() or OUT_JSON.read_text(encoding="utf-8") != body:
            raise SystemExit("spatial-links.json drifted — rerun data/spatial_links.py")
        print(f"spatial-links: OK ({len(payload['edges'])} edges)")
        return
    OUT_JSON.write_text(body, encoding="utf-8")
    print(f"spatial-links: {len(payload['edges'])} edges, stats={payload['stats']}")


if __name__ == "__main__":
    main()
