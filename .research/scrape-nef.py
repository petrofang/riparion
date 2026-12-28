import csv
import hashlib
import json
import re
import time
import urllib.request
import xml.etree.ElementTree as ET

from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

import trafilatura
from bs4 import BeautifulSoup


BASE_URL = "https://newenglandforests.blogspot.com"
SITEMAP_URL = f"{BASE_URL}/sitemap.xml"

OUTPUT_DIR = Path("ne_forests_corpus")
ARTICLES_DIR = OUTPUT_DIR / "articles"
MANIFEST_PATH = OUTPUT_DIR / "manifest.json"
CSV_PATH = OUTPUT_DIR / "articles.csv"

REQUEST_DELAY = 2
TIMEOUT = 30
MAX_RETRIES = 3

HEADERS = {
    "User-Agent": "NEForestsResearchBot/1.0 (personal research)",
    "Accept": "text/html,application/xml;q=0.9,*/*;q=0.8",
}

SITEMAP_NS = {
    "s": "http://www.sitemaps.org/schemas/sitemap/0.9"
}


def fetch_url(url):
    """Download a URL with retries and polite delays."""

    for attempt in range(MAX_RETRIES):
        try:
            request = urllib.request.Request(
                url,
                headers=HEADERS,
            )

            with urllib.request.urlopen(
                request,
                timeout=TIMEOUT,
            ) as response:
                return response.read().decode(
                    "utf-8",
                    errors="replace",
                )

        except Exception as exc:
            if attempt == MAX_RETRIES - 1:
                raise

            print(f"Retrying {url}: {exc}")
            time.sleep(2 ** attempt)

    raise RuntimeError(f"Unable to fetch {url}")


def discover_articles():
    """Extract article URLs and modification dates."""

    xml = fetch_url(SITEMAP_URL)
    root = ET.fromstring(xml)

    articles = []

    for entry in root.findall("s:url", SITEMAP_NS):
        url = entry.findtext(
            "s:loc",
            default="",
            namespaces=SITEMAP_NS,
        )

        modified = entry.findtext(
            "s:lastmod",
            default="",
            namespaces=SITEMAP_NS,
        )

        path = urlparse(url).path

        if not re.match(
            r"^/\d{4}/\d{2}/[^/]+\.html$",
            path,
        ):
            continue

        articles.append({
            "url": url,
            "last_modified": modified,
        })

    return articles


def extract_article(html, url):
    """Extract readable content and associated metadata."""

    soup = BeautifulSoup(html, "html.parser")

    title_tag = soup.find(
        "meta",
        property="og:title",
    )

    if title_tag:
        title = title_tag.get("content", "")
    elif soup.title:
        title = soup.title.get_text(strip=True)
    else:
        title = urlparse(url).path.split("/")[-1]

    published = ""

    published_tag = soup.find(
        "meta",
        itemprop="datePublished",
    )

    if published_tag:
        published = published_tag.get("content", "")

    if not published:
        match = re.search(
            r"/(\d{4})/(\d{2})/",
            url,
        )
        if match:
            published = (
                f"{match.group(1)}-{match.group(2)}"
            )

    text = trafilatura.extract(
        html,
        url=url,
        include_links=True,
        include_images=False,
        favor_precision=True,
        output_format="markdown",
    )

    if not text:
        raise ValueError(
            "Article body extraction returned no text"
        )

    links = []

    for anchor in soup.find_all("a", href=True):
        href = anchor["href"]

        if href.startswith("http"):
            links.append(href)

    video_links = sorted({
        link
        for link in links
        if (
            "youtube.com" in urlparse(link).netloc
            or "youtu.be" in urlparse(link).netloc
        )
    })

    # Also detect embedded YouTube players.
    for iframe in soup.find_all("iframe", src=True):
        src = iframe["src"]

        if (
            "youtube.com" in src
            or "youtube-nocookie.com" in src
        ):
            video_links.append(src)

    video_links = sorted(set(video_links))

    return {
        "title": title,
        "published": published,
        "text": text.strip(),
        "video_links": video_links,
        "external_links": sorted(set(links)),
    }


def content_hash(text):
    return hashlib.sha256(
        text.encode("utf-8")
    ).hexdigest()


def article_filename(url):
    path = urlparse(url).path.strip("/")

    return (
        path.replace("/", "_")
        .removesuffix(".html")
        + ".md"
    )


def save_article(article, metadata):
    filename = article_filename(metadata["url"])
    filepath = ARTICLES_DIR / filename

    header = {
        "title": article["title"],
        "published": article["published"],
        "source_url": metadata["url"],
        "last_modified": metadata["last_modified"],
        "video_links": article["video_links"],
    }

    markdown = (
        "```json\n"
        + json.dumps(
            header,
            indent=2,
            ensure_ascii=False,
        )
        + "\n```\n\n"
        + f"# {article['title']}\n\n"
        + article["text"]
        + "\n"
    )

    filepath.write_text(
        markdown,
        encoding="utf-8",
    )

    return str(filepath)


def load_manifest():
    if MANIFEST_PATH.exists():
        return json.loads(
            MANIFEST_PATH.read_text(
                encoding="utf-8"
            )
        )

    return {}


def save_manifest(manifest):
    MANIFEST_PATH.write_text(
        json.dumps(
            manifest,
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )


def export_csv(manifest):
    fields = [
        "url",
        "title",
        "published",
        "last_modified",
        "hash",
        "file",
        "status",
    ]

    with CSV_PATH.open(
        "w",
        newline="",
        encoding="utf-8",
    ) as file:
        writer = csv.DictWriter(
            file,
            fieldnames=fields,
            extrasaction="ignore",
        )

        writer.writeheader()
        writer.writerows(manifest.values())


def main():
    ARTICLES_DIR.mkdir(
        parents=True,
        exist_ok=True,
    )

    manifest = load_manifest()
    discovered = discover_articles()

    print(
        f"Discovered {len(discovered)} articles."
    )

    downloaded = 0
    skipped = 0
    failed = 0

    for index, metadata in enumerate(
        discovered,
        start=1,
    ):
        url = metadata["url"]
        previous = manifest.get(url, {})

        if (
            previous.get("status") == "success"
            and previous.get("last_modified")
            == metadata["last_modified"]
            and Path(
                previous.get("file", "")
            ).is_file()
        ):
            skipped += 1
            print(
                f"[{index}/{len(discovered)}] "
                f"SKIP {url}"
            )
            continue

        print(
            f"[{index}/{len(discovered)}] "
            f"FETCH {url}"
        )

        try:
            html = fetch_url(url)
            article = extract_article(
                html,
                url,
            )

            digest = content_hash(
                article["text"]
            )

            filepath = save_article(
                article,
                metadata,
            )

            manifest[url] = {
                "url": url,
                "title": article["title"],
                "published": article["published"],
                "last_modified":
                    metadata["last_modified"],
                "hash": digest,
                "file": filepath,
                "status": "success",
                "video_links":
                    article["video_links"],
                "external_links":
                    article["external_links"],
                "scraped_at":
                    datetime.now(
                        timezone.utc
                    ).isoformat(),
            }

            downloaded += 1

        except Exception as exc:
            failed += 1

            manifest[url] = {
                **previous,
                "url": url,
                "last_modified":
                    metadata["last_modified"],
                "status": "failed",
                "error": str(exc),
            }

            print(f"ERROR: {exc}")

        # Save progress after every article.
        save_manifest(manifest)
        time.sleep(REQUEST_DELAY)

    export_csv(manifest)

    print("\nFinished.")
    print(f"Downloaded: {downloaded}")
    print(f"Skipped:    {skipped}")
    print(f"Failed:     {failed}")
    print(f"Total:      {len(discovered)}")
    print(f"Output:     {OUTPUT_DIR.resolve()}")


if __name__ == "__main__":
    main()