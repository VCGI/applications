(function () {
  'use strict';

  var DATA_URL = './data/report.json';
  var params = new URLSearchParams(window.location.search);
  var DRAFT_REQUESTED = params.get('draft') === '1';

  var FALLBACK_ACCENTS = ['#174a7c', '#8b2929', '#8b5f3a', '#b85423', '#510c76', '#007834'];

  var REPORT = null;
  var FEATURE_FLAGS = {};
  var activeThemeFilters = new Set();
  var activePartnerFilters = new Set();
  var keyword = '';
  var currentLightboxImages = [];
  var currentLightboxIndex = 0;
  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var indicatorAnimationQueue = [];

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    var yearEl = document.getElementById('copyright-year');
    if (yearEl) yearEl.textContent = new Date().getFullYear();
    wireReturnToTop();
    wireLightbox();

    try {
      var res = await fetch(DATA_URL);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      REPORT = await res.json();
    } catch (err) {
      renderFetchError(err);
      return;
    }

    var flags = REPORT.feature_flags || {};
    FEATURE_FLAGS = flags;

    renderHero(REPORT.hero || {});
    renderThemeNav(REPORT.themes || [], flags);
    if (flags.filter_bar) {
      renderFilterBar(REPORT.themes || []);
    }
    renderThemes(REPORT.themes || []);
    wireStickyNavObserver();
    wireThemeNavFade();
    wireIndicatorAnimations();
    scrollToInitialHash();

    if (DRAFT_REQUESTED && flags.draft_mode) {
      renderDraftBanner(REPORT.unplaced_stories || []);
    }

    if (REPORT.hero && REPORT.hero.title) {
      document.title = REPORT.hero.title + ' | Vermont GIS Year in Review 2026';
    }
  }

  /* --------------------------------------------------------------------
     Hero
     -------------------------------------------------------------------- */

  function renderHero(hero) {
    var heroEl = document.getElementById('hero');
    document.getElementById('hero-title').textContent = hero.title || 'Vermont GIS Year in Review 2026';
    document.getElementById('hero-subtitle').textContent = hero.subtitle || '';

    if (hero.image) {
      heroEl.classList.add('hero--image');
      heroEl.style.setProperty('--hero-image-url', 'url("' + hero.image + '")');
    }

    var creditEl = document.getElementById('hero-credit');
    if (hero.credit) {
      creditEl.textContent = hero.credit;
      creditEl.hidden = false;
    }
  }

  /* --------------------------------------------------------------------
     Sticky theme nav + toggleable filter bar
     -------------------------------------------------------------------- */

  /* A theme only shows up in the live view, topnav, and filter chips once
     it has stories, unless it's explicitly marked always_show (e.g. the
     Introduction section, which renders from its description instead). */
  function themeHasContent(theme) {
    return (theme.stories && theme.stories.length > 0) || !!theme.always_show;
  }

  function renderThemeNav(themes, flags) {
    var nav = document.getElementById('theme-nav');
    var bar = document.getElementById('theme-nav-bar');
    themes.forEach(function (theme) {
      if (!themeHasContent(theme) || theme.show_in_nav === false) return;
      var a = document.createElement('a');
      a.href = '#' + theme.slug;
      a.textContent = theme.name;
      a.dataset.themeSlug = theme.slug;
      nav.appendChild(a);
    });

    if (flags.filter_bar) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'filter-toggle';
      btn.id = 'filter-toggle-btn';
      btn.textContent = 'Filter stories';
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', 'filter-bar');
      btn.addEventListener('click', toggleFilterBar);
      bar.appendChild(btn);
    }
  }

  function toggleFilterBar() {
    var bar = document.getElementById('filter-bar');
    var btn = document.getElementById('filter-toggle-btn');
    var willShow = bar.hidden;
    bar.hidden = !willShow;
    btn.setAttribute('aria-expanded', String(willShow));
    if (willShow) {
      var search = document.getElementById('filter-search');
      if (search) search.focus();
    }
  }

  function renderFilterBar(themes) {
    var chipsWrap = document.getElementById('filter-chips');
    themes.forEach(function (theme, i) {
      if (!themeHasContent(theme) || theme.show_in_filter === false) return;
      var accent = theme.accent || FALLBACK_ACCENTS[i % FALLBACK_ACCENTS.length];
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'filter-chip';
      chip.textContent = theme.name;
      chip.setAttribute('aria-pressed', 'false');
      chip.style.setProperty('--chip-accent', accent);
      chip.addEventListener('click', function () {
        var pressed = chip.getAttribute('aria-pressed') === 'true';
        chip.setAttribute('aria-pressed', String(!pressed));
        if (pressed) {
          activeThemeFilters.delete(theme.slug);
        } else {
          activeThemeFilters.add(theme.slug);
        }
        applyFilters();
      });
      chipsWrap.appendChild(chip);
    });

    renderPartnerFilterRow(themes);

    var search = document.getElementById('filter-search');
    search.addEventListener('input', function (e) {
      keyword = e.target.value.trim().toLowerCase();
      applyFilters();
    });

    document.getElementById('filter-clear').addEventListener('click', function () {
      activeThemeFilters.clear();
      activePartnerFilters.clear();
      keyword = '';
      search.value = '';
      document.querySelectorAll('.filter-chip').forEach(function (c) {
        c.setAttribute('aria-pressed', 'false');
      });
      applyFilters();
    });
  }

  function renderPartnerFilterRow(themes) {
    var row = document.getElementById('filter-partners-row');
    var wrap = document.getElementById('filter-partners');
    var emptyNote = document.getElementById('filter-partners-empty');

    var partners = new Set();
    themes.forEach(function (theme) {
      (theme.stories || []).forEach(function (story) {
        (story.partners || []).forEach(function (p) { partners.add(p); });
      });
    });

    var sorted = Array.from(partners).sort(function (a, b) { return a.localeCompare(b); });
    row.hidden = false;

    if (!sorted.length) {
      wrap.innerHTML = '';
      emptyNote.hidden = false;
      return;
    }

    emptyNote.hidden = true;
    sorted.forEach(function (partner) {
      var chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'filter-chip';
      chip.textContent = partner;
      chip.setAttribute('aria-pressed', 'false');
      chip.addEventListener('click', function () {
        var pressed = chip.getAttribute('aria-pressed') === 'true';
        chip.setAttribute('aria-pressed', String(!pressed));
        if (pressed) {
          activePartnerFilters.delete(partner);
        } else {
          activePartnerFilters.add(partner);
        }
        applyFilters();
      });
      wrap.appendChild(chip);
    });
  }

  function storyMatchesFilters(el) {
    var matchesTheme = activeThemeFilters.size === 0 || activeThemeFilters.has(el.dataset.themeSlug);
    var matchesKeyword = !keyword || el.dataset.searchText.indexOf(keyword) !== -1;
    var elPartners = el.dataset.partners ? el.dataset.partners.split('||') : [];
    var matchesPartner = activePartnerFilters.size === 0 ||
      elPartners.some(function (p) { return activePartnerFilters.has(p); });
    return matchesTheme && matchesKeyword && matchesPartner;
  }

  function applyFilters() {
    var sections = document.querySelectorAll('.theme-section');
    var totalVisible = 0;

    sections.forEach(function (section) {
      var sectionVisible = 0;
      section.querySelectorAll('.editorial-container > .story').forEach(function (item) {
        if (item.classList.contains('story-group')) {
          var members = item.querySelectorAll('.story-group__stories > .story--grouped');
          var anyVisible = false;
          var firstVisibleMember = null;
          var lastVisibleMember = null;
          members.forEach(function (member) {
            member.classList.remove('story--grouped--hide-divider', 'story--grouped--first-visible');
            var visible = storyMatchesFilters(member);
            member.hidden = !visible;
            if (visible) {
              anyVisible = true;
              sectionVisible++;
              if (!firstVisibleMember) firstVisibleMember = member;
              lastVisibleMember = member;
            }
          });
          // A hidden member's divider would otherwise dangle below the
          // last still-visible one, so move the "no divider" treatment
          // onto whichever member ends up visually last; likewise move the
          // "no top padding" treatment onto whichever ends up visually first.
          if (firstVisibleMember) {
            firstVisibleMember.classList.add('story--grouped--first-visible');
          }
          if (lastVisibleMember) {
            lastVisibleMember.classList.add('story--grouped--hide-divider');
          }
          item.hidden = !anyVisible;
        } else if (item.classList.contains('story-cards')) {
          var grid = item.querySelector('.story-cards__grid');
          var cardEls = item.querySelectorAll('.story-cards__grid > .story--card');
          var anyCardVisible = false;
          var visibleCardCount = 0;
          cardEls.forEach(function (card) {
            var visible = storyMatchesFilters(card);
            card.hidden = !visible;
            if (visible) {
              anyCardVisible = true;
              visibleCardCount++;
              sectionVisible++;
            }
          });
          if (grid) grid.dataset.visibleCount = String(visibleCardCount);
          item.hidden = !anyCardVisible;
        } else {
          var visible = storyMatchesFilters(item);
          item.hidden = !visible;
          if (visible) sectionVisible++;
        }
      });
      section.hidden = sectionVisible === 0;
      totalVisible += sectionVisible;
    });

    var status = document.getElementById('filter-status');
    if (activeThemeFilters.size || activePartnerFilters.size || keyword) {
      status.textContent = 'Showing ' + totalVisible + (totalVisible === 1 ? ' story.' : ' stories.');
    } else {
      status.textContent = '';
    }
  }

  /* --------------------------------------------------------------------
     Theme sections + stories
     -------------------------------------------------------------------- */

  function renderThemes(themes) {
    var wrap = document.getElementById('theme-sections');
    themes.forEach(function (theme, themeIndex) {
      var hasContent = themeHasContent(theme);
      // Themes with 0 stories and no always_show flag (e.g. Transportation
      // before any AOT stories land) stay out of the live view/topnav
      // entirely; only Draft Mode renders them, with an empty-state note.
      if (!hasContent && !DRAFT_REQUESTED) return;

      // Introduction (always_show, no explicit accent) is intentionally
      // plain for now — no SoV brand accent color, no chapter-break
      // pattern — rather than falling back into the generic accent cycle.
      var accent = theme.accent || (theme.always_show ? null : FALLBACK_ACCENTS[themeIndex % FALLBACK_ACCENTS.length]);

      var section = document.createElement('section');
      section.className = 'theme-section';
      section.id = theme.slug;
      if (accent) section.style.setProperty('--section-accent', accent);
      section.setAttribute('aria-labelledby', theme.slug + '-heading');

      section.appendChild(buildThemeChapterBreak(theme, themeIndex, accent));

      var container = document.createElement('div');
      container.className = 'editorial-container';

      (theme.stories || []).forEach(function (item, itemIndex) {
        if (item.type === 'group') {
          container.appendChild(renderStoryGroup(item, theme, accent));
        } else if (item.type === 'cards') {
          container.appendChild(renderStoryCards(item, theme, accent));
        } else {
          container.appendChild(renderStory(item, theme, accent, itemIndex));
        }
      });

      if (!hasContent) {
        var emptyNote = document.createElement('p');
        emptyNote.className = 'draft-note';
        emptyNote.textContent = 'Draft: this theme has no stories yet — it stays hidden from the live view, topnav, and filters until stories are added.';
        container.appendChild(emptyNote);
      }

      section.appendChild(container);
      wrap.appendChild(section);
    });

    observeReveals();
  }

  function buildThemeChapterBreak(theme, themeIndex, accent) {
    var band = document.createElement('div');
    band.className = 'theme-chapter-break' + (accent ? '' : ' theme-chapter-break--plain');

    if (accent) {
      var patternWrap = document.createElement('div');
      patternWrap.className = 'theme-chapter-break__pattern';
      patternWrap.setAttribute('aria-hidden', 'true');
      patternWrap.innerHTML = themePatternSvg(theme, themeIndex);
      band.appendChild(patternWrap);
    }

    var inner = document.createElement('div');
    inner.className = 'theme-chapter-break__inner';

    var h2 = document.createElement('h2');
    h2.className = 'theme-section__heading reveal';
    h2.id = theme.slug + '-heading';
    h2.appendChild(document.createTextNode(theme.name));
    addHeadingPermalink(h2, theme.slug, theme.name);
    inner.appendChild(h2);

    if (theme.description) {
      var desc = document.createElement('p');
      desc.className = 'theme-section__description';
      desc.textContent = theme.description;
      inner.appendChild(desc);
    }

    band.appendChild(inner);
    return band;
  }

  /* Six low-opacity vector motifs, keyed by theme slug so the right motif
     stays with its theme regardless of report.yaml ordering. Themes
     without a dedicated motif (Introduction, Transportation, any future
     addition) fall back to cycling through the same six by index. */
  var THEME_PATTERN_SLUG_ORDER = [
    'foundational-data',
    'housing-and-land-use',
    'public-health',
    'natural-resources-and-water',
    'emergency-management-and-resilience',
    'civic-and-community-services',
  ];

  function themePatternSvg(theme, themeIndex) {
    var id = 'chapter-pattern-' + themeIndex;
    var patterns = [
      // 0 Foundational Data: topographic contours
      '<pattern id="' + id + '" width="120" height="120" patternUnits="userSpaceOnUse">' +
        '<path d="M-10,20 Q30,0 70,20 T150,20" fill="none" stroke="#fff" stroke-width="1.5"/>' +
        '<path d="M-10,50 Q30,30 70,50 T150,50" fill="none" stroke="#fff" stroke-width="1.5"/>' +
        '<path d="M-10,80 Q30,60 70,80 T150,80" fill="none" stroke="#fff" stroke-width="1.5"/>' +
        '<path d="M-10,110 Q30,90 70,110 T150,110" fill="none" stroke="#fff" stroke-width="1.5"/>' +
      '</pattern>',
      // 1 Housing & Land Use: parcel grid
      '<pattern id="' + id + '" width="60" height="60" patternUnits="userSpaceOnUse">' +
        '<rect width="60" height="60" fill="none" stroke="#fff" stroke-width="1"/>' +
        '<line x1="0" y1="30" x2="60" y2="30" stroke="#fff" stroke-width="0.75"/>' +
        '<line x1="30" y1="0" x2="30" y2="60" stroke="#fff" stroke-width="0.75"/>' +
      '</pattern>',
      // 2 Public Health: data-point crosses
      '<pattern id="' + id + '" width="50" height="50" patternUnits="userSpaceOnUse">' +
        '<path d="M25,14 v22 M14,25 h22" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' +
      '</pattern>',
      // 3 Natural Resources & Water: gentle waves
      '<pattern id="' + id + '" width="100" height="40" patternUnits="userSpaceOnUse">' +
        '<path d="M0,20 Q25,0 50,20 T100,20" fill="none" stroke="#fff" stroke-width="1.5"/>' +
      '</pattern>',
      // 4 Emergency Management & Resilience: alert-radius rings
      '<pattern id="' + id + '" width="80" height="80" patternUnits="userSpaceOnUse">' +
        '<circle cx="40" cy="40" r="10" fill="none" stroke="#fff" stroke-width="1.5"/>' +
        '<circle cx="40" cy="40" r="22" fill="none" stroke="#fff" stroke-width="1.5"/>' +
        '<circle cx="40" cy="40" r="34" fill="none" stroke="#fff" stroke-width="1.5"/>' +
      '</pattern>',
      // 5 Civic & Community Services: community-node network
      '<pattern id="' + id + '" width="70" height="70" patternUnits="userSpaceOnUse">' +
        '<circle cx="10" cy="10" r="3" fill="#fff"/>' +
        '<circle cx="50" cy="20" r="3" fill="#fff"/>' +
        '<circle cx="25" cy="50" r="3" fill="#fff"/>' +
        '<circle cx="60" cy="60" r="3" fill="#fff"/>' +
        '<line x1="10" y1="10" x2="50" y2="20" stroke="#fff" stroke-width="1"/>' +
        '<line x1="50" y1="20" x2="25" y2="50" stroke="#fff" stroke-width="1"/>' +
        '<line x1="25" y1="50" x2="60" y2="60" stroke="#fff" stroke-width="1"/>' +
        '<line x1="10" y1="10" x2="25" y2="50" stroke="#fff" stroke-width="1"/>' +
      '</pattern>',
    ];
    var slugIdx = THEME_PATTERN_SLUG_ORDER.indexOf(theme.slug);
    var pattern = patterns[slugIdx !== -1 ? slugIdx : themeIndex % patterns.length];
    return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" preserveAspectRatio="none">' +
      '<defs>' + pattern + '</defs>' +
      '<rect width="100%" height="100%" fill="url(#' + id + ')"/>' +
    '</svg>';
  }

  /* --------------------------------------------------------------------
     Heading permalinks
     -------------------------------------------------------------------- */

  function addHeadingPermalink(headingEl, anchorId, label) {
    var link = document.createElement('a');
    link.className = 'heading-permalink';
    link.href = '#' + anchorId;
    link.setAttribute('aria-label', 'Link to ' + label);
    link.innerHTML = '<i class="fa-solid fa-link" aria-hidden="true"></i>';
    link.addEventListener('click', function () {
      var url = window.location.origin + window.location.pathname + window.location.search + '#' + anchorId;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url);
      }
      showCopiedIndicator(headingEl);
    });
    headingEl.appendChild(document.createTextNode(' '));
    headingEl.appendChild(link);
  }

  function showCopiedIndicator(headingEl) {
    var existing = headingEl.querySelector('.heading-copied-indicator');
    if (existing) existing.remove();
    var span = document.createElement('span');
    span.className = 'heading-copied-indicator';
    span.setAttribute('role', 'status');
    span.textContent = 'Link copied';
    headingEl.appendChild(span);
    setTimeout(function () {
      if (span.parentNode) span.parentNode.removeChild(span);
    }, 1600);
  }

  /* --------------------------------------------------------------------
     Shared-media story groups: 2+ member stories stacked in one text
     column beside a single shared media image (e.g. a full-state map),
     each member kept as its own story.md so they can be edited/reordered
     independently.
     -------------------------------------------------------------------- */

  function renderStoryGroup(group, theme, accent) {
    var mediaPosition = group.media_position === 'left' ? 'left' : 'right';

    var wrapper = document.createElement('article');
    wrapper.className = 'story story-group story-group--media-' + mediaPosition + ' reveal';
    wrapper.style.setProperty('--story-accent', accent);

    var textCol = document.createElement('div');
    textCol.className = 'story-group__stories';
    (group.stories || []).forEach(function (member) {
      textCol.appendChild(renderGroupedStory(member, theme, accent));
    });

    var mediaCol = document.createElement('div');
    mediaCol.className = 'story-group__media';
    var groupImages = group.images || [];
    groupImages.forEach(function (_, i) { mediaCol.appendChild(buildMediaFrame(groupImages, i, 'split')); });

    if (mediaPosition === 'left') {
      wrapper.appendChild(mediaCol);
      wrapper.appendChild(textCol);
    } else {
      wrapper.appendChild(textCol);
      wrapper.appendChild(mediaCol);
    }

    return wrapper;
  }

  // A grouped member never gets its own media column (the group shares
  // one), so indicators always render as the compact inline strip, never
  // the standalone centered block.
  function renderGroupedStory(story, theme, accent) {
    var layout = story.layout || 'text-only';

    var article = document.createElement('article');
    article.className = 'story story--grouped story--' + layout;
    article.dataset.themeSlug = theme.slug;
    article.dataset.searchText = (story.title + ' ' + story.body_markdown).toLowerCase();
    article.dataset.partners = (story.partners || []).join('||');
    article.id = slugify(story.agency + '-' + story.slug);
    article.style.setProperty('--story-accent', accent);

    var badge = document.createElement('span');
    badge.className = 'theme-badge';
    badge.textContent = theme.name;

    var partnersEl = buildPartnersLine(story.partners);

    var meta = document.createElement('div');
    meta.className = 'story__meta';
    meta.appendChild(badge);
    if (partnersEl) meta.appendChild(partnersEl);

    var title = document.createElement('h3');
    title.className = 'story__title';
    title.textContent = story.title;
    addHeadingPermalink(title, article.id, story.title);

    var body = document.createElement('div');
    body.className = 'story__body';
    body.innerHTML = renderMarkdown(story.body_markdown || '');

    article.appendChild(meta);
    article.appendChild(title);
    article.appendChild(body);

    var indicators = story.indicators || [];
    if (indicators.length > 0) {
      article.appendChild(buildIndicatorBlock(indicators, 'inline'));
    }

    if (story.iframe) {
      article.appendChild(buildIframe(story.iframe));
    }
    var buttonsEl = buildButtons(story.buttons);
    if (buttonsEl) {
      article.appendChild(buttonsEl);
    }

    return article;
  }

  /* --------------------------------------------------------------------
     Full-width card rows: a row of 2+ text-only stories presented as a
     breakout card grid instead of stacked single-column stories.
     -------------------------------------------------------------------- */

  function renderStoryCards(cardsBlock, theme, accent) {
    var style = cardsBlock.style === 'theme' ? 'theme' : 'light';

    var wrapper = document.createElement('article');
    wrapper.className = 'story story-cards story-cards--' + style + ' reveal';
    wrapper.style.setProperty('--story-accent', accent);

    var grid = document.createElement('div');
    grid.className = 'story-cards__grid';
    var cards = (cardsBlock.stories || []).map(function (story) {
      return renderCardStory(story, theme, accent);
    });
    grid.dataset.visibleCount = String(cards.length);
    cards.forEach(function (card) { grid.appendChild(card); });

    wrapper.appendChild(grid);
    return wrapper;
  }

  // A card never gets its own media column — it's a text-only presentation
  // regardless of what layout the story would otherwise resolve to — so
  // indicators always render as the compact inline strip, never standalone.
  function renderCardStory(story, theme, accent) {
    var article = document.createElement('article');
    article.className = 'story story--card';
    article.dataset.themeSlug = theme.slug;
    article.dataset.searchText = (story.title + ' ' + story.body_markdown).toLowerCase();
    article.dataset.partners = (story.partners || []).join('||');
    article.id = slugify(story.agency + '-' + story.slug);
    article.style.setProperty('--story-accent', accent);

    var badge = document.createElement('span');
    badge.className = 'theme-badge';
    badge.textContent = theme.name;

    var partnersEl = buildPartnersLine(story.partners);

    var meta = document.createElement('div');
    meta.className = 'story__meta';
    meta.appendChild(badge);
    if (partnersEl) meta.appendChild(partnersEl);

    var title = document.createElement('h3');
    title.className = 'story__title';
    title.textContent = story.title;
    addHeadingPermalink(title, article.id, story.title);

    var body = document.createElement('div');
    body.className = 'story__body';
    body.innerHTML = renderMarkdown(story.body_markdown || '');

    article.appendChild(meta);
    article.appendChild(title);
    article.appendChild(body);

    var indicators = story.indicators || [];
    if (indicators.length > 0) {
      article.appendChild(buildIndicatorBlock(indicators, 'inline'));
    }

    if (story.iframe) {
      article.appendChild(buildIframe(story.iframe));
    }
    var buttonsEl = buildButtons(story.buttons);
    if (buttonsEl) {
      article.appendChild(buttonsEl);
    }

    return article;
  }

  function renderStory(story, theme, accent, storyIndex) {
    var shownImages = (story.images || []).filter(function (img) { return img.show; });
    var layout = story.layout || 'text-only';

    var article = document.createElement('article');
    article.className = 'story story--' + layout + ' reveal';
    article.dataset.themeSlug = theme.slug;
    article.dataset.searchText = (story.title + ' ' + story.body_markdown).toLowerCase();
    article.dataset.partners = (story.partners || []).join('||');
    article.id = slugify(story.agency + '-' + story.slug);
    article.style.setProperty('--story-accent', accent);

    var badge = document.createElement('span');
    badge.className = 'theme-badge';
    badge.textContent = theme.name;

    var partnersEl = buildPartnersLine(story.partners);

    var meta = document.createElement('div');
    meta.className = 'story__meta';
    meta.appendChild(badge);
    if (partnersEl) meta.appendChild(partnersEl);

    var title = document.createElement('h3');
    title.className = 'story__title';
    title.textContent = story.title;
    addHeadingPermalink(title, article.id, story.title);

    var body = document.createElement('div');
    body.className = 'story__body';
    body.innerHTML = renderMarkdown(story.body_markdown || '');

    var textBlock = document.createElement('div');
    textBlock.className = 'story__text';
    textBlock.appendChild(meta);
    textBlock.appendChild(title);
    textBlock.appendChild(body);

    var indicators = story.indicators || [];
    var hasIndicators = indicators.length > 0;

    // Images + indicators: a compact horizontal stat strip between the
    // body copy and the buttons. Indicators with no images get their own
    // media column instead (handled in the split/split-reverse branch).
    if (hasIndicators && shownImages.length > 0) {
      textBlock.appendChild(buildIndicatorBlock(indicators, 'inline'));
    }

    if (story.iframe) {
      textBlock.appendChild(buildIframe(story.iframe));
    }
    var buttonsEl = buildButtons(story.buttons);
    if (buttonsEl) {
      textBlock.appendChild(buttonsEl);
    }

    if (layout === 'text-only') {
      article.appendChild(textBlock);
      if (hasIndicators) {
        article.appendChild(buildIndicatorBlock(indicators, 'standalone'));
      }
    } else if (layout === 'split' || layout === 'split-reverse') {
      var grid = document.createElement('div');
      grid.className = 'story__grid';
      var media = document.createElement('div');
      media.className = 'story__media';
      if (shownImages.length > 0) {
        shownImages.forEach(function (_, i) { media.appendChild(buildMediaFrame(shownImages, i, 'split')); });
      } else if (hasIndicators) {
        media.appendChild(buildIndicatorBlock(indicators, 'standalone'));
      }
      grid.appendChild(textBlock);
      grid.appendChild(media);
      article.appendChild(grid);
    } else if (layout === 'gallery') {
      article.appendChild(textBlock);
      var galleryMedia = document.createElement('div');
      galleryMedia.className = 'story__media';
      if (FEATURE_FLAGS.gallery_tint) {
        galleryMedia.classList.add('gallery-tint');
      }
      shownImages.forEach(function (_, i) { galleryMedia.appendChild(buildMediaFrame(shownImages, i, 'gallery')); });
      var galleryBreakout = document.createElement('div');
      galleryBreakout.className = 'story__gallery-breakout';
      galleryBreakout.appendChild(galleryMedia);
      article.appendChild(galleryBreakout);
    } else if (layout === 'stacked') {
      article.appendChild(textBlock);
      var stackedMedia = document.createElement('div');
      stackedMedia.className = 'story__media story__media--stacked';
      shownImages.forEach(function (_, i) { stackedMedia.appendChild(buildMediaFrame(shownImages, i, 'stacked')); });
      article.appendChild(stackedMedia);
    } else if (layout === 'filmstrip') {
      article.appendChild(textBlock);
      var featured = document.createElement('div');
      featured.className = 'story__featured';
      featured.appendChild(buildMediaFrame(shownImages, 0, 'filmstrip'));
      article.appendChild(featured);
      var strip = document.createElement('div');
      strip.className = 'story__filmstrip';
      shownImages.forEach(function (_, i) { strip.appendChild(buildMediaFrame(shownImages, i, 'filmstrip')); });
      article.appendChild(strip);
    }

    if (DRAFT_REQUESTED && story.unused_images && story.unused_images.length) {
      article.appendChild(buildUnusedTray(story.unused_images));
    }

    if (DRAFT_REQUESTED && story.missing_url_placeholder) {
      var draftNote = document.createElement('p');
      draftNote.className = 'draft-note';
      draftNote.textContent = 'Draft: this story has a URL placeholder — add a real application/resource link in story.md.';
      article.appendChild(draftNote);
    }

    return article;
  }

  function buildPartnersLine(partners) {
    if (partners && partners.length) {
      var p = document.createElement('p');
      p.className = 'story__partners';
      p.textContent = 'Partners: ' + partners.join(', ');
      return p;
    }
    if (FEATURE_FLAGS.show_partner_placeholders) {
      var placeholder = document.createElement('p');
      placeholder.className = 'story__partners story__partners--placeholder';
      placeholder.textContent = 'Partners: [Add partner organizations]';
      return placeholder;
    }
    return null;
  }

  function buildMediaFrame(images, idx, layoutContext) {
    var img = images[idx];
    var wrap = document.createElement('div');
    wrap.className = 'media-frame-wrap';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'media-frame';
    btn.setAttribute('aria-label', 'Open image viewer' + (img.caption ? ': ' + img.caption : ''));
    btn.addEventListener('click', function () { openLightbox(images, idx); });

    var imgEl = document.createElement('img');
    imgEl.src = img.file;
    imgEl.alt = img.alt || '';
    imgEl.loading = 'lazy';

    if (layoutContext === 'gallery') {
      if (img.aspect_ratio) wrap.style.setProperty('--ar', img.aspect_ratio);
      // Never upscale beyond the image's natural pixel size, regardless of
      // how much width the justified-gallery row allocates.
      if (img.width) imgEl.style.maxWidth = img.width + 'px';
      if (img.height) imgEl.style.maxHeight = img.height + 'px';
    } else {
      // Split/stacked/filmstrip: preserve the image's true natural aspect
      // ratio (no cropping) and cap display width at its natural pixel
      // size so small images are never upscaled.
      if (img.width) wrap.style.setProperty('--natural-width', img.width + 'px');
    }
    btn.appendChild(imgEl);

    // Captions/credit render only inside the lightbox (openLightbox), never
    // inline on the page — this icon is the only on-page hint that clicking
    // an image opens it full-size with its caption.
    var expandIcon = document.createElement('span');
    expandIcon.className = 'media-frame__expand-icon';
    expandIcon.setAttribute('aria-hidden', 'true');
    var expandIconGlyph = document.createElement('i');
    expandIconGlyph.className = 'fa-solid fa-expand';
    expandIcon.appendChild(expandIconGlyph);
    btn.appendChild(expandIcon);

    if (DRAFT_REQUESTED && img.low_res && img.width && img.height) {
      var badge = document.createElement('span');
      badge.className = 'low-res-badge';
      badge.textContent = img.width + '\u00d7' + img.height + 'px';
      btn.appendChild(badge);
    }

    wrap.appendChild(btn);

    return wrap;
  }

  /* --------------------------------------------------------------------
     Animated numeric indicators (big-stat callouts)
     -------------------------------------------------------------------- */

  function formatIndicatorValue(data, value) {
    var numStr = data.format
      ? value.toLocaleString('en-US', { minimumFractionDigits: data.decimals, maximumFractionDigits: data.decimals })
      : value.toFixed(data.decimals);
    return (data.prefix || '') + numStr + (data.suffix || '');
  }

  function buildIndicatorBlock(indicators, variant) {
    var wrap = document.createElement('div');
    wrap.className = 'indicator-block indicator-block--' + variant;
    indicators.forEach(function (data) {
      wrap.appendChild(buildIndicator(data));
    });
    return wrap;
  }

  function buildIndicator(data) {
    var el = document.createElement('div');
    el.className = 'indicator';
    // Screen readers always get the real final value immediately, never
    // the mid-animation count-up.
    el.setAttribute('aria-label', formatIndicatorValue(data, data.value) + ' ' + data.label);

    var valueEl = document.createElement('span');
    valueEl.className = 'indicator__value';
    valueEl.setAttribute('aria-hidden', 'true');
    valueEl.textContent = formatIndicatorValue(data, reducedMotion ? data.value : 0);
    el.appendChild(valueEl);

    var labelEl = document.createElement('span');
    labelEl.className = 'indicator__label';
    labelEl.textContent = data.label;
    el.appendChild(labelEl);

    if (data.note) {
      var noteEl = document.createElement('span');
      noteEl.className = 'indicator__note';
      noteEl.textContent = data.note;
      el.appendChild(noteEl);
    }

    if (!reducedMotion) {
      indicatorAnimationQueue.push({ el: el, valueEl: valueEl, data: data });
    }

    return el;
  }

  function animateIndicator(item) {
    var duration = 1300;
    var startTime = null;

    function tick(timestamp) {
      if (startTime === null) startTime = timestamp;
      var t = Math.min((timestamp - startTime) / duration, 1);
      var eased = 1 - Math.pow(1 - t, 3);
      item.valueEl.textContent = formatIndicatorValue(item.data, item.data.value * eased);
      if (t < 1) {
        requestAnimationFrame(tick);
      } else {
        item.valueEl.textContent = formatIndicatorValue(item.data, item.data.value);
      }
    }

    requestAnimationFrame(tick);
  }

  function wireIndicatorAnimations() {
    if (!indicatorAnimationQueue.length) return;

    if (!('IntersectionObserver' in window)) {
      indicatorAnimationQueue.forEach(function (item) {
        item.valueEl.textContent = formatIndicatorValue(item.data, item.data.value);
      });
      return;
    }

    var byEl = new Map();
    indicatorAnimationQueue.forEach(function (item) { byEl.set(item.el, item); });

    var observer = new IntersectionObserver(function (entries, obs) {
      entries.forEach(function (entry) {
        if (!entry.isIntersecting) return;
        var item = byEl.get(entry.target);
        if (item) {
          animateIndicator(item);
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.3 });

    indicatorAnimationQueue.forEach(function (item) { observer.observe(item.el); });
  }

  function buildButtons(buttons) {
    if (!buttons || !buttons.length) return null;
    var wrap = document.createElement('div');
    wrap.className = 'story__buttons';
    buttons.forEach(function (b) {
      var a = document.createElement('a');
      a.href = b.url;
      a.className = 'btn' + (b.style === 'green' ? ' btn-green' : '');
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.appendChild(document.createTextNode(b.label));
      var icon = document.createElement('i');
      icon.className = 'fa-solid fa-arrow-up-right-from-square';
      icon.setAttribute('aria-hidden', 'true');
      a.appendChild(icon);
      wrap.appendChild(a);
    });
    return wrap;
  }

  function buildIframe(iframeCfg) {
    var wrap = document.createElement('div');
    wrap.className = 'iframe-embed';

    var aspectClass = iframeCfg.aspect === '4/3' ? 'iframe-embed__frame--4-3' : 'iframe-embed__frame--16-9';
    var frameWrap = document.createElement('div');
    frameWrap.className = 'iframe-embed__frame ' + aspectClass;

    var iframe = document.createElement('iframe');
    iframe.src = iframeCfg.url;
    iframe.title = iframeCfg.title || 'Embedded content';
    iframe.loading = 'lazy';
    frameWrap.appendChild(iframe);
    wrap.appendChild(frameWrap);

    var bar = document.createElement('div');
    bar.className = 'iframe-embed__bar';
    var link = document.createElement('a');
    link.href = iframeCfg.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'Open in new tab \u2197';
    bar.appendChild(link);
    wrap.appendChild(bar);

    return wrap;
  }

  /* --------------------------------------------------------------------
     Lightbox (native <dialog>)
     -------------------------------------------------------------------- */

  function wireLightbox() {
    var dialog = document.getElementById('lightbox');
    document.getElementById('lightbox-close').addEventListener('click', function () { dialog.close(); });
    document.getElementById('lightbox-prev').addEventListener('click', function () { stepLightbox(-1); });
    document.getElementById('lightbox-next').addEventListener('click', function () { stepLightbox(1); });

    dialog.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') stepLightbox(-1);
      if (e.key === 'ArrowRight') stepLightbox(1);
      // Escape is handled natively by <dialog>.
    });

    dialog.addEventListener('click', function (e) {
      var rect = dialog.getBoundingClientRect();
      var inBounds =
        e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
      if (!inBounds) dialog.close();
    });
  }

  function openLightbox(images, index) {
    currentLightboxImages = images;
    currentLightboxIndex = index;
    renderLightboxFrame();
    var dialog = document.getElementById('lightbox');
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    }
  }

  function stepLightbox(delta) {
    if (!currentLightboxImages.length) return;
    currentLightboxIndex = (currentLightboxIndex + delta + currentLightboxImages.length) % currentLightboxImages.length;
    renderLightboxFrame();
  }

  function renderLightboxFrame() {
    var img = currentLightboxImages[currentLightboxIndex];
    var imageEl = document.getElementById('lightbox-image');
    imageEl.src = img.file;
    imageEl.alt = img.alt || '';

    var captionEl = document.getElementById('lightbox-caption');
    captionEl.innerHTML = '';
    if (img.caption) {
      var capSpan = document.createElement('span');
      capSpan.textContent = img.caption;
      captionEl.appendChild(capSpan);
    }
    if (img.credit) {
      var creditSpan = document.createElement('span');
      creditSpan.className = 'lightbox__credit';
      creditSpan.textContent = 'Credit: ' + img.credit;
      captionEl.appendChild(creditSpan);
    }

    document.getElementById('lightbox-counter').textContent =
      (currentLightboxIndex + 1) + ' of ' + currentLightboxImages.length;

    var multi = currentLightboxImages.length > 1;
    document.getElementById('lightbox-prev').style.display = multi ? '' : 'none';
    document.getElementById('lightbox-next').style.display = multi ? '' : 'none';
  }

  /* --------------------------------------------------------------------
     Draft Mode
     -------------------------------------------------------------------- */

  function renderDraftBanner(unplacedStories) {
    var banner = document.getElementById('draft-banner');
    banner.hidden = false;
    document.getElementById('draft-banner-summary').textContent =
      'Draft Mode \u2014 ' + unplacedStories.length + (unplacedStories.length === 1 ? ' unplaced story' : ' unplaced stories');

    var toggle = document.getElementById('draft-banner-toggle');
    var body = document.getElementById('draft-banner-body');

    function toggleBody() {
      var isOpen = !body.hidden;
      body.hidden = isOpen;
      toggle.setAttribute('aria-expanded', String(!isOpen));
    }
    toggle.addEventListener('click', toggleBody);
    toggle.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleBody();
      }
    });

    if (!unplacedStories.length) {
      body.innerHTML = '<p>Every story in assets/ is placed in report.yaml.</p>';
      return;
    }

    var ul = document.createElement('ul');
    unplacedStories.forEach(function (story) {
      var yamlSnippet = '      - agency: ' + story.agency + '\n        slug: ' + story.slug;
      var li = document.createElement('li');
      li.innerHTML =
        '<strong>' + escapeHtml(story.agency) + '/' + escapeHtml(story.slug) + '</strong> \u2014 "' +
        escapeHtml(story.title) + '" <code>' + escapeHtml(yamlSnippet) + '</code>';

      var copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'copy-yaml';
      copyBtn.textContent = 'Copy YAML';
      copyBtn.addEventListener('click', function () {
        navigator.clipboard.writeText(yamlSnippet).then(function () {
          copyBtn.textContent = 'Copied!';
          setTimeout(function () { copyBtn.textContent = 'Copy YAML'; }, 1500);
        });
      });
      li.appendChild(copyBtn);
      ul.appendChild(li);
    });

    body.innerHTML = '';
    body.appendChild(ul);
  }

  function buildUnusedTray(unusedImages) {
    var details = document.createElement('details');
    details.className = 'unused-tray';
    var summary = document.createElement('summary');
    summary.textContent = 'Unused images (' + unusedImages.length + ')';
    details.appendChild(summary);

    var grid = document.createElement('div');
    grid.className = 'unused-tray__grid';
    unusedImages.forEach(function (ui) {
      var item = document.createElement('div');
      item.className = 'unused-tray__item';
      var img = document.createElement('img');
      img.src = ui.file;
      img.alt = '';
      img.loading = 'lazy';
      var span = document.createElement('span');
      span.textContent = ui.file.split('/').pop() + ' (' + ui.reason + ')';
      item.appendChild(img);
      item.appendChild(span);
      grid.appendChild(item);
    });
    details.appendChild(grid);
    return details;
  }

  /* --------------------------------------------------------------------
     Scroll reveal + sticky nav active state
     -------------------------------------------------------------------- */

  function observeReveals() {
    var items = document.querySelectorAll('.reveal');
    if (reducedMotion || !('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('is-visible'); });
      return;
    }
    var observer = new IntersectionObserver(function (entries, obs) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          obs.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    items.forEach(function (el) { observer.observe(el); });
  }

  function wireStickyNavObserver() {
    var sections = document.querySelectorAll('.theme-section');
    var navLinks = document.querySelectorAll('.theme-nav a');
    if (!sections.length || !('IntersectionObserver' in window)) return;

    var linkBySlug = new Map();
    navLinks.forEach(function (a) { linkBySlug.set(a.dataset.themeSlug, a); });

    var observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          navLinks.forEach(function (a) { a.classList.remove('is-active'); });
          var link = linkBySlug.get(entry.target.id);
          if (link) link.classList.add('is-active');
        }
      });
    }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });

    sections.forEach(function (s) { observer.observe(s); });
  }

  function scrollToInitialHash() {
    // Content renders after an async fetch, so the browser's automatic
    // scroll-to-fragment on page load fires too early (the target doesn't
    // exist yet). Re-run it once the theme sections are in the DOM.
    if (!window.location.hash) return;
    var target = document.getElementById(window.location.hash.slice(1));
    if (target) {
      target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    }
  }

  /* Toggles .has-overflow-right on the fade wrapper so the right-edge fade
     only shows while there is theme-nav content still hidden off-screen to
     the right, and disappears once scrolled all the way to the end. */
  function wireThemeNavFade() {
    var scroller = document.getElementById('theme-nav-scroll');
    var wrap = document.getElementById('theme-nav-fade-wrap');
    if (!scroller || !wrap) return;

    function update() {
      var hiddenRight = scroller.scrollWidth - scroller.scrollLeft - scroller.clientWidth;
      wrap.classList.toggle('has-overflow-right', hiddenRight > 1);
    }

    scroller.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  }

  function wireReturnToTop() {
    var link = document.getElementById('return-to-top-link');
    if (!link) return;
    link.addEventListener('click', function (e) {
      e.preventDefault();
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    });
  }

  /* --------------------------------------------------------------------
     Minimal Markdown -> HTML (headings, bold, italic, links, lists, paragraphs)
     -------------------------------------------------------------------- */

  function renderMarkdown(md) {
    var lines = md.split('\n');
    var html = '';
    var inList = false;
    var paraBuffer = [];

    function flushPara() {
      if (paraBuffer.length) {
        html += '<p>' + inlineMd(paraBuffer.join(' ')) + '</p>';
        paraBuffer = [];
      }
    }

    lines.forEach(function (rawLine) {
      var line = rawLine.trim();
      if (line === '') {
        flushPara();
        if (inList) { html += '</ul>'; inList = false; }
        return;
      }

      var headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        flushPara();
        if (inList) { html += '</ul>'; inList = false; }
        // Heading levels are already normalized to h4/h5/h6 server-side by
        // scripts/build_content.py, so the hash count maps directly.
        var level = Math.min(headingMatch[1].length, 6);
        html += '<h' + level + '>' + inlineMd(headingMatch[2]) + '</h' + level + '>';
        return;
      }

      var listMatch = line.match(/^[-*]\s+(.*)$/);
      if (listMatch) {
        flushPara();
        if (!inList) { html += '<ul>'; inList = true; }
        html += '<li>' + inlineMd(listMatch[1]) + '</li>';
        return;
      }

      paraBuffer.push(line);
    });

    flushPara();
    if (inList) html += '</ul>';
    return html;
  }

  function inlineMd(text) {
    return escapeHtml(text)
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (_, label, url) {
        return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
      })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function slugify(str) {
    return String(str).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function renderFetchError(err) {
    var main = document.getElementById('theme-sections');
    main.innerHTML =
      '<p class="editorial-container">Unable to load content from <code>data/report.json</code>. ' +
      'Run <code>py scripts/build_content.py</code> and reload. (' + escapeHtml(String(err)) + ')</p>';
    document.getElementById('hero-title').textContent = 'Vermont GIS Year in Review 2026';
  }
})();
