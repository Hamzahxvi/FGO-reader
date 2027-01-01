#!/usr/bin/env python3
"""
Resumable, rate-limited FGO story scraper and packager.
Reverse-engineered from https://fatecafe.com/leitor + Atlas Academy static CDN.

Downloads:
  - Main Story (Arc 1, 1.5, 2, 2.5, 3): 42 chapters, 809 sections, ~3,052 scripts
  - Events: 115 events, 2,174 sections, ~4,720 scripts
  - Interludes: 216 servants, 281 interludes, ~1,097 scripts
  - Character figure face-sheet metadata (figures-jp.json)

Packages all story text into compact gzipped JSON chunks in `public/story-data/`
with every file well under GitHub's 50MB limit.
"""

import argparse
import concurrent.futures
import gzip
import json
import os
import random
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / ".scraper_cache"
SCRIPTS_CACHE = CACHE_DIR / "scripts"
OUT_DIR = ROOT / "public" / "story-data"
CHUNKS_DIR = OUT_DIR / "chunks"

CATALOG_URLS = {
    "reader.json": "https://assets.fatecafe.com/data/atlas/reader.json",
    "events.json": "https://fatecafe.com/reader-data/events.json",
    "reader-interludes.json": "https://fatecafe.com/data/atlas/reader-interludes.json",
    "figures-jp.json": "https://fatecafe.com/reader-data/figures-jp.json",
}

USER_AGENT = "FGO-Offline-Reader/0.1 (+https://github.com/Hamzahxvi/FGO-reader)"


def script_prefix(script_id: str) -> str:
    if script_id == "WarEpilogue108":
        return "01/WarEpilogue108"
    if script_id.startswith("94"):
        return f"94/{script_id[:4]}/{script_id}"
    if script_id.startswith("0") or script_id.startswith("9"):
        return f"{script_id[:2]}/{script_id}"
    return f"Common/{script_id}"


def build_atlas_script_url(script_id: str, region: str) -> str:
    if region == "JP" and script_id in {
        "9416540510",
        "9416540520",
        "9416540521",
        "9416540610",
        "9416540611",
    }:
        return f"https://assets.fatecafe.com/data/atlas/reader-scripts/8414/{script_id}.txt"
    return f"https://static.atlasacademy.io/{region}/Script/{script_prefix(script_id)}.txt"


def http_get_bytes(url: str, retries: int = 3, timeout: int = 20) -> tuple[int, bytes]:
    if url.startswith("/"):
        url = f"https://assets.fatecafe.com{url}"
    for attempt in range(retries):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return resp.status, resp.read()
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return 404, b""
            if e.code in (429, 500, 502, 503, 504) and attempt < retries - 1:
                time.sleep((2 ** attempt) + random.uniform(0.5, 1.5))
                continue
            return e.code, b""
        except Exception:
            if attempt < retries - 1:
                time.sleep((2 ** attempt) + random.uniform(0.5, 1.0))
                continue
            return 0, b""
    return 0, b""


def fetch_catalog(name: str, url: str) -> dict:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cached = CACHE_DIR / name
    if cached.exists() and cached.stat().st_size > 100:
        return json.loads(cached.read_text(encoding="utf-8"))
    print(f"[catalog] Fetching {name} from {url}...", flush=True)
    status, data = http_get_bytes(url, retries=4, timeout=30)
    if status != 200 or not data:
        raise RuntimeError(f"Failed to fetch {name} ({url}): HTTP {status}")
    cached.write_bytes(data)
    return json.loads(data.decode("utf-8"))


def fetch_script_cached(
    script_id: str, candidates: list[tuple[str, str]], delay_min: float, delay_max: float
) -> tuple[str, str | None, str | None]:
    """
    Returns (script_id, region, text) or (script_id, None, None) if all candidates failed.
    Checks local cache first; only sleeps when a network request is made.
    """
    for region, _ in candidates:
        p = SCRIPTS_CACHE / f"{region}_{script_id}.txt"
        if p.exists() and p.stat().st_size > 0:
            return script_id, region, p.read_text(encoding="utf-8", errors="replace")

    fail_marker = SCRIPTS_CACHE / f"FAIL_{script_id}.marker"
    if fail_marker.exists():
        return script_id, None, None

    for region, url in candidates:
        time.sleep(random.uniform(delay_min, delay_max))
        status, data = http_get_bytes(url, retries=3, timeout=20)
        if status == 200 and data:
            text = data.decode("utf-8", errors="replace")
            if text.strip():
                p = SCRIPTS_CACHE / f"{region}_{script_id}.txt"
                p.write_text(text, encoding="utf-8")
                return script_id, region, text

    fail_marker.write_text("404", encoding="utf-8")
    return script_id, None, None


def write_gzip_json(path: Path, obj: object) -> int:
    path.parent.mkdir(parents=True, exist_ok=True)
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz_bytes = gzip.compress(raw, compresslevel=9)
    path.write_bytes(gz_bytes)
    return len(gz_bytes)


def main():
    parser = argparse.ArgumentParser(description="Scrape and package FGO story scripts.")
    parser.add_argument("--workers", type=int, default=8, help="Concurrent worker threads (default: 8)")
    parser.add_argument("--delay-min", type=float, default=0.5, help="Min rate-limit delay per worker in seconds")
    parser.add_argument("--delay-max", type=float, default=0.75, help="Max rate-limit delay per worker in seconds")
    parser.add_argument("--retry-failed", action="store_true", help="Clear FAIL markers and retry failed scripts")
    args = parser.parse_args()

    SCRIPTS_CACHE.mkdir(parents=True, exist_ok=True)
    if args.retry_failed:
        for m in SCRIPTS_CACHE.glob("FAIL_*.marker"):
            m.unlink()

    reader_data = fetch_catalog("reader.json", CATALOG_URLS["reader.json"])
    events_data = fetch_catalog("events.json", CATALOG_URLS["events.json"])
    interludes_data = fetch_catalog("reader-interludes.json", CATALOG_URLS["reader-interludes.json"])
    figures_data = fetch_catalog("figures-jp.json", CATALOG_URLS["figures-jp.json"])

    # Collect unique script tasks: script_id -> list of (region, url) candidates
    script_tasks: dict[str, list[tuple[str, str]]] = {}

    def add_task(sid: str, candidates: list[tuple[str, str]]):
        if not sid:
            return
        if sid not in script_tasks:
            script_tasks[sid] = []
        existing = {u for _, u in script_tasks[sid]}
        for reg, url in candidates:
            if url and url not in existing:
                script_tasks[sid].append((reg, url))
                existing.add(url)

    # 1. Main story chapters
    main_chapters = []
    for ch in reader_data.get("chapters", []):
        arc_id = ch.get("arcId", "arc1")
        chunk_name = f"main-{arc_id}.json.gz"
        sections_out = []
        for idx, sec in enumerate(ch.get("sections", [])):
            sids = []
            for sc in sec.get("scripts", []):
                sid = str(sc.get("scriptId", "")).strip()
                if not sid:
                    continue
                sids.append(sid)
                reg = sc.get("scriptRegion") or "NA"
                url = sc.get("scriptUrl") or build_atlas_script_url(sid, reg)
                cands = []
                if reg == "NA":
                    cands.append(("NA", url))
                    cands.append(("JP", build_atlas_script_url(sid, "JP")))
                else:
                    cands.append(("NA", build_atlas_script_url(sid, "NA")))
                    cands.append((reg, url))
                add_task(sid, cands)
            sections_out.append(
                {
                    "index": idx,
                    "questId": sec.get("questId"),
                    "name": sec.get("name") or f"Section {idx + 1}",
                    "spotName": sec.get("spotName") or "",
                    "durationSeconds": sec.get("durationSeconds") or 0,
                    "scripts": sids,
                }
            )
        main_chapters.append(
            {
                "id": ch["id"],
                "category": "main",
                "arcId": arc_id,
                "order": ch.get("order", 0),
                "name": ch.get("sourceName") or ch.get("name"),
                "longName": ch.get("sourceLongName") or ch.get("longName") or ch.get("name"),
                "label": ch.get("sourceChapterLabel") or ch.get("chapterLabel") or "",
                "bannerUrl": ch.get("bannerUrl") or "",
                "chunk": chunk_name,
                "sections": sections_out,
            }
        )

    # 2. Events
    event_chapters = []
    for ev in events_data.get("events", []):
        year = ev.get("year") or 2020
        if year <= 2017:
            ev_group = "events-2015-2017.json.gz"
        elif year <= 2019:
            ev_group = "events-2018-2019.json.gz"
        elif year <= 2021:
            ev_group = "events-2020-2021.json.gz"
        elif year <= 2023:
            ev_group = "events-2022-2023.json.gz"
        else:
            ev_group = "events-2024-plus.json.gz"

        sections_out = []
        for idx, sec in enumerate(ev.get("sections", [])):
            sids = []
            for sc in sec.get("scripts", []):
                sid = str(sc.get("scriptId", "")).strip()
                if not sid:
                    continue
                sids.append(sid)
                cands = []
                if sc.get("englishScriptUrl"):
                    cands.append(("NA", sc["englishScriptUrl"]))
                if sc.get("scriptUrl"):
                    cands.append((sc.get("scriptRegion") or "JP", sc["scriptUrl"]))
                else:
                    cands.append(("NA", build_atlas_script_url(sid, "NA")))
                    cands.append(("JP", build_atlas_script_url(sid, "JP")))
                add_task(sid, cands)
            sections_out.append(
                {
                    "index": idx,
                    "questId": sec.get("questId"),
                    "name": sec.get("name") or f"Section {idx + 1}",
                    "spotName": sec.get("spotName") or "",
                    "durationSeconds": sec.get("durationSeconds") or 0,
                    "scripts": sids,
                }
            )
        if not sections_out:
            continue
        event_chapters.append(
            {
                "id": ev["id"],
                "category": "events",
                "arcId": f"events-{year}",
                "year": year,
                "name": ev.get("sourceName") or ev.get("name"),
                "longName": ev.get("sourceName") or ev.get("name"),
                "label": f"Event · {year}",
                "bannerUrl": ev.get("bannerUrl") or "",
                "chunk": ev_group,
                "sections": sections_out,
            }
        )

    # 3. Interludes (grouped per servant as chapters)
    interlude_chapters = []
    for svt in interludes_data.get("servants", []):
        interludes = svt.get("interludes", [])
        if not interludes:
            continue
        sections_out = []
        for idx, q in enumerate(interludes):
            sids = []
            prefer_na = bool(q.get("na", True))
            for sid_raw in q.get("scripts", []):
                sid = str(sid_raw).strip()
                if not sid:
                    continue
                sids.append(sid)
                if prefer_na:
                    cands = [
                        ("NA", build_atlas_script_url(sid, "NA")),
                        ("JP", build_atlas_script_url(sid, "JP")),
                    ]
                else:
                    cands = [
                        ("JP", build_atlas_script_url(sid, "JP")),
                        ("NA", build_atlas_script_url(sid, "NA")),
                    ]
                add_task(sid, cands)
            sections_out.append(
                {
                    "index": idx,
                    "questId": q.get("questId"),
                    "name": q.get("name") or q.get("jpName") or f"Interlude {idx + 1}",
                    "spotName": f"After {q.get('after', 'Fuyuki')}",
                    "durationSeconds": 0,
                    "scripts": sids,
                }
            )
        interlude_chapters.append(
            {
                "id": f"interlude-{svt['id']}",
                "category": "interludes",
                "arcId": "interludes",
                "servantId": svt["id"],
                "className": svt.get("className", ""),
                "rarity": svt.get("rarity", 0),
                "name": svt.get("name") or svt.get("originalName"),
                "longName": f"{svt.get('name')} — Interludes",
                "label": f"{svt.get('className', '').title()} · {svt.get('rarity', 0)}★",
                "bannerUrl": svt.get("face") or "",
                "chunk": "interludes.json.gz",
                "sections": sections_out,
            }
        )

    total_scripts = len(script_tasks)
    print(
        f"[plan] Main: {len(main_chapters)} chapters | Events: {len(event_chapters)} | "
        f"Interludes: {len(interlude_chapters)} servants | Unique scripts: {total_scripts}",
        flush=True,
    )

    # Download all scripts concurrently with polite per-worker rate limiting
    scripts_content: dict[str, dict] = {}
    failed_scripts: list[str] = []
    lock = threading.Lock()
    done_count = 0
    t0 = time.time()

    def worker(item):
        nonlocal done_count
        sid, cands = item
        sid_out, region, text = fetch_script_cached(sid, cands, args.delay_min, args.delay_max)
        with lock:
            done_count += 1
            if region and text is not None:
                scripts_content[sid_out] = {"r": region, "t": text}
            else:
                failed_scripts.append(sid_out)
            if done_count % 250 == 0 or done_count == total_scripts:
                elapsed = time.time() - t0
                rate = done_count / max(elapsed, 0.1)
                print(
                    f"[progress] {done_count}/{total_scripts} scripts "
                    f"(ok={len(scripts_content)}, fail={len(failed_scripts)}, "
                    f"{rate:.1f}/s, {elapsed:.0f}s elapsed)",
                    flush=True,
                )

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        list(pool.map(worker, script_tasks.items()))

    # Build gzipped chunks
    all_chapters = main_chapters + event_chapters + interlude_chapters
    chunks_map: dict[str, dict[str, dict]] = {}
    for ch in all_chapters:
        cname = ch["chunk"]
        bucket = chunks_map.setdefault(cname, {})
        for sec in ch["sections"]:
            for sid in sec["scripts"]:
                if sid in scripts_content:
                    bucket[sid] = scripts_content[sid]

    CHUNKS_DIR.mkdir(parents=True, exist_ok=True)
    chunk_stats = {}
    for cname, payload in sorted(chunks_map.items()):
        gz_size = write_gzip_json(CHUNKS_DIR / cname, payload)
        chunk_stats[cname] = {"scripts": len(payload), "bytes": gz_size}
        print(
            f"[chunk] {cname}: {len(payload)} scripts, {gz_size / (1024 * 1024):.2f} MB",
            flush=True,
        )
        if gz_size > 45 * 1024 * 1024:
            print(f"[WARNING] {cname} exceeds 45MB!", file=sys.stderr)

    # Package compact catalog
    arcs_meta = [
        {"id": a["id"], "name": a.get("sourceName") or a["name"], "description": a.get("description", "")}
        for a in reader_data.get("arcs", [])
    ]
    catalog = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "arcs": arcs_meta,
        "chapters": all_chapters,
    }
    catalog_bytes = write_gzip_json(OUT_DIR / "catalog.json.gz", catalog)
    print(f"[catalog] catalog.json.gz: {catalog_bytes / 1024:.1f} KB", flush=True)

    # Package compact figure metadata (only fields needed for face slicing)
    figures_compact = {}
    raw_figs = figures_data.get("figures", figures_data) if isinstance(figures_data, dict) else {}
    if isinstance(raw_figs, dict):
        for fid, meta in raw_figs.items():
            if isinstance(meta, dict):
                entry = {}
                for k in ("offsetX", "offsetY", "faceX", "faceY", "faceSize", "faceSizeRect"):
                    if k in meta and meta[k] is not None:
                        entry[k] = meta[k]
                if entry:
                    figures_compact[str(fid)] = entry
    figures_bytes = write_gzip_json(OUT_DIR / "figures.json.gz", figures_compact)
    print(f"[figures] figures.json.gz: {len(figures_compact)} figures, {figures_bytes / 1024:.1f} KB", flush=True)

    # Write manifest
    manifest = {
        "generatedAt": catalog["generatedAt"],
        "counts": {
            "mainChapters": len(main_chapters),
            "eventChapters": len(event_chapters),
            "interludeServants": len(interlude_chapters),
            "totalChapters": len(all_chapters),
            "totalSections": sum(len(c["sections"]) for c in all_chapters),
            "uniqueScriptsRequested": total_scripts,
            "uniqueScriptsDownloaded": len(scripts_content),
            "failedScripts": len(failed_scripts),
        },
        "chunks": chunk_stats,
        "catalogBytes": catalog_bytes,
        "figuresBytes": figures_bytes,
        "failedScriptIds": sorted(failed_scripts),
    }
    (OUT_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"[done] Manifest written to {OUT_DIR / 'manifest.json'}", flush=True)


if __name__ == "__main__":
    main()
