#!/usr/bin/env python3
"""Inventory-driven, resumable Hugging Face ZeroGPU game-art batch runner."""
from __future__ import annotations

import argparse
import json
import logging
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ART = ROOT / "art-source"
GENERATOR = ART / "openai_image_generator.py"
EXTRACTOR = ART / "extract_asset_inventory.mjs"
OUTPUT = ROOT / "client" / "assets" / "generated"
LOG = logging.getLogger("batch_generate")
KINDS = {"skill_effect", "enemy", "boss", "character", "equipment", "item"}
TEMPLATES = {
    "skill_effect": "skill_effect", "enemy": "enemy", "boss": "enemy",
    "character": "character", "equipment": "equipment", "item": "equipment",
}


def inventory() -> list[dict]:
    result = subprocess.run(
        ["node", "--experimental-default-type=module", str(EXTRACTOR)],
        cwd=ROOT, capture_output=True, text=True, timeout=30,
    )
    if result.returncode:
        raise RuntimeError(f"Could not extract game data: {result.stderr[-1500:]}")
    rows = json.loads(result.stdout)
    if len({row["id"] + ":" + row["kind"] for row in rows}) != len(rows):
        raise RuntimeError("Inventory contains duplicate kind/ID pairs")
    return rows


def read_manifest(path: Path) -> list[dict]:
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise RuntimeError("Existing manifest must remain a JSON array")
    return data


def valid_png(path: Path) -> bool:
    try:
        from PIL import Image
        with Image.open(path) as image:
            image.verify()
        with Image.open(path) as image:
            return image.format == "PNG" and image.width >= 64 and image.height >= 64 and path.stat().st_size >= 1024
    except Exception:
        return False


def prompt_for(row: dict) -> str:
    detail = [row.get("name", row["id"]), row.get("description", "")]
    detail += [f"element: {row['element']}" for _ in [0] if row.get("element")]
    detail += [f"game effect: {row['effect']}" for _ in [0] if row.get("effect")]
    detail += [f"attack: {row['hitType']}; target/range: {row.get('targetType')}/{row.get('rangeType')}" for _ in [0] if row.get("hitType") or row.get("rangeType")]
    detail += [f"visual: {row['size']} silhouette, level {row.get('level', 1)}" for _ in [0] if row.get("size")]
    detail += [f"item type: {row['itemType']}; stats: {row.get('stats', {})}; rarity: {row.get('rarity', 'standard')}" for _ in [0] if row.get("itemType")]
    detail += [f"vfx form: {row['vfx']}" for _ in [0] if row.get("vfx")]
    return "; ".join(str(part) for part in detail if part)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--category", choices=sorted(KINDS))
    parser.add_argument("--id", help="Generate one game-data ID")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--resume", action="store_true", help="Generate pending and failed inventory entries")
    parser.add_argument("--failed-only", action="store_true")
    parser.add_argument("--timeout", type=int, default=240)
    parser.add_argument("--limit", type=int, default=1, help="Maximum requests this run (default: 1)")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", handlers=[logging.StreamHandler(), logging.FileHandler(ART / "batch_generate.log", encoding="utf-8")])
    try:
        all_rows = inventory()
        rows = all_rows
        manifest_path = OUTPUT / "manifest.json"
        manifest = read_manifest(manifest_path)
        by_key = {(entry.get("kind"), entry.get("name")): entry for entry in manifest}
        rows = [r for r in rows if (not args.category or r["kind"] == args.category) and (not args.id or r["id"] == args.id)]
        if args.failed_only:
            rows = [r for r in rows if by_key.get((r["kind"], r["id"]), {}).get("status") == "failed" or by_key.get((r["kind"], r["id"]), {}).get("error")]
        elif args.resume:
            rows = [r for r in rows if not valid_png(OUTPUT / r["kind"] / f"{r['id']}.png")]
        else:
            rows = [r for r in rows if not valid_png(OUTPUT / r["kind"] / f"{r['id']}.png")]
        counts = {}
        for row in rows:
            counts[row["kind"]] = counts.get(row["kind"], 0) + 1
        LOG.info("Game-data inventory: %d records; selected %d (%s); planned ZeroGPU requests=%d", len(all_rows), len(rows), counts, 0 if args.dry_run else min(len(rows), max(1, args.limit)))
        if args.dry_run:
            for row in rows:
                LOG.info("DRY RUN %s/%s: %s", row["kind"], row["id"], prompt_for(row))
            return 0
        if not rows:
            LOG.info("Nothing to generate")
            return 0
        if not os.getenv("HF_TOKEN", "").strip():
            raise RuntimeError("HF_TOKEN is missing; no requests sent")
        for row in rows[:max(1, args.limit)]:
            kind, asset_id = row["kind"], row["id"]
            output = OUTPUT / kind / f"{asset_id}.png"
            prompt = prompt_for(row)
            LOG.info("Generating %s/%s", kind, asset_id)
            started = time.monotonic()
            result = subprocess.run([sys.executable, str(GENERATOR), kind, asset_id, prompt, "--backend", "huggingface", "--output-dir", str(OUTPUT), "--timeout", str(args.timeout)], cwd=ROOT, capture_output=True, text=True, timeout=args.timeout + 60)
            if result.returncode:
                manifest = read_manifest(manifest_path)
                manifest[:] = [e for e in manifest if not (e.get("kind") == kind and e.get("name") == asset_id)]
                manifest.append({"kind": kind, "name": asset_id, "path": output.relative_to(ROOT).as_posix(), "format": "png", "backend": "huggingface", "model": "black-forest-labs/FLUX.1-schnell (ZeroGPU)", "prompt": prompt, "status": "failed", "error": (result.stderr or result.stdout)[-1200:], "created_at": datetime.now(timezone.utc).isoformat()})
                manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                LOG.error("Failed %s/%s: %s", kind, asset_id, (result.stderr or result.stdout)[-800:])
                return 1
            try:
                from PIL import Image
                with Image.open(output) as image:
                    image.verify()
                with Image.open(output) as image:
                    width, height = image.size
                    if width < 64 or height < 64 or output.stat().st_size < 1024:
                        raise ValueError("PNG dimensions or file size below minimum")
            except Exception as exc:
                raise RuntimeError(f"Generated PNG failed validation for {kind}/{asset_id}: {exc}") from exc
            manifest = read_manifest(manifest_path)
            entry = next((e for e in reversed(manifest) if e.get("kind") == kind and e.get("name") == asset_id), {})
            manifest[:] = [e for e in manifest if not (e.get("kind") == kind and e.get("name") == asset_id)]
            entry.update({"kind": kind, "name": asset_id, "path": output.relative_to(ROOT).as_posix(), "format": "png", "backend": "huggingface", "model": "black-forest-labs/FLUX.1-schnell (ZeroGPU)", "prompt": prompt, "status": "success", "width": width, "height": height, "bytes": output.stat().st_size, "created_at": datetime.now(timezone.utc).isoformat()})
            manifest.append(entry)
            manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            LOG.info("Saved and validated %s (%dx%d, %d bytes) in %.1fs", output, width, height, output.stat().st_size, time.monotonic() - started)
        if len(rows) > max(1, args.limit):
            LOG.info("Stopped at --limit; resume with --resume")
        return 0
    except Exception as exc:
        LOG.error("Stopped safely: %s", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
