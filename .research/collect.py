"""Collect Riparion research sources listed in sources.csv.

Run from anywhere; paths resolve relative to this file.
Re-runnable: rows with ingestion_status == 'success' are skipped.
"""
import csv
import json
import re
import shutil
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

import trafilatura
import yt_dlp

ROOT = Path(__file__).resolve().parent
CSV_PATH = ROOT / "sources.csv"
SRC = ROOT / "sources"
MANIFEST = ROOT / "manifest.json"
UA = {"User-Agent": "RiparionResearch/1.0 (personal research)"}
DELAY = 2


def slug(text, n=70):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s[:n] or "untitled"


def now():
    return datetime.now(timezone.utc).isoformat()


def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def front_matter(meta):
    return "```json\n" + json.dumps(meta, indent=2, ensure_ascii=False) + "\n```\n\n"


# ---------- captions ----------

TIME_RE = re.compile(r"(\d+):(\d{2}):(\d{2})[.,]\d{3}\s+-->")
TAG_RE = re.compile(r"<[^>]+>")


def captions_to_text(raw, every=30):
    """Turn VTT/SRT into deduplicated text with periodic [mm:ss] markers."""
    out, last_line, last_mark = [], None, -every
    current = 0
    for line in raw.splitlines():
        line = line.strip()
        m = TIME_RE.match(line)
        if m:
            h, mi, s = map(int, m.groups())
            current = h * 3600 + mi * 60 + s
            continue
        if (not line or line == "WEBVTT" or line.isdigit()
                or line.startswith(("Kind:", "Language:", "NOTE"))):
            continue
        line = TAG_RE.sub("", line).strip()
        if not line or line == last_line:
            continue  # auto-captions repeat lines heavily
        if current - last_mark >= every:
            out.append(f"\n[{current // 60:02d}:{current % 60:02d}] ")
            last_mark = current
        out.append(line + " ")
        last_line = line
    return "".join(out).strip()


# ---------- handlers ----------

def do_page(row, folder):
    html = fetch(row["url"]).decode("utf-8", errors="replace")
    text = trafilatura.extract(html, url=row["url"], include_links=True,
                               favor_precision=True, output_format="markdown")
    if not text:
        raise ValueError("no extractable text")
    d = SRC / folder
    d.mkdir(parents=True, exist_ok=True)
    path = d / f"{slug(row['creator'])}_{slug(row['title'])}.md"
    meta = {k: row[k] for k in ("creator", "title", "url", "riparion_topics", "source_type")}
    meta["retrieved_at"] = now()
    path.write_text(front_matter(meta) + f"# {row['title']}\n\n{text}\n", encoding="utf-8")
    return [str(path.relative_to(ROOT))]


def do_youtube(row):
    base = SRC / "video" / slug(row["creator"])
    base.mkdir(parents=True, exist_ok=True)
    opts = {
        "skip_download": True,
        "writesubtitles": True,
        "writeautomaticsub": True,
        "subtitleslangs": ["en", "en-US", "en-orig"],
        "subtitlesformat": "vtt",
        "outtmpl": str(base / "%(id)s" / "%(id)s.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
        "ignoreerrors": True,
        "sleep_interval_subtitles": 2,
    }
    with yt_dlp.YoutubeDL(opts) as ydl:
        info = ydl.extract_info(row["url"], download=True)
    if not info:
        raise ValueError("yt-dlp returned nothing")
    entries = [e for e in (info.get("entries") or [info]) if e]
    files = []
    for e in entries:
        vdir = base / e["id"]
        vdir.mkdir(parents=True, exist_ok=True)
        meta = {
            "creator": row["creator"],
            "title": e.get("title"),
            "channel": e.get("channel") or e.get("uploader"),
            "upload_date": e.get("upload_date"),
            "duration_s": e.get("duration"),
            "url": e.get("webpage_url"),
            "catalog_entry": row["title"],
            "riparion_topics": row["riparion_topics"],
            "retrieved_at": now(),
        }
        (vdir / "metadata.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False),
                                             encoding="utf-8")
        vtts = sorted(vdir.glob("*.vtt"))
        if vtts:
            text = captions_to_text(vtts[0].read_text(encoding="utf-8", errors="replace"))
            meta["caption_source"] = vtts[0].name
            md = vdir / "transcript.md"
            md.write_text(front_matter(meta) + f"# {meta['title']}\n\n{text}\n", encoding="utf-8")
            files.append(str(md.relative_to(ROOT)))
        else:
            files.append(str((vdir / "metadata.json").relative_to(ROOT)) + " (no captions)")
    return files


def do_archive(row):
    item = urlparse(row["url"]).path.rstrip("/").split("/")[-1]
    meta = json.loads(fetch(f"https://archive.org/metadata/{item}"))
    d = SRC / "video" / slug(row["creator"]) / slug(item)
    d.mkdir(parents=True, exist_ok=True)
    (d / "metadata.json").write_text(json.dumps(meta.get("metadata", {}), indent=2,
                                                ensure_ascii=False), encoding="utf-8")
    files = []
    for f in meta.get("files", []):
        name = f.get("name", "")
        if name.lower().endswith((".srt", ".vtt")):
            raw = fetch(f"https://archive.org/download/{item}/{name}")
            (d / Path(name).name).write_bytes(raw)
            text = captions_to_text(raw.decode("utf-8", errors="replace"))
            md = d / f"transcript_{slug(Path(name).stem)}.md"
            header = {"creator": row["creator"], "title": row["title"], "url": row["url"],
                      "caption_source": name, "retrieved_at": now()}
            md.write_text(front_matter(header) + f"# {row['title']}\n\n{text}\n", encoding="utf-8")
            files.append(str(md.relative_to(ROOT)))
            time.sleep(DELAY)
    if not files:
        raise ValueError("no subtitle files in item")
    return files


def route(row):
    t, host = row["source_type"].lower(), urlparse(row["url"]).netloc
    if t == "book preview":
        return "manual", []
    if t == "video" and ("youtube.com" in host or "youtu.be" in host):
        return "success", do_youtube(row)
    if t == "video" and "archive.org" in host:
        return "success", do_archive(row)
    if t == "article":
        return "success", do_page(row, "articles")
    return "success", do_page(row, "catalogs")


def main():
    rows = list(csv.DictReader(CSV_PATH.open(encoding="utf-8")))
    fields = list(rows[0].keys())
    shutil.copy(CSV_PATH, ROOT / "sources.bak.csv")
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}

    for i, row in enumerate(rows, 1):
        label = f"[{i}/{len(rows)}] {row['creator']} - {row['title']}"
        if row.get("ingestion_status") == "success":
            print(f"{label}: SKIP")
            continue
        try:
            status, files = route(row)
            row["ingestion_status"] = status
            manifest[row["url"]] = {**row, "files": files, "updated_at": now()}
            print(f"{label}: {status.upper()} ({len(files)} file(s))")
        except Exception as exc:
            row["ingestion_status"] = "failed"
            manifest[row["url"]] = {**row, "error": str(exc), "updated_at": now()}
            print(f"{label}: FAILED - {exc}")

        # Save progress after every row
        MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
        with CSV_PATH.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(rows)
        time.sleep(DELAY)

    counts = {}
    for r in rows:
        counts[r["ingestion_status"]] = counts.get(r["ingestion_status"], 0) + 1
    print("\nDone:", counts)


if __name__ == "__main__":
    main()