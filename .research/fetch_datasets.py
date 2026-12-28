"""Download Harvard Forest datasets directly from harvardforest.fas.harvard.edu.

File URLs follow /data/p{NN}/hf{NNN}/{filename}, where NN = HF number // 10.
File names are discovered from each dataset's showData page.
Re-runnable: files already present with a recorded SHA-256 are skipped.
"""
import csv
import hashlib
import json
import re
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
LIST_PATH = ROOT / "datasets.csv"
OUT = ROOT / "datasets"
MANIFEST = OUT / "manifest.json"

HOSTS = ["https://harvardforest.fas.harvard.edu", "https://harvardforest1.fas.harvard.edu"]
HEADERS = {
    "User-Agent": ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/131.0 Safari/537.36"),
    "Accept": "text/html,application/xhtml+xml,text/csv,*/*;q=0.8",
    "Accept-Language": "en-US,en;q=0.9",
}
DELAY = 1.5
FILE_RE = r"hf{n:03d}-\d{{2}}-[A-Za-z0-9._-]+?\.(?:csv|txt|zip|xml|r|R)\b"


def now():
    return datetime.now(timezone.utc).isoformat()


def open_url(url, retries=3):
    req = urllib.request.Request(url, headers=HEADERS)
    for attempt in range(retries):
        try:
            return urllib.request.urlopen(req, timeout=180)
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == retries - 1:
                raise
        except urllib.error.URLError:
            if attempt == retries - 1:
                raise
        time.sleep(2 ** (attempt + 1))


def first_working(paths):
    """Try each host for a path; return (response, url)."""
    last = None
    for host in HOSTS:
        for path in paths:
            url = host + path
            try:
                return open_url(url), url
            except urllib.error.HTTPError as e:
                last = e
    raise last


def dataset_page(n):
    paths = [f"/exist/apps/datasets/showData.html?id=HF{n:03d}",
             f"/exist/apps/datasets/showData.html?id=hf{n:03d}"]
    r, url = first_working(paths)
    with r:
        return r.read().decode("utf-8", errors="replace"), url


def download(n, fname, dest):
    path = f"/data/p{n // 10:02d}/hf{n:03d}/{fname}"
    r, url = first_working([path])
    sha = hashlib.sha256()
    tmp = dest / (fname + ".part")
    with r, tmp.open("wb") as f:
        while chunk := r.read(1 << 20):
            sha.update(chunk)
            f.write(chunk)
    final = dest / fname
    tmp.replace(final)
    return final, sha.hexdigest(), url


def main():
    OUT.mkdir(exist_ok=True)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}
    rows = list(csv.DictReader(LIST_PATH.open(encoding="utf-8")))

    for row in rows:
        hf = row["hf_id"].strip().upper()
        n = int(hf.removeprefix("HF"))
        pattern = row["include"].strip()
        rx = None if pattern in ("", "*") else re.compile(pattern, re.I)
        dest = OUT / hf.lower()
        dest.mkdir(exist_ok=True)

        try:
            html, page_url = dataset_page(n)
            (dest / "dataset_page.html").write_text(html, encoding="utf-8")
            title = re.search(r"<title>(.*?)</title>", html, re.S)
            title = re.sub(r"\s+", " ", title.group(1)).strip() if title else hf

            names = sorted(set(re.findall(FILE_RE.format(n=n), html)))
            if not names:
                raise ValueError("no data file names found on dataset page")

            entry = manifest.get(hf, {})
            files = entry.get("files", {})
            print(f"\n{hf}: {title}  ({len(names)} files listed)")

            for fname in names:
                if rx and not rx.search(fname):
                    print(f"  skip (filter)  {fname}")
                    continue
                if fname in files and (dest / fname).is_file():
                    print(f"  skip (have)    {fname}")
                    continue
                try:
                    path, digest, url = download(n, fname, dest)
                    files[fname] = {"url": url, "sha256": digest,
                                    "bytes": path.stat().st_size, "retrieved_at": now()}
                    print(f"  OK             {fname} ({path.stat().st_size / 1e6:.1f} MB)")
                except Exception as exc:
                    print(f"  FAILED         {fname}: {exc}")
                time.sleep(DELAY)

            manifest[hf] = {"title": title, "page": page_url,
                            "riparion_use": row.get("riparion_use", ""),
                            "include": pattern or "*", "files": files,
                            "status": "success" if files else "empty",
                            "updated_at": now()}
        except Exception as exc:
            print(f"\n{hf}: FAILED - {exc}")
            manifest[hf] = {**manifest.get(hf, {}), "status": "failed",
                            "error": str(exc), "updated_at": now()}

        MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")

    ok = sum(1 for v in manifest.values() if v.get("status") == "success")
    print(f"\nDone: {ok}/{len(rows)} packages. Output: {OUT}")


if __name__ == "__main__":
    main()