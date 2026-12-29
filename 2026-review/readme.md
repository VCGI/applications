# VT GIS Year in Review 2026 Content & Maintenance Guide

This folder contains the static web application for the **2026 Vermont GIS Year in Review** (`https://map.vermont.gov/review/2026`).

You do **not** need to edit HTML, CSS, or JavaScript to update text, swap images, add new projects, or reorder sections. All content is managed through simple text files and folders.

---

## How the Site Works

1. **`assets/`** is your **media library**. Every agency submission lives in its own folder with a `story.md` file (text + settings) and an `images/` folder.
2. **`report.yaml`** is your **storyboard**. It controls the hero banner, theme headers, and the exact order stories appear on the page.
3. **`scripts/build_content.py`** is the **updater**. Whenever you edit a story or `report.yaml`, this script reads your changes and updates `data/report.json`, which the webpage displays.

---

## 1. Previewing Your Changes Locally

To see your edits live in a web browser before publishing, open two terminal tabs in VS Code (inside the `2026-review/` folder):

**Terminal 1 — Auto-rebuild content when you save a file:**
```bash
python3 scripts/build_content.py --watch
```

**Terminal 2 — Start the local web server:**
```bash
python3 -m http.server 8000
```

Then open your browser to:
* **Public View:** `http://localhost:8000/` — What visitors will see on `map.vermont.gov/review/2026`.
* **Draft Mode:** `http://localhost:8000/?draft=1` — Adds two local-only helper tools:
  * **Unplaced Stories Banner** (top of page): Lists any project folders in `assets/` that haven't been added to `report.yaml` yet.
  * **Unused Images Tray** (under each story): Shows thumbnails and filenames of images sitting in that story's `images/` folder that are currently hidden or not yet added to `story.md`.

> **Tip:** After saving a file in VS Code, wait ~1 second for Terminal 1 to finish rebuilding, then refresh your browser (`F5` or `Ctrl/Cmd + R`).

---

## 2. Common Content Tasks

### Edit a Story's Text
1. Open `assets/<AGENCY>/<project-slug>/story.md`.
2. Edit the text below the second `---` line using standard Markdown (paragraphs, bold, italics, bullet lists, links).
3. Save the file and refresh your browser.

*(Note: You do not need to repeat the story title as a `# Heading` in the body, and any `*(Word count: ...)*` notes are automatically hidden on the live page.)*

---

### Add, Hide, or Caption Images
1. Drop your image files (`.png`, `.jpg`, or `.webp`) into that project's `images/` folder.
   * **Naming tip:** Use lowercase letters, numbers, and hyphens—no spaces (e.g., `img-01.png`, `flood-map.jpg`).
2. Open `story.md` and update the `images:` list at the top:

```yaml
images:
  - file: images/img-01.png
    show: true
    caption: "Statewide map showing designated growth areas."
    alt: "Map of Vermont highlighting designated growth areas overlaid with wetland boundaries."
    credit: "ANR GIS" # Optional
  - file: images/img-02.jpg
    show: false # Hidden on the live page, but kept in the folder & visible in Draft Mode
    caption: ""
    alt: ""
```

* **To hide an image without deleting it:** Change `show: true` to `show: false`.
* **Accessibility (`alt` text):** Always write a short, plain description of what the image shows in `alt:`. The build script will warn you in the terminal if any visible image is missing `alt` text.

---

### Add Action Buttons or an Embedded Map (`iframe`)
In any `story.md` frontmatter (between the `---` lines), you can add styled State of Vermont buttons or an interactive map embed:

```yaml
---
title: ANR Lands Management Planning Toolkit
buttons:
  - label: "Open Vermont Public Lands Database"
    url: "https://experience.arcgis.com/experience/..."
    style: primary   # primary (SOV Deep Blue) or green (SOV Dark Green)
  - label: "View BioFinder Act 59"
    url: "https://experience.arcgis.com/experience/..."
    style: green
iframe:
  url: "https://..."
  title: "Interactive map of Vermont public lands"
  aspect: "16/9"     # "16/9" (widescreen) or "4/3"
images:
  - file: images/img-01.png
    show: true
    caption: ""
    alt: ""
---
```

---

### Add Animated Big-Number Stat Callouts (`indicators`)
To call out a key statistic with a large, bold animated number (it counts up from 0 the first time a reader scrolls it into view), add an `indicators:` list to `story.md` frontmatter:

```yaml
indicators:
  - value: 4089
    label: "Surveys in VT Land Survey Library"
  - value: 99.2
    label: "Geocode success rate"
    suffix: "%"
  - value: 151
    label: "Total submissions"
    prefix: ">"
    format: false          # Optional: show raw digits (151) instead of 1,234-style commas
    note: "As of 12/16/26" # Optional short line under the label
```

* `value` and `label` are required; `prefix`, `suffix`, `format`, and `note` are all optional.
* Write the number with as many decimal places as you want shown (`99.2` shows one decimal; `4089` shows none).
* **A story with no images** and 1 or more `indicators` automatically gets a side-by-side layout with the number(s) centered in the space an image would otherwise occupy — no need to set `layout:` yourself.
* **A story with images and indicators** shows the numbers as a compact stat strip between the body text and any buttons.
* Readers who have "reduce motion" turned on in their device settings see the final number immediately, with no count-up animation.

---

### Change a Story's Layout
By default, the site automatically picks a layout based on how many visible images a story has (`0` = text feature, or side-by-side split if it has `indicators`; `1` = side-by-side split; `2–4` = full-width gallery; `5+` = featured image + thumbnail filmstrip).

To override the automatic choice, add a `layout:` line to `story.md` frontmatter:
```yaml
layout: split-reverse # Options: auto | text-only | split | split-reverse | gallery | filmstrip | stacked
```

---

### Reorder Stories or Move Them to a Different Theme
Open `report.yaml`. Each theme has a `stories:` list:

```yaml
themes:
  - name: Housing & Land Use
    slug: housing-and-land-use
    description: "Optional short intro paragraph for this theme."
    stories:
      - agency: ANR
        slug: wetland-designated-areas
      - agency: ACCD
        slug: state-planning-data-center
```

* **Reorder within a theme:** Cut and paste the two-line `- agency:` / `slug:` block up or down.
* **Move to another theme:** Cut and paste it under a different theme's `stories:` list.
* **Hold a story back (unpublish without deleting):** Put a `#` in front of those two lines, or remove them from `report.yaml`. The files remain untouched in `assets/`, and Draft Mode will list it under **Unplaced Stories**.

---

### Pair Two Stories Beside One Shared Image (`group:`)

Sometimes two stories are closely related and make more sense read one after another beside a *single* shared image — for example, a parcel-geometry update story and a property-transfers story that both want to point at the same statewide map — without merging them into one `story.md` file.

In `report.yaml`, replace the two separate `- agency: / slug:` entries with one `- group:` entry:

```yaml
stories:
  - group:
      stories:
        - agency: VCGI
          slug: updated-parcel-geometry
        - agency: VCGI
          slug: property-transfers-updated
      media_position: right   # optional: "right" (default) or "left"
      media_from: updated-parcel-geometry  # optional; which story's image to show
```

* Both stories still keep their own title, body text, partners, buttons, and stat callouts — only the image is shared.
* They render stacked in one column, side by side with the one shared image, with a subtle divider line between them.
* `media_position: left` puts the shared image on the left instead of the right.
* `media_from` picks which story's image to use as the shared one; leave it off and the first story in the group with a visible image is used automatically.
* You need at least 2 stories in a group. If a story's `slug` is mistyped, that story is simply dropped from the group with a build warning instead of breaking the page.
* Searching/filtering still works normally — if only one story in a group matches a search or filter, just that one shows (with the shared image), and the divider adjusts so there's no stray line left over.

---

### Show Several Short Stories as a Row of Cards (`cards:`)

For a batch of short, text-only stories that don't need their own image or full-width space — like several related data-collection updates — you can show them as a row of cards that spans the full width of the page, instead of stacking them one at a time.

In `report.yaml`, replace the individual `- agency: / slug:` entries with one `- cards:` entry:

```yaml
stories:
  - cards:
      style: theme   # optional: "light" (default) or "theme"
      stories:
        - agency: ANR
          slug: forest-inventory-mobile-workflow
        - agency: ANR
          slug: land-water-conservation-fund-inspections
        - agency: ANR
          slug: anr-lands-mapping
```

* Each story in the list becomes its own card, shown side by side (up to 3 per row on a wide screen, fewer on a narrow one).
* `style: light` (the default) gives plain white cards with a colored stripe along the top. `style: theme` fills the whole card with the theme's color and switches the text to white.
* Each card keeps its own title, body text, partners, stat callouts, and buttons — buttons always line up along the bottom of the row even if one card's text is longer than another's.
* Cards are meant for short, text-only stories — any images on a story placed in a `cards:` block are simply not shown there.
* Searching/filtering works the same as anywhere else — if only some cards in the row match, just those show (and the row reflows to fit); if none match, the whole row disappears.

---

### Add a New Story
1. Inside `assets/<AGENCY>/`, create a new folder using lowercase letters and hyphens (no spaces, no leading numbers)—for example:
   `assets/AOT/bridge-inspection-lidar/`
2. Inside that folder, create:
   * `story.md` (copy the frontmatter from any existing `story.md` as a starting template)
   * `images/` (drop any images for the story here)
3. Add the new story to your desired theme in `report.yaml`:
   ```yaml
   - agency: AOT
     slug: bridge-inspection-lidar
   ```
4. Save and refresh your browser.

---

### Update the Hero Banner or Toggle Features
At the top of `report.yaml`:

```yaml
hero:
  title: Vermont GIS Year in Review 2026
  subtitle: Celebrating a year of geospatial work across Vermont state agencies and partners
  image: assets/hero/hero-2026.jpg   # Set to null to use the default Vermont Green banner
  credit: "VCGI"                     # Optional photo/map credit

feature_flags:
  draft_mode: true    # Enables ?draft=1 locally
  lightbox: true      # Click-to-zoom image viewer
  filter_bar: true    # Set to false to hide the keyword/theme filter bar
```

---

## 3. Preparing for Production (Azure Deployment)

When you are ready to publish to `https://map.vermont.gov/review/2026`:

1. Run a final content build and check the terminal for any missing `alt` text or broken image warnings:
   ```bash
   python3 scripts/build_content.py
   ```
2. Spot-check the site at `http://localhost:8000/` (without `?draft=1`) on both desktop and mobile widths.
3. Upload the contents of `2026-review/` (`index.html`, `css/`, `js/`, `data/`, and `assets/`) to Azure. Because all links use relative paths, the site will work immediately under `/review/2026`.