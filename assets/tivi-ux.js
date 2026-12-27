/* UX improvements for Tivi:
 * 1. Series seasons: auto-select on focus (no OK needed) + scroll section.detail-episodes
 *    to the top when navigating seasons so BOTH the season tabs AND episode list stay visible.
 * 2. Favorites tabs (TV / Films / Séries): auto-select on focus (no OK needed).
 * 3. Catalog toolbar: prevent truncation of "Date d'ajout" and "Playlist" dropdowns.
 * 4. Truly independent Films/Séries columns filling 100% of the viewport height via
 *    native CSS flex (zero JS height lag, zero dead bottom space):
 *    <main> is locked (overflow: hidden) and BOTH .catalog-categories and
 *    .catalog-results scroll completely independently.
 * 5. Back-to-top on Films / Séries: first Back after scrolling returns to the top of the
 *    grid (focus on first card); second Back at the top goes back to Home as usual.
 * 6. Uniform, jitter-free 5-column poster grid: every card has identical fixed height
 *    (locked 2:3 poster + fixed 2-line title + fixed 1-line date) so virtual-collection
 *    measures a single constant row step and never jumps or misaligns rows.
 */
(function () {
  'use strict';

  var style = document.createElement('style');
  style.id = 'tivi-ux-style';
  style.textContent =
    '.detail-episodes { margin-top: 12px !important; padding-top: 10px !important; scroll-margin-top: 16px; overflow-anchor: none; } ' +
    '.detail-episodes .section-title { margin-bottom: 10px !important; } ' +
    '.season-tabs { position: sticky; top: 0; z-index: 6; background: var(--tv-bg, #0e1116); padding: 8px 0 12px !important; margin-bottom: 12px !important; scroll-behavior: smooth; overflow-anchor: none; } ' +

    /* Catalog toolbar */
    '.catalog-filters { display: flex !important; flex-wrap: nowrap !important; gap: 14px !important; align-items: center !important; } ' +
    '.catalog-filters .catalog-search { width: 290px !important; max-width: 290px !important; flex: none !important; margin-right: 0 !important; } ' +
    '.catalog-filters > div, .catalog-filters label { max-width: none !important; flex: none !important; margin-right: 0 !important; } ' +
    '.catalog-filters .tv-select { width: auto !important; white-space: nowrap !important; } ' +
    '.catalog-filters [data-focus="catalog-sort"] { min-width: 290px !important; } ' +
    '.catalog-filters [data-focus="catalog-playlist"] { min-width: 180px !important; } ' +

    /* Native flex full-height lock on <main> when inside Films / Séries */
    'main.tivi-catalog-open { display: flex !important; flex-direction: column !important; overflow: hidden !important; height: 100vh !important; max-height: 100vh !important; box-sizing: border-box !important; padding-bottom: 0 !important; } ' +
    'main.tivi-catalog-open > *:not(.catalog-body) { flex: none !important; } ' +
    'main.tivi-catalog-open > .catalog-body { flex: 1 1 0 !important; min-height: 0 !important; height: auto !important; display: flex !important; align-items: stretch !important; overflow: hidden !important; } ' +

    /* Independent category column (never moves when scrolling programs) */
    'main.tivi-catalog-open .catalog-categories { box-sizing: border-box !important; height: 100% !important; max-height: 100% !important; min-height: 0 !important; padding-bottom: 48px !important; overflow-y: auto !important; overscroll-behavior: none !important; overflow-anchor: none !important; position: relative !important; top: auto !important; flex: none !important; scrollbar-width: none !important; } ' +
    '.catalog-categories::-webkit-scrollbar { display: none !important; } ' +
    '.catalog-categories button { scroll-margin: 16px 0 !important; } ' +

    /* Independent programs grid column (its own scroll container for virtual-collection) */
    'main.tivi-catalog-open .catalog-results { box-sizing: border-box !important; height: 100% !important; max-height: 100% !important; min-height: 0 !important; min-width: 0 !important; flex: 1 !important; overflow-y: auto !important; overflow-x: hidden !important; overscroll-behavior: none !important; overflow-anchor: none !important; padding: 0 14px 64px 14px !important; scrollbar-width: none !important; } ' +
    'main.tivi-catalog-open .catalog-results::-webkit-scrollbar { display: none !important; } ' +

    /* Uniform, rock-solid 5-column poster grid (zero jitter with virtual-collection) */
    '.catalog-results .poster-grid { display: grid !important; grid-template-columns: repeat(5, minmax(0, 1fr)) !important; column-gap: var(--tv-card-gap, 24px) !important; row-gap: 28px !important; align-items: start !important; justify-items: stretch !important; margin: 0 !important; padding: 12px 0 0 0 !important; } ' +
    '.catalog-results .poster-card { display: flex !important; flex-direction: column !important; align-items: stretch !important; justify-content: flex-start !important; width: 100% !important; min-width: 0 !important; margin: 0 !important; padding: 0 !important; box-sizing: border-box !important; text-align: left !important; scroll-margin-top: 24px !important; scroll-margin-bottom: 56px !important; transform-origin: center center !important; transition: opacity 0.14s ease-out, transform 0.14s ease-out !important; } ' +
    '.catalog-results .poster-card:focus { transform: scale(1.04) !important; z-index: 5 !important; } ' +
    '.catalog-results .poster-card .poster-art { width: 100% !important; height: 0 !important; padding-top: 150% !important; margin: 0 0 10px 0 !important; flex: none !important; position: relative !important; overflow: hidden !important; border-radius: 6px !important; } ' +
    '.catalog-results .poster-card .poster-art img { position: absolute !important; top: 0 !important; left: 0 !important; width: 100% !important; height: 100% !important; object-fit: cover !important; } ' +
    '.catalog-results .poster-card .poster-art small { position: absolute !important; bottom: 12px !important; left: 12px !important; margin: 0 !important; display: inline-block !important; } ' +
    '.catalog-results .poster-card > strong { display: -webkit-box !important; -webkit-line-clamp: 2 !important; -webkit-box-orient: vertical !important; white-space: normal !important; overflow: hidden !important; text-overflow: ellipsis !important; line-height: 1.22em !important; height: 2.44em !important; min-height: 2.44em !important; max-height: 2.44em !important; margin: 0 !important; padding: 0 !important; flex: none !important; } ' +
    '.catalog-results .poster-card > .muted, .catalog-results .poster-card > small, .catalog-results .poster-card > time { display: block !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; line-height: 1.3em !important; height: 1.3em !important; margin: 4px 0 0 0 !important; padding: 0 !important; flex: none !important; position: static !important; } ' +
    'main, .detail-page, .episode-list, .episodes { overflow-anchor: none !important; } ' +
    '.season-tabs button, .favorite-types button { transition: background 0.12s ease, color 0.12s ease; }';
  (document.head || document.documentElement).appendChild(style);

  function syncCatalogClass() {
    var mainEl = document.querySelector('main');
    if (!mainEl) return;
    var hasBody = !!document.querySelector('.catalog-body');
    if (hasBody) {
      if (!mainEl.classList.contains('tivi-catalog-open')) {
        mainEl.classList.add('tivi-catalog-open');
      }
      if (mainEl.scrollTop !== 0) mainEl.scrollTop = 0;
    } else if (mainEl.classList.contains('tivi-catalog-open')) {
      mainEl.classList.remove('tivi-catalog-open');
    }
  }

  function isBackKey(ev) {
    return ev.key === 'Escape' || ev.key === 'GoBack' || ev.key === 'BrowserBack' ||
      ev.keyCode === 27 || ev.keyCode === 461 || ev.keyCode === 10009;
  }

  /* Reset grid scroll to top when switching category. */
  document.addEventListener('click', function (ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('.catalog-categories button') : null;
    if (!el) return;
    var results = document.querySelector('.catalog-results');
    if (results) results.scrollTop = 0;
  }, true);

  var timer = null;
  document.addEventListener('focusin', function (ev) {
    var el = ev.target;
    if (!el || el.tagName !== 'BUTTON') return;
    var catBox = el.closest('.catalog-categories');
    if (catBox) {
      var cRect = catBox.getBoundingClientRect();
      var eRect = el.getBoundingClientRect();
      var buttons = catBox.querySelectorAll('button:not(:disabled)');
      var isLast = buttons.length && el === buttons[buttons.length - 1];
      if (isLast) {
        catBox.scrollTop = catBox.scrollHeight;
      } else if (eRect.bottom > cRect.bottom - 20) {
        catBox.scrollTop += (eRect.bottom - cRect.bottom) + 20;
      } else if (eRect.top < cRect.top + 14) {
        catBox.scrollTop -= (cRect.top - eRect.top) + 14;
      }
      return;
    }

    if (el.disabled) return;
    var isSeason = el.matches('.season-tabs button[data-focus^="season:"]');
    var isFavTab = el.matches('.favorite-types button[data-focus^="favorites:"]');
    if (!isSeason && !isFavTab) return;

    if (isSeason) {
      var section = el.closest('section.detail-episodes');
      if (section) {
        try { section.scrollIntoView({block: 'start', behavior: 'smooth'}); } catch (e) {}
      }
    }

    if (el.getAttribute('aria-pressed') === 'true') return;
    if (timer) clearTimeout(timer);
    var focusKey = el.getAttribute('data-focus');
    timer = setTimeout(function () {
      timer = null;
      var current = document.activeElement;
      if (!current || current.getAttribute('data-focus') !== focusKey) return;
      if (current.disabled || current.getAttribute('aria-pressed') === 'true') return;

      current.click();
      setTimeout(function () {
        var again = document.querySelector('button[data-focus="' + focusKey + '"]');
        if (again && !again.disabled && document.activeElement !== again) {
          try { again.focus({preventScroll: true}); } catch (e) {}
        }
        if (isSeason && again) {
          var sec = again.closest('section.detail-episodes');
          if (sec) {
            try { sec.scrollIntoView({block: 'start', behavior: 'auto'}); } catch (e) {}
          }
        }
      }, 35);
    }, isSeason ? 120 : 90);
  }, true);

  window.addEventListener('keydown', function (ev) {
    /* 1. Back-to-top inside independent .catalog-results before returning to Home. */
    if (isBackKey(ev)) {
      var cur = document.activeElement;
      var results = document.querySelector('.catalog-results');
      if (results && (!cur || results.contains(cur) || cur === document.body)) {
        var idxAttr = cur && cur.getAttribute ? cur.getAttribute('data-virtual-index') : null;
        var isNotFirst = idxAttr !== null && idxAttr !== '0';
        if (results.scrollTop > 10 || isNotFirst) {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          if (cur && cur.blur) { try { cur.blur(); } catch (e) {} }
          results.scrollTop = 0;
          try { results.dispatchEvent(new Event('scroll')); } catch (e) {}
          var tries = 0;
          var focusTop = function () {
            results.scrollTop = 0;
            var zero = results.querySelector('[data-virtual-index="0"]');
            if (zero && zero.focus) {
              try { zero.focus({preventScroll: true}); } catch (e) {}
              results.scrollTop = 0;
              return;
            }
            if (++tries < 20) {
              setTimeout(focusTop, 20);
            } else {
              var first = results.querySelector('button, [data-focus]');
              if (first && first.focus) {
                try { first.focus({preventScroll: true}); } catch (e) {}
              }
            }
          };
          focusTop();
          return;
        }
      }
    }

    /* 2. Stop Down/Up from escaping at the ends of .catalog-categories. */
    var isDown = ev.key === 'ArrowDown' || ev.keyCode === 40;
    var isUp = ev.key === 'ArrowUp' || ev.keyCode === 38;
    if (!isDown && !isUp) return;
    var active = document.activeElement;
    if (!active) return;
    var catBox = active.closest('.catalog-categories');
    if (!catBox) return;

    var buttons = catBox.querySelectorAll('button:not(:disabled)');
    if (!buttons.length) return;
    if (isDown && active === buttons[buttons.length - 1]) {
      ev.preventDefault();
      ev.stopPropagation();
      catBox.scrollTop = catBox.scrollHeight;
      return;
    }
    if (isUp && active === buttons[0]) {
      ev.preventDefault();
      ev.stopPropagation();
      catBox.scrollTop = 0;
    }
  }, true);

  if (document.body) {
    syncCatalogClass();
    new MutationObserver(syncCatalogClass).observe(document.body, {childList: true, subtree: true});
  } else {
    document.addEventListener('DOMContentLoaded', function () {
      syncCatalogClass();
      new MutationObserver(syncCatalogClass).observe(document.body, {childList: true, subtree: true});
    });
  }
})();
