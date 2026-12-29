"""Build data/report.json from report.yaml + assets/.

Scans every <agency>/<slug>/story.md referenced by report.yaml, validates
images and alt text, resolves each story's media layout, reads natural
image dimensions, and writes a single JSON manifest for js/app.js to
render. Never touches or deletes anything under assets/ — unplaced story
folders and unused images are left alone and simply reported as warnings
(and surfaced in Draft Mode via the JSON output).

Usage:
    py scripts/build_content.py            # build once
    py scripts/build_content.py --watch    # rebuild on change (stdlib polling)

Requires: pyyaml, Pillow (pip install -r scripts/requirements.txt)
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
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"
REPORT_YAML = ROOT / "report.yaml"
OUT_PATH = ROOT / "data" / "report.json"

IMG_EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}
RASTER_EXTS = {".png", ".jpg", ".jpeg", ".webp"}
FRONTMATTER_RE = re.compile(r"^---\n(.*?)\n---\n\n?(.*)$", re.DOTALL)
WORD_COUNT_RE = re.compile(r"(?m)^[ \t]*\*\(Word count:[^)]*\)\*[ \t]*\n?")
HEADING_RE = re.compile(r"^(#{1,6})(\s+)(.*)$")
URL_PLACEHOLDER_RE = re.compile(r"(?m)^[ \t]*\*\\?\[URL PLACEHOLDER[^\]]*\][ \t]*\*[ \t]*\n?")

VALID_LAYOUTS = {"auto", "text-only", "split", "split-reverse", "gallery", "filmstrip", "stacked"}
VALID_BUTTON_STYLES = {"primary", "green"}
VALID_IFRAME_ASPECTS = {"16/9", "4/3"}
VALID_MEDIA_POSITIONS = {"left", "right"}
VALID_CARD_STYLES = {"light", "theme"}

# Low-res thresholds (natural pixel width), keyed by resolved layout.
LOW_RES_THRESHOLD_SPLIT = 600
LOW_RES_THRESHOLD_DEFAULT = 900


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


def strip_url_placeholder(body: str) -> tuple[str, bool]:
    """Remove `*[URL PLACEHOLDER ...]*` lines from the rendered body so the
    placeholder text never reaches the live page; returns whether one was
    found so the story can be flagged for Draft Mode.
    """
    found = bool(URL_PLACEHOLDER_RE.search(body))
    new_body = URL_PLACEHOLDER_RE.sub("", body)
    return new_body.strip("\n"), found


def normalize_headings(body: str) -> tuple[str, bool]:
    """Shift any Markdown headings in the body so they never collide with
    the reserved Theme <h2> / Story <h3> levels. Headings are shifted by
    +3 levels (capped at h6), landing typical content on <h4>/<h5>.

    Returns the rewritten body and whether any heading was found.
    """
    found = False
    out_lines = []
    for line in body.split("\n"):
        m = HEADING_RE.match(line)
        if m:
            found = True
            new_level = min(len(m.group(1)) + 3, 6)
            out_lines.append("#" * new_level + m.group(2) + m.group(3))
        else:
            out_lines.append(line)
    return "\n".join(out_lines), found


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


def parse_partners(raw_partners) -> list[str]:
    if not raw_partners:
        return []
    if isinstance(raw_partners, str):
        return [p.strip() for p in raw_partners.split(",") if p.strip()]
    if isinstance(raw_partners, list):
        return [str(p).strip() for p in raw_partners if str(p).strip()]
    return []


def compute_decimals(value: int | float) -> int:
    """Preserve the decimal precision the author wrote (4089 -> 0, 99.2 -> 1)."""
    if isinstance(value, int):
        return 0
    s = str(value)
    return len(s.split(".", 1)[1]) if "." in s else 0


def parse_indicators(raw_indicators, agency: str, slug: str, warnings: list[str]) -> list[dict]:
    out = []
    for item in raw_indicators or []:
        if not isinstance(item, dict):
            warnings.append(f"{agency}/{slug}: indicator entry must be a mapping, skipping")
            continue
        value = item.get("value")
        label = item.get("label")
        if not isinstance(value, (int, float)) or isinstance(value, bool):
            warnings.append(f"{agency}/{slug}: indicator missing/invalid numeric 'value', skipping: {item}")
            continue
        if not label:
            warnings.append(f"{agency}/{slug}: indicator missing required 'label', skipping: {item}")
            continue
        out.append({
            "value": value,
            "label": label,
            "prefix": item.get("prefix") or "",
            "suffix": item.get("suffix") or "",
            "format": bool(item.get("format", True)),
            "decimals": compute_decimals(value),
            "note": item.get("note") or "",
        })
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


def read_image_dimensions(path: Path) -> tuple[int, int] | None:
    if path.suffix.lower() not in RASTER_EXTS:
        return None
    try:
        with Image.open(path) as im:
            return im.size
    except Exception:
        return None


def resolve_layout(raw_layout: str, shown_count: int, story_index: int, has_indicators: bool = False) -> str:
    if raw_layout and raw_layout != "auto":
        return raw_layout
    if shown_count == 0:
        if has_indicators:
            # An indicator with no images still gets a media column — the
            # big-stat callout renders there instead of an image.
            return "split" if story_index % 2 == 0 else "split-reverse"
        return "text-only"
    if shown_count == 1:
        return "split" if story_index % 2 == 0 else "split-reverse"
    if shown_count >= 5:
        return "filmstrip"
    return "gallery"


def finalize_layout_and_quality(story: dict, story_index: int, warnings: list[str]) -> None:
    shown_count = sum(1 for img in story["images"] if img["show"])
    has_indicators = bool(story.get("indicators"))
    resolved = resolve_layout(story["layout"], shown_count, story_index, has_indicators)
    story["layout"] = resolved

    threshold = LOW_RES_THRESHOLD_SPLIT if resolved in ("split", "split-reverse") else LOW_RES_THRESHOLD_DEFAULT
    for img in story["images"]:
        low_res = False
        if img["show"] and img.get("width"):
            low_res = img["width"] < threshold
            if low_res:
                warnings.append(
                    f"{story['agency']}/{story['slug']}: image '{Path(img['file']).name}' is low-res "
                    f"({img['width']}x{img['height']}px, layout={resolved}, needs >={threshold}px)"
                )
        img["low_res"] = low_res


def load_story(agency: str, slug: str, warnings: list[str], headings_found: list[str]) -> dict | None:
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
    body, missing_url_placeholder = strip_url_placeholder(body)
    if missing_url_placeholder:
        warnings.append(f"{agency}/{slug}: has a URL PLACEHOLDER line — needs a real application/resource link")
    body, has_headings = normalize_headings(body)
    if has_headings:
        headings_found.append(f"{agency}/{slug}")

    layout = frontmatter.get("layout", "auto")
    if layout not in VALID_LAYOUTS:
        warnings.append(f"{agency}/{slug}: layout '{layout}' not in {VALID_LAYOUTS}, defaulting to 'auto'")
        layout = "auto"

    buttons = parse_buttons(frontmatter.get("buttons"), agency, slug, warnings)
    iframe = parse_iframe(frontmatter.get("iframe"), agency, slug, warnings)
    partners = parse_partners(frontmatter.get("partners"))
    indicators = parse_indicators(frontmatter.get("indicators"), agency, slug, warnings)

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

        dims = read_image_dimensions(images_dir / name)
        width, height, aspect_ratio = (None, None, None)
        if dims:
            width, height = dims
            aspect_ratio = round(width / height, 4) if height else None

        images_out.append({
            "file": f"./assets/{agency}/{slug}/images/{name}",
            "show": show,
            "caption": caption,
            "alt": alt,
            "credit": credit,
            "width": width,
            "height": height,
            "aspect_ratio": aspect_ratio,
            "low_res": False,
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
        "partners": partners,
        "indicators": indicators,
        "missing_url_placeholder": missing_url_placeholder,
        "images": images_out,
        "unused_images": unused_images,
    }


def load_story_group(
    group_cfg: dict, warnings: list[str], headings_found: list[str]
) -> tuple[dict | None, list[tuple[str, str]]]:
    """Load a report.yaml `group:` entry: two or more member stories that
    stack in one text column beside a single shared media image, instead
    of each getting its own media column. Returns (group_or_None, the
    (agency, slug) pairs of every member ref so the caller can still mark
    them "placed" even if the group itself ends up invalid).
    """
    member_refs = group_cfg.get("stories") or []
    placed_refs: list[tuple[str, str]] = []
    members = []

    for ref in member_refs:
        agency, slug = ref.get("agency"), ref.get("slug")
        if not agency or not slug:
            warnings.append(f"Story group has a member entry missing agency/slug: {ref}")
            continue
        placed_refs.append((agency, slug))
        story = load_story(agency, slug, warnings, headings_found)
        if story:
            members.append(story)

    if len(members) < 2:
        warnings.append(
            f"Story group resolved to fewer than 2 valid member stories "
            f"({[m['slug'] for m in members]}), skipping group"
        )
        return None, placed_refs

    for story_index, member in enumerate(members):
        finalize_layout_and_quality(member, story_index, warnings)

    media_position = group_cfg.get("media_position", "right")
    if media_position not in VALID_MEDIA_POSITIONS:
        warnings.append(
            f"Story group has invalid media_position '{media_position}' "
            f"(expected {VALID_MEDIA_POSITIONS}), defaulting to 'right'"
        )
        media_position = "right"

    media_from = group_cfg.get("media_from")
    shared_images = None
    if media_from:
        match = next((m for m in members if m["slug"] == media_from), None)
        if match:
            shared_images = [img for img in match["images"] if img["show"]]
        else:
            warnings.append(
                f"Story group media_from '{media_from}' does not match any member slug "
                f"{[m['slug'] for m in members]}, falling back to the first member with a shown image"
            )
    if not shared_images:
        for m in members:
            shown = [img for img in m["images"] if img["show"]]
            if shown:
                shared_images = shown
                break
    if shared_images is None:
        warnings.append(
            f"Story group has no shown images in any member story to use as shared media: "
            f"{[m['slug'] for m in members]}"
        )
        shared_images = []

    group = {
        "type": "group",
        "media_position": media_position,
        "images": shared_images,
        "stories": members,
    }
    return group, placed_refs


def load_story_cards(
    cards_cfg: dict, warnings: list[str], headings_found: list[str]
) -> tuple[dict | None, list[tuple[str, str]]]:
    """Load a report.yaml `cards:` entry: a full-width row of text-only
    story cards (schema above). Returns (cards_or_None, the (agency, slug)
    pairs of every member ref so the caller can still mark them "placed"
    even if the cards block itself ends up invalid).
    """
    member_refs = cards_cfg.get("stories") or []
    placed_refs: list[tuple[str, str]] = []
    members = []

    for ref in member_refs:
        agency, slug = ref.get("agency"), ref.get("slug")
        if not agency or not slug:
            warnings.append(f"Story cards block has a member entry missing agency/slug: {ref}")
            continue
        placed_refs.append((agency, slug))
        story = load_story(agency, slug, warnings, headings_found)
        if story:
            members.append(story)

    if not members:
        warnings.append("Story cards block resolved to 0 valid member stories, skipping")
        return None, placed_refs

    for story_index, member in enumerate(members):
        finalize_layout_and_quality(member, story_index, warnings)

    style = cards_cfg.get("style", "light")
    if style not in VALID_CARD_STYLES:
        warnings.append(
            f"Story cards block has invalid style '{style}' (expected {VALID_CARD_STYLES}), defaulting to 'light'"
        )
        style = "light"

    cards = {
        "type": "cards",
        "style": style,
        "stories": members,
    }
    return cards, placed_refs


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


def build() -> tuple[list[str], list[str]]:
    warnings: list[str] = []
    headings_found: list[str] = []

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
            if "group" in ref:
                if not isinstance(ref["group"], dict):
                    warnings.append(
                        f"Theme '{theme.get('name')}' has a 'group:' entry that isn't a mapping "
                        f"(check indentation under 'group:' in report.yaml), skipping: {ref}"
                    )
                    continue
                group, placed_refs = load_story_group(ref["group"], warnings, headings_found)
                placed.update(placed_refs)
                if group:
                    stories_out.append(group)
                continue

            if "cards" in ref:
                if not isinstance(ref["cards"], dict):
                    warnings.append(
                        f"Theme '{theme.get('name')}' has a 'cards:' entry that isn't a mapping "
                        f"(check indentation under 'cards:' in report.yaml), skipping: {ref}"
                    )
                    continue
                cards, placed_refs = load_story_cards(ref["cards"], warnings, headings_found)
                placed.update(placed_refs)
                if cards:
                    stories_out.append(cards)
                continue

            agency, slug = ref.get("agency"), ref.get("slug")
            if not agency or not slug:
                warnings.append(f"Theme '{theme.get('name')}' has a story entry missing agency/slug: {ref}")
                continue
            placed.add((agency, slug))
            story = load_story(agency, slug, warnings, headings_found)
            if story:
                stories_out.append(story)

        story_index = 0
        for item in stories_out:
            if item.get("type") in ("group", "cards"):
                continue  # members are already finalized inside load_story_group / load_story_cards
            finalize_layout_and_quality(item, story_index, warnings)
            story_index += 1

        themes_out.append({
            "name": theme.get("name", ""),
            "slug": theme.get("slug", ""),
            "description": theme.get("description", ""),
            "accent": theme.get("accent"),
            "show_in_nav": theme.get("show_in_nav", True),
            "show_in_filter": theme.get("show_in_filter", True),
            "always_show": theme.get("always_show", False),
            "stories": stories_out,
        })
        if not stories_out and not theme.get("always_show", False):
            warnings.append(f"Theme '{theme.get('name')}' has 0 stories — hidden from the live view/topnav until stories are added (visible in Draft Mode)")

    all_slugs = discover_all_story_slugs()
    unplaced = sorted(all_slugs - placed)
    unplaced_out = []
    for agency, slug in unplaced:
        warnings.append(f"{agency}/{slug}: exists in assets/ but is not placed in any report.yaml theme")
        story = load_story(agency, slug, warnings, headings_found)
        if story:
            unplaced_out.append(story)
    for story_index, story in enumerate(unplaced_out):
        finalize_layout_and_quality(story, story_index, warnings)

    manifest = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "hero": hero,
        "feature_flags": feature_flags,
        "themes": themes_out,
        "unplaced_stories": unplaced_out,
    }

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    return warnings, headings_found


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
        warnings, headings_found = build()
        print(f"[build_content] wrote {OUT_PATH.relative_to(ROOT)}")
        if warnings:
            print(f"[build_content] {len(warnings)} warning(s):")
            for w in warnings:
                print(f"  - {w}")
        else:
            print("[build_content] no warnings")

        if headings_found:
            print(f"[build_content] {len(headings_found)} story(ies) contain internal Markdown headings (normalized to h4/h5/h6):")
            for h in headings_found:
                print(f"  - {h}")
        else:
            print("[build_content] no stories contain internal Markdown headings")
        return warnings, headings_found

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
