import './style.css';
import { TerrariumScene } from './terrarium3d.js';

const EDIT_TOKEN_STORAGE_KEY = 'terrarium_edit_tokens_v1';

function loadSavedTokens() {
  try {
    return JSON.parse(localStorage.getItem(EDIT_TOKEN_STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function saveTokenForSlug(slug, token) {
  const tokens = loadSavedTokens();
  tokens[slug] = token;
  localStorage.setItem(EDIT_TOKEN_STORAGE_KEY, JSON.stringify(tokens));
}

function getSlugFromUrl() {
  const m = window.location.pathname.match(/^\/t\/([a-z0-9-]+)$/);
  return m ? m[1] : 'maris-moss-tank';
}

const state = {
  slug: getSlugFromUrl(),
  terrarium: null,
  catalog: [],
  catalogById: new Map(),
  ownerMode: false,
  editToken: null,
  selectedInstanceId: null,
  activeCategory: 'all',
  readyOnly: false,
  lastSearchResults: [],
  lastUpstreamError: null,
  lastSearchExplore: false,
  searchAbortController: null,
  searchDebounceTimer: null,
  modalContext: null // { type: 'placed', instanceId } | { type: 'catalog', item }
};

// DOM references
const stageEl = document.getElementById('canvas-stage');
const titleEl = document.getElementById('terrarium-title');
const metaEl = document.getElementById('terrarium-meta');
const modeBadgeEl = document.getElementById('mode-badge');
const toggleModeBtn = document.getElementById('toggle-mode-btn');
const copyShareBtn = document.getElementById('copy-share-btn');
const newTerrariumBtn = document.getElementById('new-terrarium-btn');
const openSearchBtn = document.getElementById('open-search-btn');
const specimenDockEl = document.getElementById('specimen-dock');
const toastEl = document.getElementById('toast');

// Search drawer refs
const drawerBackdrop = document.getElementById('drawer-backdrop');
const searchDrawer = document.getElementById('search-drawer');
const closeSearchBtn = document.getElementById('close-search-btn');
const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const categoryPills = document.getElementById('category-pills');
const readyOnlyBtn = document.getElementById('ready-only-btn');
const searchStatus = document.getElementById('search-status');
const searchResultsEl = document.getElementById('search-results');

// Field Card modal refs
const fieldBackdrop = document.getElementById('field-modal-backdrop');
const fcCloseBtn = document.getElementById('fc-close-btn');
const fcCommonName = document.getElementById('fc-common-name');
const fcScientific = document.getElementById('fc-scientific');
const fcPhoto = document.getElementById('fc-photo');
const fcPhotoEmpty = document.getElementById('fc-photo-empty');
const fcPhotoCredit = document.getElementById('fc-photo-credit');
const fcSummary = document.getElementById('fc-summary');
const fcQuickChips = document.getElementById('fc-quick-chips');
const fcTabsEl = document.getElementById('fc-tabs');
const fcPanels = {
  overview: document.getElementById('fc-panel-overview'),
  taxonomy: document.getElementById('fc-panel-taxonomy'),
  sources: document.getElementById('fc-panel-sources')
};
const fcTraitSection = document.getElementById('fc-trait-section');
const fcTraitTitle = document.getElementById('fc-trait-title');
const fcTraitBody = document.getElementById('fc-trait-body');
const fcTaxonomySteps = document.getElementById('fc-taxonomy-steps');
const fcTaxonomicNote = document.getElementById('fc-taxonomic-note');
const fcRemoveBtn = document.getElementById('fc-remove-specimen-btn');
const fcOwnerFooter = document.getElementById('fc-owner-footer');
const fcAddSection = document.getElementById('fc-add-section');
const fcAddAvailWrap = document.getElementById('fc-add-available-wrap');
const fcAddUnavailWrap = document.getElementById('fc-add-unavailable-wrap');
const fcAddToTankBtn = document.getElementById('fc-add-to-tank-btn');
const fcHabitat = document.getElementById('fc-habitat');
const fcSourceBadge = document.getElementById('fc-source-badge');
const fcSourcesList = document.getElementById('fc-sources-list');
const fcCommunityNote = document.getElementById('fc-community-note');

// New terrarium modal refs
const newModalBackdrop = document.getElementById('new-modal-backdrop');
const newCloseBtn = document.getElementById('new-close-btn');
const newTerrariumForm = document.getElementById('new-terrarium-form');
const newTitleInput = document.getElementById('new-title-input');
const newOwnerInput = document.getElementById('new-owner-input');
const newBioInput = document.getElementById('new-bio-input');

let toastTimer = null;
function showToast(msg, options = {}) {
  const { actionLabel = null, onAction = null, duration = 2800 } = options;
  toastEl.innerHTML = '';

  const textSpan = document.createElement('span');
  textSpan.textContent = msg;
  toastEl.appendChild(textSpan);

  if (actionLabel && typeof onAction === 'function') {
    const actionBtn = document.createElement('button');
    actionBtn.type = 'button';
    actionBtn.className = 'toast-action-btn';
    actionBtn.textContent = actionLabel;
    actionBtn.addEventListener('click', async () => {
      clearTimeout(toastTimer);
      toastEl.classList.add('hidden');
      await onAction();
    });
    toastEl.appendChild(actionBtn);
  }

  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), duration);
}

const scene3d = new TerrariumScene(stageEl, {
  onSelectSpecimen(instanceId) {
    state.selectedInstanceId = instanceId;
    renderDock();
    if (instanceId) {
      openPlacedFieldCard(instanceId);
    } else if (state.modalContext && state.modalContext.type === 'placed') {
      closeFieldCard();
    }
  }
});

function renderHeader() {
  if (!state.terrarium) return;
  const count = state.terrarium.specimens.length;
  titleEl.textContent = state.terrarium.title;
  metaEl.textContent = `by ${state.terrarium.ownerName} • ${count} specimen${count === 1 ? '' : 's'}`;

  if (state.ownerMode && state.editToken) {
    modeBadgeEl.textContent = 'Owner Mode';
    modeBadgeEl.classList.add('is-owner');
    toggleModeBtn.textContent = 'View as Visitor';
  } else {
    modeBadgeEl.textContent = 'Public View';
    modeBadgeEl.classList.remove('is-owner');
    toggleModeBtn.textContent =
      state.editToken || state.terrarium.isDemo ? 'Switch to Owner Mode' : 'Read-Only Share';
  }
}

function renderDock() {
  specimenDockEl.innerHTML = '';
  if (!state.terrarium) return;

  if (!state.terrarium.specimens.length) {
    const emptyChip = document.createElement('button');
    emptyChip.type = 'button';
    emptyChip.className = 'dock-chip dock-chip-empty';
    emptyChip.textContent = 'Empty tank — + Search Specimens';
    emptyChip.addEventListener('click', openSearchDrawer);
    specimenDockEl.appendChild(emptyChip);
    return;
  }

  const countsBySpecies = new Map();
  state.terrarium.specimens.forEach((spec) => {
    countsBySpecies.set(spec.speciesId, (countsBySpecies.get(spec.speciesId) || 0) + 1);
  });
  const seenBySpecies = new Map();

  state.terrarium.specimens.forEach((spec) => {
    const meta = state.catalogById.get(spec.speciesId);
    const baseName = meta ? meta.commonName : spec.speciesId;
    const totalOfSpecies = countsBySpecies.get(spec.speciesId) || 1;
    const indexOfSpecies = (seenBySpecies.get(spec.speciesId) || 0) + 1;
    seenBySpecies.set(spec.speciesId, indexOfSpecies);

    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'dock-chip';
    if (spec.instanceId === state.selectedInstanceId) chip.classList.add('is-selected');
    chip.textContent = totalOfSpecies > 1 ? `${baseName} #${indexOfSpecies}` : baseName;
    chip.addEventListener('click', () => {
      scene3d.selectSpecimen(spec.instanceId);
    });
    specimenDockEl.appendChild(chip);
  });
}

async function refreshSceneAndUi() {
  renderHeader();
  renderDock();
  if (state.terrarium) {
    await scene3d.syncSpecimens(state.terrarium.specimens, state.catalogById);
  }
}

async function loadInitialData() {
  const [catRes, terRes] = await Promise.all([
    fetch('/api/catalog').then((r) => r.json()),
    fetch(`/api/terrariums/${encodeURIComponent(state.slug)}`).then((r) => {
      if (!r.ok) throw new Error('Terrarium not found');
      return r.json();
    })
  ]);

  state.catalog = catRes.catalog || [];
  state.catalogById = new Map(state.catalog.map((c) => [c.id, c]));
  state.terrarium = terRes.terrarium;

  const savedTokens = loadSavedTokens();
  state.editToken = savedTokens[state.slug] || null;
  if (state.editToken) state.ownerMode = true;

  await refreshSceneAndUi();
  await runSearch('');
}

async function ensureOwnerToken() {
  if (state.editToken) return true;
  if (state.terrarium && state.terrarium.isDemo) {
    const res = await fetch('/api/demo-session');
    if (res.ok) {
      const data = await res.json();
      state.editToken = data.editToken;
      saveTokenForSlug(state.slug, data.editToken);
      return true;
    }
  }
  return false;
}

async function saveTerrariumChanges(updatedSpecimens) {
  if (!state.editToken) {
    showToast('Owner edit token required to save changes.');
    return false;
  }
  const res = await fetch(`/api/terrariums/${encodeURIComponent(state.slug)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'x-edit-token': state.editToken
    },
    body: JSON.stringify({ specimens: updatedSpecimens })
  });
  if (!res.ok) {
    showToast('Could not save changes.');
    return false;
  }
  const data = await res.json();
  state.terrarium = data.terrarium;
  await refreshSceneAndUi();
  return true;
}

// --- Search & Catalog Drawer ---
function openSearchDrawer() {
  drawerBackdrop.classList.remove('hidden');
  searchDrawer.classList.remove('hidden');
  searchInput.focus();
}

function closeSearchDrawer() {
  searchDrawer.classList.add('hidden');
  drawerBackdrop.classList.add('hidden');
}

function renderSearchSkeletons(count = 4) {
  searchResultsEl.innerHTML = '';
  for (let i = 0; i < count; i++) {
    const card = document.createElement('div');
    card.className = 'skeleton-card';
    card.setAttribute('aria-hidden', 'true');
    card.innerHTML = `
      <div class="skeleton-thumb"></div>
      <div class="skeleton-lines">
        <div class="skeleton-line skeleton-line-lg"></div>
        <div class="skeleton-line skeleton-line-sm"></div>
        <div class="skeleton-line skeleton-line-pill"></div>
      </div>
    `;
    searchResultsEl.appendChild(card);
  }
}

async function runSearch(query, { explore = false } = {}) {
  clearTimeout(state.searchDebounceTimer);
  if (state.searchAbortController) {
    state.searchAbortController.abort();
  }
  const controller = new AbortController();
  state.searchAbortController = controller;
  state.lastSearchExplore = explore;

  const isRemote = Boolean(query) || explore;
  searchStatus.textContent = explore
    ? `Exploring ${state.activeCategory} on iNaturalist...`
    : query
      ? `Searching iNaturalist for "${query}"...`
      : 'Starter catalog';

  let skeletonTimer = null;
  if (isRemote) {
    skeletonTimer = setTimeout(() => {
      if (!controller.signal.aborted) {
        renderSearchSkeletons(4);
      }
    }, 180);
  }

  try {
    const url = `/api/species/search?q=${encodeURIComponent(query)}&category=${encodeURIComponent(state.activeCategory)}${explore ? '&explore=1' : ''}`;
    const res = await fetch(url, { signal: controller.signal });
    const data = await res.json();
    clearTimeout(skeletonTimer);
    if (controller.signal.aborted) return;

    state.lastSearchResults = data.results || [];
    state.lastUpstreamError = data.upstreamError || null;
    renderSearchResults(state.lastSearchResults, state.lastUpstreamError, { query, explore });
  } catch (err) {
    clearTimeout(skeletonTimer);
    if (err && err.name === 'AbortError') return;
    searchStatus.textContent = 'Search failed — showing offline starter catalog.';
  }
}

function renderEmptySearchState({ query, explore, rawCount }) {
  const empty = document.createElement('div');
  empty.className = 'search-empty-card';

  const title = document.createElement('p');
  title.className = 'search-empty-title';
  const copy = document.createElement('p');
  copy.className = 'search-empty-copy';
  const actions = document.createElement('div');
  actions.className = 'search-empty-actions';

  const makeBtn = (label, primary, handler) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = primary ? 'game-btn game-btn-primary' : 'game-btn';
    btn.textContent = label;
    btn.addEventListener('click', handler);
    return btn;
  };

  if (state.readyOnly && rawCount > 0) {
    title.textContent = 'No 3D-ready matches here yet';
    copy.textContent = `${rawCount} verified taxon record${rawCount === 1 ? ' is' : 's are'} available in Field Guide mode.`;
    actions.appendChild(
      makeBtn('Show All Species', true, () => {
        state.readyOnly = false;
        readyOnlyBtn.setAttribute('aria-pressed', 'false');
        readyOnlyBtn.classList.remove('active');
        renderSearchResults(state.lastSearchResults, state.lastUpstreamError, { query, explore });
      })
    );
  } else if (!query && !explore && state.activeCategory !== 'all') {
    const catLabel =
      state.activeCategory.charAt(0).toUpperCase() + state.activeCategory.slice(1);
    title.textContent = `No ${catLabel.toLowerCase()} in starter set yet`;
    copy.textContent = `Search the live iNaturalist database to inspect verified ${catLabel.toLowerCase()} Field Cards.`;
    actions.appendChild(
      makeBtn(`Explore ${catLabel} on iNaturalist`, true, () => {
        runSearch('', { explore: true });
      })
    );
    actions.appendChild(
      makeBtn('Show All Categories', false, () => {
        state.activeCategory = 'all';
        categoryPills.querySelectorAll('.cat-pill').forEach((p) => {
          p.classList.toggle('active', p.dataset.cat === 'all');
        });
        runSearch('');
      })
    );
  } else {
    title.textContent = query ? `No matches for "${query}"` : 'No species found here';
    copy.textContent = 'Check your spelling or try a broader common or scientific name.';
    if (query) {
      actions.appendChild(
        makeBtn('Clear Search', true, () => {
          searchInput.value = '';
          runSearch('');
        })
      );
    }
    if (state.activeCategory !== 'all') {
      actions.appendChild(
        makeBtn('All Categories', false, () => {
          state.activeCategory = 'all';
          categoryPills.querySelectorAll('.cat-pill').forEach((p) => {
            p.classList.toggle('active', p.dataset.cat === 'all');
          });
          runSearch(searchInput.value.trim());
        })
      );
    }
  }

  empty.appendChild(title);
  empty.appendChild(copy);
  if (actions.children.length) empty.appendChild(actions);
  searchResultsEl.appendChild(empty);
}

function renderSearchResults(results, upstreamError, meta = {}) {
  const query = meta.query !== undefined ? meta.query : searchInput.value.trim();
  const explore = meta.explore !== undefined ? meta.explore : state.lastSearchExplore;
  const filtered = state.readyOnly ? results.filter((r) => r.available) : results;

  searchResultsEl.innerHTML = '';
  if (upstreamError) {
    searchStatus.textContent = `Offline starter catalog (${upstreamError})`;
  } else if (!filtered.length) {
    searchStatus.textContent = '0 shown';
    renderEmptySearchState({ query, explore, rawCount: results.length });
    return;
  } else {
    searchStatus.textContent = `${filtered.length} verified species`;
  }

  filtered.forEach((item) => {
    const card = document.createElement('div');
    card.className = 'result-card';
    card.tabIndex = 0;

    let thumb;
    if (item.photo && item.photo.squareUrl) {
      thumb = document.createElement('img');
      thumb.className = 'result-thumb';
      thumb.src = item.photo.squareUrl;
      thumb.alt = item.commonName;
    } else {
      thumb = document.createElement('div');
      thumb.className = 'result-thumb';
      thumb.textContent = item.available ? '3D' : 'Info';
    }

    const info = document.createElement('div');
    info.className = 'result-info';

    const nameEl = document.createElement('p');
    nameEl.className = 'result-name';
    nameEl.textContent = item.commonName;

    const sciEl = document.createElement('p');
    sciEl.className = 'result-sci';
    sciEl.textContent = item.scientificName;

    const badges = document.createElement('div');
    badges.className = 'result-badges';
    const badge = document.createElement('span');
    badge.className = item.available ? 'badge-avail' : 'badge-soon';
    badge.textContent = item.available ? 'Available in 3D' : '3D Specimen Coming Soon';
    badges.appendChild(badge);

    info.appendChild(nameEl);
    info.appendChild(sciEl);
    info.appendChild(badges);

    card.appendChild(thumb);
    card.appendChild(info);

    card.addEventListener('click', () => openCatalogFieldCard(item));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openCatalogFieldCard(item);
      }
    });
    searchResultsEl.appendChild(card);
  });
}

// --- Field Card Modal ---
async function openPlacedFieldCard(instanceId) {
  if (!state.terrarium) return;
  const spec = state.terrarium.specimens.find((s) => s.instanceId === instanceId);
  if (!spec) return;
  const meta = state.catalogById.get(spec.speciesId);
  if (!meta) return;

  closeSearchDrawer();
  state.modalContext = { type: 'placed', instanceId };
  fieldBackdrop.classList.add('is-docked');
  populateBaseFieldCard({
    commonName: meta.commonName,
    scientificName: `${meta.scientificName} ${meta.authorship || ''}`.trim(),
    taxonomy: meta.taxonomy,
    available: meta.available,
    taxonomicNote: meta.taxonomicNote,
    anatomy: meta.anatomy,
    traitSpotlight: meta.traitSpotlight || null,
    summary: meta.summary,
    habitat: meta.habitat,
    sources: meta.specialistSources || [],
    photo: meta.photo || null
  });

  fcAddSection.classList.add('hidden');
  if (state.ownerMode && state.editToken) {
    fcOwnerFooter.classList.remove('hidden');
  } else {
    fcOwnerFooter.classList.add('hidden');
  }

  setActiveFieldTab('overview');
  fieldBackdrop.classList.remove('hidden');
  await enrichFieldCardWithVerification(meta.scientificName, meta.inatTaxonId);
}

async function openCatalogFieldCard(item) {
  const curated = state.catalogById.get(item.id);
  state.modalContext = { type: 'catalog', item: curated || item };
  fieldBackdrop.classList.remove('is-docked');

  populateBaseFieldCard({
    commonName: item.commonName,
    scientificName: `${item.scientificName} ${item.authorship || ''}`.trim(),
    taxonomy: item.taxonomy,
    available: item.available,
    taxonomicNote: curated ? curated.taxonomicNote : null,
    anatomy: curated ? curated.anatomy : null,
    traitSpotlight: curated ? curated.traitSpotlight || null : null,
    summary: curated ? curated.summary : 'Fetching verified taxonomy & summary...',
    habitat: curated
      ? curated.habitat
      : 'General habitat lookup is curated per starter species (biome matching coming in Phase 2).',
    sources: curated ? curated.specialistSources : [{ label: 'iNaturalist', url: item.inatUrl }],
    photo: item.photo || (curated ? curated.photo || null : null)
  });

  fcOwnerFooter.classList.add('hidden');
  fcAddSection.classList.remove('hidden');
  if (item.available) {
    fcAddAvailWrap.classList.remove('hidden');
    fcAddUnavailWrap.classList.add('hidden');
  } else {
    fcAddAvailWrap.classList.add('hidden');
    fcAddUnavailWrap.classList.remove('hidden');
  }

  setActiveFieldTab('overview');
  fieldBackdrop.classList.remove('hidden');
  await enrichFieldCardWithVerification(item.scientificName, item.inatTaxonId);
}

function setActiveFieldTab(tabName) {
  fcTabsEl.querySelectorAll('.fc-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  Object.entries(fcPanels).forEach(([name, panelEl]) => {
    panelEl.classList.toggle('hidden', name !== tabName);
  });
}

function renderTaxonomySteps(lineageStr) {
  fcTaxonomySteps.innerHTML = '';
  const parts = String(lineageStr || '')
    .split(/[›>]/)
    .map((s) => s.trim())
    .filter(Boolean);

  parts.forEach((rank, idx) => {
    if (idx > 0) {
      const sep = document.createElement('span');
      sep.className = 'fc-tax-sep';
      sep.textContent = '›';
      fcTaxonomySteps.appendChild(sep);
    }
    const chip = document.createElement('span');
    chip.className = 'fc-tax-step';
    chip.textContent = rank;
    fcTaxonomySteps.appendChild(chip);
  });
}

function renderTraitSpotlight(spotlight) {
  if (!spotlight || !spotlight.title || !spotlight.curiosity) {
    fcTraitTitle.textContent = '';
    fcTraitBody.textContent = '';
    fcTraitSection.classList.add('hidden');
    return;
  }

  fcTraitTitle.textContent = spotlight.title;
  fcTraitBody.textContent = spotlight.curiosity;
  fcTraitSection.classList.remove('hidden');
}

function renderQuickChips(taxonomyStr, anatomyStr) {
  fcQuickChips.innerHTML = '';
  const chips = [];
  const ranks = String(taxonomyStr || '')
    .split(/[›>]/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (ranks.length >= 4) chips.push(`Order: ${ranks[3]}`);
  if (ranks.length >= 5) chips.push(`Family: ${ranks[4]}`);
  else if (ranks.length >= 3) chips.push(`Class: ${ranks[2]}`);

  const legMatch = String(anatomyStr || '').match(/\b(\d+)\s+(?:black\s+|banded\s+)?((?:jointed|thoracic)\s+)?legs\b/i);
  if (legMatch) {
    if (Number(legMatch[1]) === 0) {
      chips.push('Muscular foot');
    } else {
      chips.push(`${legMatch[1]} ${legMatch[2] || ''}legs`.replace(/\s+/g, ' '));
    }
  }

  chips.slice(0, 3).forEach((label) => {
    const span = document.createElement('span');
    span.className = 'fc-chip-tag';
    span.textContent = label;
    fcQuickChips.appendChild(span);
  });
}

function populateBaseFieldCard(data) {
  state.currentFieldAnatomy = data.anatomy || null;
  fcCommonName.textContent = data.commonName;
  fcScientific.textContent = data.scientificName;
  fcSummary.textContent = data.summary;
  fcHabitat.textContent = data.habitat;

  renderTaxonomySteps(data.taxonomy);
  renderTraitSpotlight(data.traitSpotlight);
  renderQuickChips(data.taxonomy, data.anatomy);

  if (data.taxonomicNote) {
    fcTaxonomicNote.textContent = data.taxonomicNote;
    fcTaxonomicNote.classList.remove('hidden');
  } else {
    fcTaxonomicNote.classList.add('hidden');
  }

  setFieldCardPhoto(data.photo || null);
  renderSourceLinks(data.sources || [], null);
}

function setFieldCardPhoto(photo) {
  if (photo && photo.url) {
    fcPhoto.src = photo.url;
    fcPhoto.alt = fcCommonName.textContent;
    fcPhoto.classList.remove('hidden');
    fcPhotoEmpty.classList.add('hidden');
    fcPhotoCredit.textContent = `Photo: ${photo.attribution} (${photo.licenseCode})`;
  } else {
    fcPhoto.classList.add('hidden');
    fcPhotoEmpty.classList.remove('hidden');
    fcPhotoCredit.textContent =
      'Photo: No open Creative Commons image returned (All Rights Reserved images are filtered out).';
  }
}

function renderSourceLinks(sources, communitySource) {
  fcSourcesList.innerHTML = '';
  const seen = new Set();
  sources.forEach((s) => {
    if (!s || !s.url || seen.has(s.url)) return;
    seen.add(s.url);
    const a = document.createElement('a');
    a.className = 'source-link';
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = `${s.label} ↗`;
    fcSourcesList.appendChild(a);
  });

  if (communitySource) {
    fcCommunityNote.textContent = `Summary text source: ${communitySource} (distinct from Catalogue of Life / GBIF taxonomy).`;
    fcCommunityNote.classList.remove('hidden');
  } else {
    fcCommunityNote.classList.add('hidden');
  }
}

async function enrichFieldCardWithVerification(scientificName, inatTaxonId) {
  fcSourceBadge.textContent = 'Verifying via Catalogue of Life / GBIF & iNaturalist...';
  try {
    const res = await fetch(
      `/api/species/verify?name=${encodeURIComponent(scientificName || '')}&inatId=${encodeURIComponent(inatTaxonId || '')}`
    );
    const data = await res.json();

    if (data.gbif) {
      fcScientific.textContent = data.gbif.scientificName || fcScientific.textContent;
      if (data.gbif.lineage) {
        renderTaxonomySteps(data.gbif.lineage);
        renderQuickChips(data.gbif.lineage, state.currentFieldAnatomy);
      }
      fcSourceBadge.textContent = `Catalogue of Life / GBIF: ${data.gbif.status || 'Verified'}`;
    } else {
      fcSourceBadge.textContent = 'Curated & iNaturalist taxon record';
    }

    if (data.inat && data.inat.photo) {
      setFieldCardPhoto(data.inat.photo);
    }

    if (!data.curated && data.inat && data.inat.communitySummary) {
      fcSummary.textContent = data.inat.communitySummary;
    }

    const mergedSources = [];
    if (data.curated && data.curated.specialistSources) {
      mergedSources.push(...data.curated.specialistSources);
    }
    if (data.gbif && data.gbif.url) {
      mergedSources.push({ label: 'Catalogue of Life / GBIF', url: data.gbif.url });
    }
    if (data.inat && data.inat.inatUrl) {
      mergedSources.push({ label: 'iNaturalist Taxon', url: data.inat.inatUrl });
    }
    if (data.inat && data.inat.wikipediaUrl) {
      mergedSources.push({ label: 'Wikipedia (Community)', url: data.inat.wikipediaUrl });
    }
    renderSourceLinks(mergedSources, data.inat ? data.inat.communitySummarySource : null);
  } catch {
    fcSourceBadge.textContent = 'Offline curated record';
  }
}

function closeFieldCard() {
  fieldBackdrop.classList.add('hidden');
  fieldBackdrop.classList.remove('is-docked');
  state.modalContext = null;
  if (state.selectedInstanceId) {
    scene3d.selectSpecimen(null);
  }
}

// --- Event Listeners ---
toggleModeBtn.addEventListener('click', async () => {
  if (!state.ownerMode) {
    const ok = await ensureOwnerToken();
    if (!ok) {
      showToast('This shared terrarium is read-only. Click "+ New Terrarium" to build your own!');
      return;
    }
    state.ownerMode = true;
    showToast('Owner Mode enabled — you can now add or remove specimens.');
  } else {
    state.ownerMode = false;
    showToast('Switched to Visitor View.');
  }
  renderHeader();
});

copyShareBtn.addEventListener('click', async () => {
  const shareUrl = `${window.location.origin}/t/${state.slug}`;
  try {
    await navigator.clipboard.writeText(shareUrl);
    showToast(`Copied share link: /t/${state.slug}`);
  } catch {
    showToast(`Share URL: ${shareUrl}`);
  }
});

openSearchBtn.addEventListener('click', openSearchDrawer);
closeSearchBtn.addEventListener('click', closeSearchDrawer);
drawerBackdrop.addEventListener('click', closeSearchDrawer);

searchInput.addEventListener('input', () => {
  clearTimeout(state.searchDebounceTimer);
  const query = searchInput.value.trim();
  state.searchDebounceTimer = setTimeout(() => {
    runSearch(query);
  }, 350);
});

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch(searchInput.value.trim());
});

categoryPills.addEventListener('click', (e) => {
  const btn = e.target.closest('.cat-pill');
  if (!btn) return;
  categoryPills.querySelectorAll('.cat-pill').forEach((p) => p.classList.remove('active'));
  btn.classList.add('active');
  state.activeCategory = btn.dataset.cat;
  runSearch(searchInput.value.trim());
});

readyOnlyBtn.addEventListener('click', () => {
  state.readyOnly = !state.readyOnly;
  readyOnlyBtn.setAttribute('aria-pressed', String(state.readyOnly));
  readyOnlyBtn.classList.toggle('active', state.readyOnly);
  renderSearchResults(state.lastSearchResults, state.lastUpstreamError);
});

fcTabsEl.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.fc-tab');
  if (!tabBtn) return;
  setActiveFieldTab(tabBtn.dataset.tab);
});

fcCloseBtn.addEventListener('click', closeFieldCard);
fieldBackdrop.addEventListener('click', (e) => {
  if (e.target === fieldBackdrop) closeFieldCard();
});

fcRemoveBtn.addEventListener('click', async () => {
  if (!state.modalContext || state.modalContext.type !== 'placed') return;
  const previousSpecimens = [...state.terrarium.specimens];
  const removed = previousSpecimens.find((s) => s.instanceId === state.modalContext.instanceId);
  const removedMeta = removed ? state.catalogById.get(removed.speciesId) : null;
  const removedName = removedMeta ? removedMeta.commonName : 'specimen';

  const next = previousSpecimens.filter((s) => s.instanceId !== state.modalContext.instanceId);
  const ok = await saveTerrariumChanges(next);
  if (ok) {
    closeFieldCard();
    showToast(`Removed ${removedName}.`, {
      actionLabel: 'Undo',
      duration: 5500,
      onAction: async () => {
        const restored = await saveTerrariumChanges(previousSpecimens);
        if (restored) showToast(`Restored ${removedName}!`);
      }
    });
  }
});

fcAddToTankBtn.addEventListener('click', async () => {
  if (!state.modalContext || state.modalContext.type !== 'catalog') return;
  const item = state.modalContext.item;
  if (!item || !item.available) return;

  const hasAuth = await ensureOwnerToken();
  if (!hasAuth) {
    showToast('Create your own terrarium first with "+ New Terrarium" to add specimens!');
    return;
  }
  state.ownerMode = true;

  const newInstance = {
    instanceId: 'spec-' + Math.random().toString(36).slice(2, 10),
    speciesId: item.id,
    nickname: '',
    note: `verified ${item.scientificName}!`,
    x: -3.1 + Math.random() * 6.2,
    z: -0.6 + Math.random() * 2.2,
    rotationY: (Math.random() - 0.5) * 1.4
  };
  const ok = await saveTerrariumChanges([...state.terrarium.specimens, newInstance]);
  if (ok) {
    showToast(`Added ${item.commonName} to your terrarium!`);
    closeFieldCard();
    closeSearchDrawer();
  }
});

newTerrariumBtn.addEventListener('click', () => {
  newModalBackdrop.classList.remove('hidden');
  newTitleInput.focus();
});
newCloseBtn.addEventListener('click', () => newModalBackdrop.classList.add('hidden'));
newModalBackdrop.addEventListener('click', (e) => {
  if (e.target === newModalBackdrop) newModalBackdrop.classList.add('hidden');
});

newTerrariumForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await fetch('/api/terrariums', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: newTitleInput.value.trim(),
      ownerName: newOwnerInput.value.trim(),
      bio: newBioInput.value.trim()
    })
  });
  if (!res.ok) {
    showToast('Could not create terrarium.');
    return;
  }
  const data = await res.json();
  saveTokenForSlug(data.slug, data.editToken);
  state.slug = data.slug;
  state.editToken = data.editToken;
  state.ownerMode = true;
  state.terrarium = data.terrarium;
  window.history.pushState({}, '', `/t/${data.slug}`);
  newModalBackdrop.classList.add('hidden');
  await refreshSceneAndUi();
  showToast(`Created /t/${data.slug} — share link ready!`);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!fieldBackdrop.classList.contains('hidden')) closeFieldCard();
    else if (!newModalBackdrop.classList.contains('hidden')) newModalBackdrop.classList.add('hidden');
    else if (!searchDrawer.classList.contains('hidden')) closeSearchDrawer();
    return;
  }
  if (
    (e.key === 'e' || e.key === 'E') &&
    document.activeElement.tagName !== 'INPUT' &&
    document.activeElement.tagName !== 'TEXTAREA' &&
    fieldBackdrop.classList.contains('hidden')
  ) {
    const targetId =
      state.selectedInstanceId ||
      (state.terrarium && state.terrarium.specimens[0] && state.terrarium.specimens[0].instanceId);
    if (targetId) openPlacedFieldCard(targetId);
  }
});

loadInitialData().catch((err) => {
  console.error(err);
  showToast('Failed to load terrarium data.');
});
