"""Build data/report.json from report.yaml + assets/.

Scans every <agency>/<slug>/story.md referenced by report.yaml, validates
images and alt text, and writes a single JSON manifest for js/app.js to
render. Never touches or deletes anything under assets/ — unplaced story
folders and unused images are left alone and simply reported as warnings
(and surfaced in Draft Mode via the JSON output).

Usage:
    py scripts/build_content.py            # build once
    py scripts/build_content.py --watch    # rebuild on change (stdlib polling)

Requires: pyyaml (pip install pyyaml)
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
REPORT_YAML = ROOT / "report.yaml"
OUT_PATH = ROOT / "data" / "report.json"

IMG_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}
FRONTMATTER_RE = re.compile(r"^---\n(.*?)\n---\n\n?(.*)$", re.DOTALL)
WORD_COUNT_RE = re.compile(r"(?m)^[ \t]*\*\(Word count:[^)]*\)\*[ \t]*\n?")

VALID_LAYOUTS = {"auto", "text-only", "split", "split-reverse", "gallery", "filmstrip"}
VALID_BUTTON_STYLES = {"primary", "green"}
VALID_IFRAME_ASPECTS = {"16/9", "4/3"}


class BuildError(Exception):
    pass


def clean_body(body: str, title: str) -> str:
    """Strip a duplicate leading H1 and trailing word-count lines.

    Only touches the in-memory copy used for data/report.json — never
    rewrites the source story.md file.
    """
    lines = body.split("\n")
    if lines and lines[0].strip().startswith("#"):
        h1_text = lines[0].lstrip("#").strip()
        if h1_text.lower() == title.strip().lower():
            lines = lines[1:]
            if lines and lines[0].strip() == "":
                lines = lines[1:]
            body = "\n".join(lines)

    body = WORD_COUNT_RE.sub("", body)
    return body.strip("\n")


def parse_buttons(raw_buttons, agency: str, slug: str, warnings: list[str]) -> list[dict]:
    out = []
    for b in raw_buttons or []:
        label, url = b.get("label"), b.get("url")
        if not label or not url:
            warnings.append(f"{agency}/{slug}: button entry missing label/url: {b}")
            continue
        style = b.get("style", "primary")
        if style not in VALID_BUTTON_STYLES:
            warnings.append(f"{agency}/{slug}: button '{label}' has invalid style '{style}', defaulting to 'primary'")
            style = "primary"
        out.append({"label": label, "url": url, "style": style})
    return out


def parse_iframe(raw_iframe, agency: str, slug: str, warnings: list[str]) -> dict | None:
    if not raw_iframe:
        return None
    url = raw_iframe.get("url")
    if not url:
        warnings.append(f"{agency}/{slug}: iframe block is missing a url, ignoring")
        return None
    aspect = raw_iframe.get("aspect", "16/9")
    if aspect not in VALID_IFRAME_ASPECTS:
        warnings.append(f"{agency}/{slug}: iframe aspect '{aspect}' not in {VALID_IFRAME_ASPECTS}, defaulting to '16/9'")
        aspect = "16/9"
    return {
        "url": url,
        "title": raw_iframe.get("title", ""),
        "aspect": aspect,
    }


def load_story(agency: str, slug: str, warnings: list[str]) -> dict | None:
    story_path = ASSETS / agency / slug / "story.md"
    if not story_path.is_file():
        warnings.append(f"Story referenced in report.yaml not found on disk: {agency}/{slug} (expected {story_path})")
        return None

    raw = story_path.read_text(encoding="utf-8")
    m = FRONTMATTER_RE.match(raw)
    if not m:
        warnings.append(f"{agency}/{slug}: story.md is missing valid '---' frontmatter, skipping")
        return None

    try:
        frontmatter = yaml.safe_load(m.group(1)) or {}
    except yaml.YAMLError as exc:
        warnings.append(f"{agency}/{slug}: could not parse frontmatter YAML ({exc})")
        return None

    title = frontmatter.get("title") or slug.replace("-", " ").title()
    body = clean_body(m.group(2), title)

    layout = frontmatter.get("layout", "auto")
    if layout not in VALID_LAYOUTS:
        warnings.append(f"{agency}/{slug}: layout '{layout}' not in {VALID_LAYOUTS}, defaulting to 'auto'")
        layout = "auto"

    buttons = parse_buttons(frontmatter.get("buttons"), agency, slug, warnings)
    iframe = parse_iframe(frontmatter.get("iframe"), agency, slug, warnings)

    images_dir = ASSETS / agency / slug / "images"
    on_disk = set()
    if images_dir.is_dir():
        on_disk = {p.name for p in images_dir.iterdir() if p.is_file() and p.suffix.lower() in IMG_EXTS}

    images_out = []
    unused_images = []
    listed_names = set()
    for img in frontmatter.get("images") or []:
        file_rel = img.get("file", "")
        name = Path(file_rel).name
        listed_names.add(name)
        show = bool(img.get("show", True))
        alt = (img.get("alt") or "").strip()
        caption = (img.get("caption") or "").strip()
        credit = (img.get("credit") or "").strip()

        if name not in on_disk:
            warnings.append(f"{agency}/{slug}: frontmatter lists image '{name}' but it is missing from images/")
            continue
        if show and not alt:
            warnings.append(f"{agency}/{slug}: image '{name}' is shown but has no alt text (accessibility)")

        images_out.append({
            "file": f"./assets/{agency}/{slug}/images/{name}",
            "show": show,
            "caption": caption,
            "alt": alt,
            "credit": credit,
        })
        if not show:
            unused_images.append({"file": f"./assets/{agency}/{slug}/images/{name}", "reason": "hidden"})

    unlisted = on_disk - listed_names
    for name in sorted(unlisted):
        warnings.append(f"{agency}/{slug}: image '{name}' exists in images/ but is not listed in story.md frontmatter")
        unused_images.append({"file": f"./assets/{agency}/{slug}/images/{name}", "reason": "unlisted"})

    return {
        "agency": agency,
        "slug": slug,
        "title": title,
        "body_markdown": body,
        "layout": layout,
        "buttons": buttons,
        "iframe": iframe,
        "images": images_out,
        "unused_images": unused_images,
    }


def discover_all_story_slugs() -> set[tuple[str, str]]:
    found = set()
    if not ASSETS.is_dir():
        return found
    for agency_dir in ASSETS.iterdir():
        if not agency_dir.is_dir() or agency_dir.name == "hero":
            continue
        for proj_dir in agency_dir.iterdir():
            if proj_dir.is_dir() and (proj_dir / "story.md").is_file():
                found.add((agency_dir.name, proj_dir.name))
    return found


def build() -> list[str]:
    warnings: list[str] = []

    if not REPORT_YAML.is_file():
        raise BuildError(f"report.yaml not found at {REPORT_YAML}")

    config = yaml.safe_load(REPORT_YAML.read_text(encoding="utf-8")) or {}
    hero = config.get("hero", {})
    feature_flags = config.get("feature_flags", {})
    theme_configs = config.get("themes", [])

    placed: set[tuple[str, str]] = set()
    themes_out = []
    for theme in theme_configs:
        stories_out = []
        for ref in theme.get("stories", []):
            agency, slug = ref.get("agency"), ref.get("slug")
            if not agency or not slug:
                warnings.append(f"Theme '{theme.get('name')}' has a story entry missing agency/slug: {ref}")
                continue
            placed.add((agency, slug))
            story = load_story(agency, slug, warnings)
            if story:
                stories_out.append(story)

        themes_out.append({
            "name": theme.get("name", ""),
            "slug": theme.get("slug", ""),
            "description": theme.get("description", ""),
            "accent": theme.get("accent"),
            "stories": stories_out,
        })

    all_slugs = discover_all_story_slugs()
    unplaced = sorted(all_slugs - placed)
    unplaced_out = []
    for agency, slug in unplaced:
        warnings.append(f"{agency}/{slug}: exists in assets/ but is not placed in any report.yaml theme")
        story = load_story(agency, slug, warnings)
        if story:
            unplaced_out.append(story)

    manifest = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "hero": hero,
        "feature_flags": feature_flags,
        "themes": themes_out,
        "unplaced_stories": unplaced_out,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    return warnings


def mtime_snapshot() -> float:
    latest = 0.0
    paths = [REPORT_YAML]
    if ASSETS.is_dir():
        paths.extend(ASSETS.rglob("*"))
    for p in paths:
        try:
            latest = max(latest, p.stat().st_mtime)
        except FileNotFoundError:
            continue
    return latest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--watch", action="store_true", help="Rebuild whenever report.yaml or assets/ change")
    args = parser.parse_args()

    def run_once():
        print(f"[build_content] building {OUT_PATH.relative_to(ROOT)} ...")
        warnings = build()
        print(f"[build_content] wrote {OUT_PATH.relative_to(ROOT)}")
        if warnings:
            print(f"[build_content] {len(warnings)} warning(s):")
            for w in warnings:
                print(f"  - {w}")
        else:
            print("[build_content] no warnings")
        return warnings

    if not args.watch:
        run_once()
        return

    print("[build_content] watching for changes (Ctrl+C to stop)...")
    last = None
    try:
        while True:
            snap = mtime_snapshot()
            if snap != last:
                last = snap
                run_once()
            time.sleep(1)
    except KeyboardInterrupt:
        print("\n[build_content] stopped")


if __name__ == "__main__":
    try:
        main()
    except BuildError as exc:
        print(f"[build_content] ERROR: {exc}", file=sys.stderr)
        sys.exit(1)
