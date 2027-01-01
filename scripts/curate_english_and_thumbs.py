#!/usr/bin/env python3
"""
Curates `public/story-data/` to strictly English-only FGO chapters/scripts,
normalizes any Portuguese section titles to English, removes empty arcs (e.g. Arc 3),
and bundles lightweight compressed thumbnails (banners, Servant faces, Terminal BGs)
into `public/thumbs/` so UI imagery loads in 0ms offline with zero 404 delays.
"""

import concurrent.futures
import gzip
import io
import json
import os
import re
import urllib.error
import urllib.request
from pathlib import Path

try:
    from PIL import Image
    HAS_PIL = True
except ImportError:
    HAS_PIL = False

ROOT = Path(__file__).resolve().parent.parent
STORY_DIR = ROOT / "public" / "story-data"
CHUNKS_DIR = STORY_DIR / "chunks"
THUMBS_DIR = ROOT / "public" / "thumbs"

JP_RE = re.compile(r"[\u3040-\u30ff\u4e00-\u9fff]")
USER_AGENT = "FGO-Offline-Reader/0.1.6"

TERMINAL_BGS = {
    "10400": "https://static.atlasacademy.io/NA/Back/back10400.png",
    "10110": "https://static.atlasacademy.io/NA/Back/back10110.png",
    "10310": "https://static.atlasacademy.io/NA/Back/back10310.png",
    "10500": "https://static.atlasacademy.io/NA/Back/back10500.png",
}

PT_REPLACEMENTS = [
    (re.compile(r"\bPrólogo\b", re.IGNORECASE), "Prologue"),
    (re.compile(r"\bEpílogo\b", re.IGNORECASE), "Epilogue"),
    (re.compile(r"\bCapítulo\b", re.IGNORECASE), "Chapter"),
    (re.compile(r"\bSeção\b", re.IGNORECASE), "Section"),
    (re.compile(r"\bParte\b", re.IGNORECASE), "Part"),
    (re.compile(r"\bAto\b", re.IGNORECASE), "Act"),
    (re.compile(r"\bDia\b", re.IGNORECASE), "Day"),
    (re.compile(r"\bInterlúdio\b", re.IGNORECASE), "Interlude"),
    (re.compile(r"\bIntrodução\b", re.IGNORECASE), "Introduction"),
    (re.compile(r"\bConclusão\b", re.IGNORECASE), "Conclusion"),
]


def clean_english_title(title: str) -> str:
    if not title:
        return title
    out = title.strip()
    for pat, repl in PT_REPLACEMENTS:
        out = pat.sub(repl, out)
    return out


def is_japanese_script(text: str) -> bool:
    lines = []
    for l in text.splitlines():
        t = l.strip()
        if not t or t.startswith("//") or t.startswith("＄"):
            continue
        if t.startswith("[") and t.endswith("]") and "[k]" not in t and "[q]" not in t:
            continue
        cleaned = re.sub(r"\[[^\]]*\]", "", t)
        if cleaned:
            lines.append(cleaned)
    body = "".join(lines)
    if not body:
        return True
    jp_chars = len(JP_RE.findall(body))
    return (jp_chars / max(1, len(body))) > 0.15


def normalize_banner_candidates(raw_url: str | None) -> list[str]:
    if not raw_url:
        return []
    url = raw_url
    if url.startswith("/"):
        url = f"https://assets.fatecafe.com{url}"
    cands = []
    if "/JP/Banner/" in url:
        cands.append(url.replace("/JP/Banner/", "/NA/Banner/"))
    cands.append(url)
    if "/NA/" in url:
        cands.append(url.replace("/NA/", "/JP/"))
    # deduplicate preserving order
    out = []
    for u in cands:
        if u not in out:
            out.append(u)
    return out


def download_bytes(url: str, timeout: int = 12) -> bytes | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=timeout) as r:
            if r.status == 200:
                return r.read()
    except Exception:
        return None
    return None


def save_compressed_thumb(data: bytes, out_path: Path, max_size: tuple[int, int] | None = None, quality: int = 80) -> bool:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    if HAS_PIL:
        try:
            img = Image.open(io.BytesIO(data))
            if img.mode in ("RGBA", "LA", "P"):
                bg = Image.new("RGB", img.size, (12, 12, 16))
                if img.mode == "P":
                    img = img.convert("RGBA")
                bg.paste(img, mask=img.split()[-1] if "A" in img.mode else None)
                img = bg
            elif img.mode != "RGB":
                img = img.convert("RGB")
            if max_size:
                img.thumbnail(max_size, Image.Resampling.LANCZOS)
            img.save(out_path, format="JPEG", quality=quality, optimize=True)
            return True
        except Exception:
            pass
    out_path.write_bytes(data)
    return True


def write_gzip_json(path: Path, obj: object) -> int:
    raw = json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    gz = gzip.compress(raw, compresslevel=9)
    path.write_bytes(gz)
    return len(gz)


def main():
    print(f"[curate] PIL available: {HAS_PIL}", flush=True)
    catalog = json.loads(gzip.decompress((STORY_DIR / "catalog.json.gz").read_bytes()).decode("utf-8"))

    # Load all existing chunks
    chunk_data: dict[str, dict] = {}
    for p in CHUNKS_DIR.glob("*.json.gz"):
        chunk_data[p.name] = json.loads(gzip.decompress(p.read_bytes()).decode("utf-8"))

    # 1. Filter to strictly English-only scripts, sections, chapters, and arcs
    kept_chapters = []
    kept_scripts_by_chunk: dict[str, dict] = {}

    for ch in catalog["chapters"]:
        cname = ch["chunk"]
        src_chunk = chunk_data.get(cname, {})
        en_sections = []

        for sec in ch["sections"]:
            en_sids = []
            for sid in sec["scripts"]:
                entry = src_chunk.get(sid)
                if entry and not is_japanese_script(entry["t"]):
                    en_sids.append(sid)
                    kept_scripts_by_chunk.setdefault(cname, {})[sid] = entry
            if en_sids:
                en_sections.append(
                    {
                        **sec,
                        "index": len(en_sections),
                        "name": clean_english_title(sec.get("name", "")),
                        "spotName": clean_english_title(sec.get("spotName", "")),
                        "scripts": en_sids,
                    }
                )

        if not en_sections:
            continue

        # Skip any chapter whose own title is predominantly Japanese
        if len(JP_RE.findall(ch.get("name", ""))) > 2:
            continue

        kept_chapters.append(
            {
                **ch,
                "name": clean_english_title(ch.get("name", "")),
                "longName": clean_english_title(ch.get("longName", "")),
                "label": clean_english_title(ch.get("label", "")),
                "sections": en_sections,
            }
        )

    # Filter arcs to only those with >= 1 English main chapter
    active_arc_ids = {c["arcId"] for c in kept_chapters if c["category"] == "main"}
    kept_arcs = [
        {
            **a,
            "name": clean_english_title(a.get("name", "")),
            "description": clean_english_title(a.get("description", "")),
        }
        for a in catalog["arcs"]
        if a["id"] in active_arc_ids
    ]

    print(
        f"[curate] Kept {len(kept_chapters)} English chapters across {len(kept_arcs)} arcs "
        f"(arcs: {[a['id'] for a in kept_arcs]})",
        flush=True,
    )

    # 2. Download & bundle lightweight thumbnails (Terminal BGs, banners, Servant faces)
    ext = "jpg" if HAS_PIL else "png"
    thumb_jobs = []

    # 4 Terminal backgrounds
    for bg_id, url in TERMINAL_BGS.items():
        out_file = THUMBS_DIR / "bg" / f"{bg_id}.{ext}"
        thumb_jobs.append(("bg", bg_id, [url], out_file, (960, 588), 80))

    # Mash default face
    thumb_jobs.append(
        (
            "face",
            "800100",
            ["https://static.atlasacademy.io/JP/Faces/f_8001000.png"],
            THUMBS_DIR / "faces" / f"800100.{ext}",
            (112, 112),
            80,
        )
    )

    # Chapter banners & Servant faces
    chapter_thumb_map: dict[str, str] = {}
    for ch in kept_chapters:
        cands = normalize_banner_candidates(ch.get("bannerUrl"))
        if not cands:
            continue
        if ch["category"] == "interludes" and ch.get("servantId"):
            rel = f"./thumbs/faces/{ch['servantId']}.{ext}"
            out_file = THUMBS_DIR / "faces" / f"{ch['servantId']}.{ext}"
            thumb_jobs.append(("chapter", ch["id"], cands, out_file, (112, 112), 80))
            chapter_thumb_map[ch["id"]] = rel
        else:
            safe_id = re.sub(r"[^a-zA-Z0-9_-]", "_", ch["id"])
            rel = f"./thumbs/banners/{safe_id}.{ext}"
            out_file = THUMBS_DIR / "banners" / f"{safe_id}.{ext}"
            thumb_jobs.append(("chapter", ch["id"], cands, out_file, (450, 140), 82))
            chapter_thumb_map[ch["id"]] = rel

    ok_chapters = set()

    def run_thumb(job):
        kind, key, cands, out_file, max_sz, qual = job
        if out_file.exists() and out_file.stat().st_size > 200:
            return kind, key, True
        for url in cands:
            data = download_bytes(url)
            if data and len(data) > 200:
                if save_compressed_thumb(data, out_file, max_sz, qual):
                    return kind, key, True
        return kind, key, False

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        results = list(pool.map(run_thumb, thumb_jobs))

    for kind, key, ok in results:
        if kind == "chapter" and ok:
            ok_chapters.add(key)

    print(f"[thumbs] Bundled {sum(1 for _, _, ok in results if ok)}/{len(results)} thumbnails", flush=True)

    # Update chapter bannerUrl to bundled local ./thumbs/... path when available
    for ch in kept_chapters:
        if ch["id"] in ok_chapters:
            ch["bannerUrl"] = chapter_thumb_map[ch["id"]]

    # 3. Rewrite chunks (deleting empty chunks like main-arc3.json.gz)
    for p in list(CHUNKS_DIR.glob("*.json.gz")):
        if p.name not in kept_scripts_by_chunk:
            p.unlink()
            print(f"[chunks] Removed empty JP-only chunk: {p.name}", flush=True)

    chunk_stats = {}
    for cname, payload in sorted(kept_scripts_by_chunk.items()):
        sz = write_gzip_json(CHUNKS_DIR / cname, payload)
        chunk_stats[cname] = {"scripts": len(payload), "bytes": sz}
        print(f"[chunks] {cname}: {len(payload)} scripts ({sz / (1024*1024):.2f} MB)", flush=True)

    new_catalog = {
        "generatedAt": catalog.get("generatedAt"),
        "arcs": kept_arcs,
        "chapters": kept_chapters,
    }
    cat_bytes = write_gzip_json(STORY_DIR / "catalog.json.gz", new_catalog)

    manifest = {
        "generatedAt": new_catalog["generatedAt"],
        "language": "en-US",
        "counts": {
            "mainChapters": sum(1 for c in kept_chapters if c["category"] == "main"),
            "eventChapters": sum(1 for c in kept_chapters if c["category"] == "events"),
            "interludeServants": sum(1 for c in kept_chapters if c["category"] == "interludes"),
            "totalChapters": len(kept_chapters),
            "totalSections": sum(len(c["sections"]) for c in kept_chapters),
            "uniqueScriptsBundled": sum(len(v) for v in kept_scripts_by_chunk.values()),
        },
        "chunks": chunk_stats,
        "catalogBytes": cat_bytes,
    }
    (STORY_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    # Report total thumbs size
    thumb_total = sum(p.stat().st_size for p in THUMBS_DIR.rglob("*") if p.is_file())
    print(f"[done] English-only catalog ({cat_bytes/1024:.1f} KB) + thumbs ({thumb_total/(1024*1024):.2f} MB)", flush=True)


if __name__ == "__main__":
    main()
