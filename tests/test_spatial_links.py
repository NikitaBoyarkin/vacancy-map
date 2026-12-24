"""Гейт пространственного графа `data/spatial_links.py` (City2Graph 1.2.1).

Проверяет воспроизводимость расчёта против снимка, границы дистанций и
уникальность пар, а также присутствие обоих слоёв в GeoPackage. Запуск:
`python3 -m unittest tests.test_spatial_links`.
"""

from __future__ import annotations

import json
import sqlite3
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "data" / "spatial_links.py"
ASSET = ROOT / "public" / "assets" / "spatial-links.json"
GPKG = ROOT / "data" / "spatial-links.gpkg"
SNAPSHOT = ROOT / "public" / "assets" / "vacancies.json"


class SpatialLinks(unittest.TestCase):
    @unittest.skipUnless(
        ASSET.exists(), "нет spatial-links.json — сначала data/spatial_links.py"
    )
    def test_committed_asset_matches_city2graph_recomputation(self) -> None:
        result = subprocess.run(
            [
                "uv",
                "run",
                "--with",
                "city2graph==1.2.1",
                "python",
                str(SCRIPT),
                "--check",
            ],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("spatial-links: OK", result.stdout)

    def test_asset_provenance_and_bounds(self) -> None:
        payload = json.loads(ASSET.read_text(encoding="utf-8"))
        snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
        self.assertEqual(payload["snapshot"], snapshot["generated"])
        self.assertEqual(payload["nodes"], len(snapshot["vacancies"]))
        self.assertIn("city2graph 1.2.1", payload["library"])
        self.assertIn("AEQD", payload["crs"])
        self.assertIn("fixed_radius_graph", payload["relation"])
        self.assertEqual(payload["radius_m"], 1500)
        self.assertEqual(payload["min_distance_m"], 20)
        stats = payload["stats"]
        self.assertEqual(stats["cities_validated"], stats["cities"])
        self.assertEqual(stats["gdf_to_nx_checks"], stats["cities"])
        self.assertGreater(
            stats["unit_disc_pairs_within_radius"], len(payload["edges"])
        )
        self.assertGreater(stats["zero_distance_pairs_excluded"], 0)
        self.assertGreaterEqual(stats["min_degree"], 1)
        self.assertLessEqual(stats["max_distance_m"], 1500)

        ids = {row[0] for row in snapshot["vacancies"]}
        pairs = set()
        degree: dict[int, int] = {}
        for a, b, meters in payload["edges"]:
            self.assertLess(a, b)
            self.assertIn(a, ids)
            self.assertIn(b, ids)
            self.assertNotIn((a, b), pairs)
            pairs.add((a, b))
            self.assertGreaterEqual(meters, 20)
            self.assertLessEqual(meters, 1500)
            degree[a] = degree.get(a, 0) + 1
            degree[b] = degree.get(b, 0) + 1
        self.assertEqual(stats["linked_nodes"], len(degree))
        self.assertEqual(payload["edges"], sorted(payload["edges"]))

    @unittest.skipUnless(GPKG.exists(), "нет data/spatial-links.gpkg")
    def test_geopackage_has_nodes_and_edges(self) -> None:
        con = sqlite3.connect(GPKG)
        try:
            layers = {
                row[0] for row in con.execute("SELECT table_name FROM gpkg_contents")
            }
        finally:
            con.close()
        self.assertTrue({"nodes", "nearby_edges"} <= layers)


if __name__ == "__main__":
    unittest.main()
