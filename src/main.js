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
  activeCategory: null,
  lastSearchResults: [],
  lastUpstreamError: null,
  lastSearchExplore: false,
  lastSearchQuery: '',
  searchPage: 1,
  searchHasMore: false,
  searchTotalResults: 0,
  isLoadingMore: false,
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
const rosterToggleBtn = document.getElementById('roster-toggle-btn');
const rosterCountLabel = document.getElementById('roster-count-label');
const tankRosterPanel = document.getElementById('tank-roster-panel');
const closeRosterBtn = document.getElementById('close-roster-btn');
const rosterListEl = document.getElementById('roster-list');
const toastEl = document.getElementById('toast');

// Search drawer refs
const drawerBackdrop = document.getElementById('drawer-backdrop');
const searchDrawer = document.getElementById('search-drawer');
const closeSearchBtn = document.getElementById('close-search-btn');
const searchForm = document.getElementById('search-form');
const searchInput = document.getElementById('search-input');
const drawerSubnav = document.getElementById('drawer-subnav');
const searchStatus = document.getElementById('search-status');
const searchResultsEl = document.getElementById('search-results');

const CATEGORY_GROUPS = [
  {
    id: 'isopods',
    label: 'Isopods',
    icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="12" rx="5.5" ry="7.5" fill="currentColor" fill-opacity="0.14"/><path d="M7.2 9.5h9.6M6.8 12.2h10.4M7.4 15h9.2"/><path d="M9.5 5.2L8 3.2M14.5 5.2L16 3.2"/></svg>`
  },
  {
    id: 'beetles',
    label: 'Beetles',
    icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="13" rx="5.5" ry="6.2" fill="currentColor" fill-opacity="0.14"/><path d="M12 7v12M8.8 7a3.2 3.2 0 0 1 6.4 0"/><path d="M6.5 10.5l-2.5-1M6.2 13.5l-2.7.2M6.8 16.5l-2.3 1.2M17.5 10.5l2.5-1M17.8 13.5l2.7.2M17.2 16.5l2.3 1.2"/></svg>`
  },
  {
    id: 'mantises',
    label: 'Mantises',
    icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5.5v7.5l-3.5 6M12 13l3.5 6"/><path d="M12 8.2L7.5 7l-1.5 3M12 8.2L16.5 7l1.5 3"/><polygon points="12,3.5 9.6,6 14.4,6" fill="currentColor" fill-opacity="0.2"/></svg>`
  },
  {
    id: 'spiders',
    label: 'Spiders',
    icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="9.5" r="2.5" fill="currentColor" fill-opacity="0.2"/><ellipse cx="12" cy="15.2" rx="3.5" ry="4" fill="currentColor" fill-opacity="0.14"/><path d="M9.5 8.5L5.5 5M9.5 10.5L4.5 10.5M9.5 12L5 15M9.5 13.5L6.5 19M14.5 8.5L18.5 5M14.5 10.5L19.5 10.5M14.5 12L19 15M14.5 13.5L17.5 19"/></svg>`
  },
  {
    id: 'snails',
    label: 'Snails',
    icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 17.5h13.5c2 0 3.2-1.2 3-2.6-.2-1.2-1.6-1.8-2.8-1.4"/><circle cx="10.2" cy="12" r="5" fill="currentColor" fill-opacity="0.14"/><path d="M10.2 12c1.2 0 1.8-.9 1.6-1.8-.3-1.1-1.7-1.4-2.6-.8-1.2.8-1.3 2.5-.3 3.5"/><path d="M18.6 13.5l1.2-3.5M17 13.2l.4-3.6"/></svg>`
  },
  {
    id: 'butterflies',
    label: 'Butterflies',
    icon: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 7.5v9.5"/><path d="M12 10.5C9.5 6 4.2 5.5 4.2 9.5c0 2.4 2.5 3.8 5 3.6-2.4.7-3.6 2.5-2.4 4.3 1.4 2 4.2.5 5.2-2.2"/><path d="M12 10.5C14.5 6 19.8 5.5 19.8 9.5c0 2.4-2.5 3.8-5 3.6 2.4.7 3.6 2.5 2.4 4.3-1.4 2-4.2.5-5.2-2.2"/></svg>`
  }
];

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
    renderTankRoster();
    if (instanceId) {
      openPlacedFieldCard(instanceId);
    } else if (state.modalContext && state.modalContext.type === 'placed') {
      closeFieldCard();
    }
  },
  onMoveSpecimen(instanceId, pos) {
    if (!state.terrarium || !pos) return;
    const spec = state.terrarium.specimens.find((s) => s.instanceId === instanceId);
    if (!spec) return;
    spec.x = pos.x;
    spec.z = pos.z;
    spec.rotationY = pos.rotationY;

    if (state.ownerMode && state.editToken) {
      fetch(`/api/terrariums/${encodeURIComponent(state.slug)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-edit-token': state.editToken
        },
        body: JSON.stringify({ specimens: state.terrarium.specimens })
      }).catch((err) => {
        console.warn('Could not persist moved specimen:', err);
      });
    }
  }
});

function renderHeader() {
  if (!state.terrarium) return;
  const count = state.terrarium.specimens.length;
  titleEl.textContent = state.terrarium.title;
  metaEl.textContent = `by ${state.terrarium.ownerName}`;
  rosterCountLabel.textContent = `${count} specimen${count === 1 ? '' : 's'}`;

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

function openTankRoster() {
  if (!searchDrawer.classList.contains('hidden')) {
    closeSearchDrawer();
  }
  tankRosterPanel.classList.remove('hidden');
  rosterToggleBtn.setAttribute('aria-expanded', 'true');
}

function closeTankRoster() {
  tankRosterPanel.classList.add('hidden');
  rosterToggleBtn.setAttribute('aria-expanded', 'false');
}

function toggleTankRoster() {
  if (tankRosterPanel.classList.contains('hidden')) {
    openTankRoster();
  } else {
    closeTankRoster();
  }
}

function renderTankRoster() {
  rosterListEl.innerHTML = '';
  if (!state.terrarium) return;

  if (!state.terrarium.specimens.length) {
    const emptyWrap = document.createElement('div');
    emptyWrap.className = 'roster-empty';

    const emptyCopy = document.createElement('p');
    emptyCopy.textContent = 'Empty tank — add critters from the encyclopedia!';

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'game-btn game-btn-primary';
    addBtn.textContent = '+ Search Specimens';
    addBtn.addEventListener('click', () => {
      closeTankRoster();
      openSearchDrawer();
    });

    emptyWrap.appendChild(emptyCopy);
    emptyWrap.appendChild(addBtn);
    rosterListEl.appendChild(emptyWrap);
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

    const itemBtn = document.createElement('button');
    itemBtn.type = 'button';
    itemBtn.className = 'roster-item';
    if (spec.instanceId === state.selectedInstanceId) {
      itemBtn.classList.add('is-selected');
    }

    let thumb;
    if (meta && meta.photo && meta.photo.squareUrl) {
      thumb = document.createElement('img');
      thumb.className = 'roster-thumb';
      thumb.src = meta.photo.squareUrl;
      thumb.alt = baseName;
    } else {
      thumb = document.createElement('div');
      thumb.className = 'roster-thumb';
      thumb.innerHTML = `
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M5 19c0-7.5 5.5-13.5 14-14-0.5 8.5-6.5 14-14 14z" />
          <path d="M5 19c4-4 8.5-7.5 14-14" />
        </svg>
      `;
    }

    const info = document.createElement('div');
    info.className = 'roster-item-info';

    const nameEl = document.createElement('span');
    nameEl.className = 'roster-name';
    nameEl.textContent = totalOfSpecies > 1 ? `${baseName} #${indexOfSpecies}` : baseName;
    info.appendChild(nameEl);

    if (meta && meta.scientificName) {
      const sciEl = document.createElement('span');
      sciEl.className = 'roster-sci';
      sciEl.textContent = meta.scientificName;
      info.appendChild(sciEl);
    }

    itemBtn.appendChild(thumb);
    itemBtn.appendChild(info);
    itemBtn.addEventListener('click', () => {
      closeTankRoster();
      scene3d.selectSpecimen(spec.instanceId);
    });
    rosterListEl.appendChild(itemBtn);
  });
}

async function refreshSceneAndUi() {
  renderHeader();
  renderTankRoster();
  if (state.terrarium) {
    await scene3d.syncSpecimens(state.terrarium.specimens, state.catalogById);
  }
  if (!searchDrawer.classList.contains('hidden')) {
    const query = searchInput.value.trim();
    if (!query && !state.activeCategory) {
      renderBrowseHome();
    } else if (state.lastSearchResults.length) {
      renderSearchResults(state.lastSearchResults, state.lastUpstreamError, { query });
    }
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
  renderBrowseHome();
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
function getTankSpeciesCounts() {
  const counts = new Map();
  const specimens = (state.terrarium && state.terrarium.specimens) || [];
  specimens.forEach((s) => {
    counts.set(s.speciesId, (counts.get(s.speciesId) || 0) + 1);
  });
  return counts;
}

function createResultCard(item, tankCounts) {
  const isSelectable = Boolean(item.available);
  const card = document.createElement('div');
  card.className = isSelectable ? 'result-card' : 'result-card is-unavailable';
  if (isSelectable) {
    card.tabIndex = 0;
  } else {
    card.setAttribute('aria-disabled', 'true');
    card.title = 'Unavailable for selection';
  }

  let thumb;
  if (item.photo && item.photo.squareUrl) {
    thumb = document.createElement('img');
    thumb.className = 'result-thumb';
    thumb.src = item.photo.squareUrl;
    thumb.alt = item.commonName;
  } else {
    thumb = document.createElement('div');
    thumb.className = 'result-thumb';
    thumb.innerHTML = `
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M5 19c0-7.5 5.5-13.5 14-14-0.5 8.5-6.5 14-14 14z" />
        <path d="M5 19c4-4 8.5-7.5 14-14" />
      </svg>
    `;
  }

  const info = document.createElement('div');
  info.className = 'result-info';

  const nameEl = document.createElement('p');
  nameEl.className = 'result-name';
  nameEl.textContent = item.commonName;

  const sciEl = document.createElement('p');
  sciEl.className = 'result-sci';
  sciEl.textContent = item.scientificName;

  info.appendChild(nameEl);
  info.appendChild(sciEl);

  card.appendChild(thumb);
  card.appendChild(info);

  const countInTank = isSelectable ? tankCounts.get(item.id) || 0 : 0;
  if (countInTank > 0) {
    const inTank = document.createElement('span');
    inTank.className = 'in-tank-pill';
    inTank.textContent = countInTank > 1 ? `In tank · ${countInTank}` : 'In tank';
    card.appendChild(inTank);
  }

  if (isSelectable) {
    card.addEventListener('click', () => openCatalogFieldCard(item));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openCatalogFieldCard(item);
      }
    });
  }
  return card;
}

function renderDrawerSubnav({ query }) {
  if (!query && !state.activeCategory) {
    drawerSubnav.innerHTML = '';
    drawerSubnav.classList.add('hidden');
    return;
  }

  drawerSubnav.innerHTML = '';
  drawerSubnav.classList.remove('hidden');

  const backBtn = document.createElement('button');
  backBtn.type = 'button';
  backBtn.className = 'back-pill-btn';
  backBtn.textContent = '← Categories';
  backBtn.addEventListener('click', () => {
    clearTimeout(state.searchDebounceTimer);
    if (state.searchAbortController) {
      state.searchAbortController.abort();
    }
    state.activeCategory = null;
    searchInput.value = '';
    renderBrowseHome();
  });
  drawerSubnav.appendChild(backBtn);

  if (state.activeCategory) {
    const group = CATEGORY_GROUPS.find((g) => g.id === state.activeCategory);
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'active-cat-chip';
    chip.innerHTML = `<span>${group ? group.label : state.activeCategory}</span><span aria-hidden="true">×</span>`;
    chip.setAttribute('aria-label', `Clear ${group ? group.label : state.activeCategory} filter`);
    chip.addEventListener('click', () => {
      state.activeCategory = null;
      runSearch(searchInput.value.trim());
    });
    drawerSubnav.appendChild(chip);
  }
}

function openSearchDrawer() {
  closeTankRoster();
  drawerBackdrop.classList.remove('hidden');
  searchDrawer.classList.remove('hidden');
  if (!searchInput.value.trim() && !state.activeCategory) {
    renderBrowseHome();
  } else if (state.lastSearchResults.length) {
    renderSearchResults(state.lastSearchResults, state.lastUpstreamError, {
      query: searchInput.value.trim()
    });
  }
  searchInput.focus();
}

function closeSearchDrawer() {
  searchDrawer.classList.add('hidden');
  drawerBackdrop.classList.add('hidden');
}

function renderBrowseHome() {
  state.lastSearchResults = [];
  state.lastUpstreamError = null;
  state.lastSearchQuery = '';
  state.searchPage = 1;
  state.searchHasMore = false;
  state.searchTotalResults = 0;
  state.isLoadingMore = false;
  drawerSubnav.innerHTML = '';
  drawerSubnav.classList.add('hidden');
  searchStatus.textContent = '';
  searchResultsEl.innerHTML = '';

  const groupSection = document.createElement('section');
  groupSection.className = 'browse-section';

  const groupHeader = document.createElement('div');
  groupHeader.className = 'browse-section-header';
  const groupLabel = document.createElement('h3');
  groupLabel.className = 'browse-section-label';
  groupLabel.textContent = 'Browse by Group';
  groupHeader.appendChild(groupLabel);
  groupSection.appendChild(groupHeader);

  const grid = document.createElement('div');
  grid.className = 'category-grid';

  CATEGORY_GROUPS.forEach((group) => {
    const availCount = state.catalog.filter((c) => c.category === group.id && c.available).length;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = availCount === 0 ? 'cat-tile is-empty' : 'cat-tile';
    tile.dataset.cat = group.id;
    tile.innerHTML = `
      <span class="cat-tile-icon">${group.icon}</span>
      <span class="cat-tile-text">
        <span class="cat-tile-name">${group.label}</span>
        <span class="cat-tile-meta">${availCount} available</span>
      </span>
    `;
    tile.addEventListener('click', () => {
      state.activeCategory = group.id;
      runSearch(searchInput.value.trim());
    });
    grid.appendChild(tile);
  });

  groupSection.appendChild(grid);
  searchResultsEl.appendChild(groupSection);

  const collectible = state.catalog.filter((c) => c.available);
  if (collectible.length) {
    const shelfSection = document.createElement('section');
    shelfSection.className = 'browse-section';

    const shelfHeader = document.createElement('div');
    shelfHeader.className = 'browse-section-header';
    const shelfLabel = document.createElement('h3');
    shelfLabel.className = 'browse-section-label';
    shelfLabel.textContent = 'Collectible Now';
    const shelfCount = document.createElement('span');
    shelfCount.className = 'browse-section-count';
    shelfCount.textContent = `${collectible.length} species`;
    shelfHeader.appendChild(shelfLabel);
    shelfHeader.appendChild(shelfCount);
    shelfSection.appendChild(shelfHeader);

    const listWrap = document.createElement('div');
    listWrap.className = 'browse-card-list';
    const tankCounts = getTankSpeciesCounts();
    collectible.forEach((item) => {
      listWrap.appendChild(createResultCard(item, tankCounts));
    });
    shelfSection.appendChild(listWrap);
    searchResultsEl.appendChild(shelfSection);
  }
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

  state.searchPage = 1;
  state.searchHasMore = false;
  state.searchTotalResults = 0;
  state.isLoadingMore = false;
  state.lastSearchQuery = query;

  if (!query && !state.activeCategory) {
    renderBrowseHome();
    return;
  }

  renderDrawerSubnav({ query });

  const controller = new AbortController();
  state.searchAbortController = controller;
  const apiCategory = state.activeCategory || 'all';
  const shouldExplore = explore || (!query && Boolean(state.activeCategory));
  state.lastSearchExplore = shouldExplore;

  const activeGroup = CATEGORY_GROUPS.find((g) => g.id === state.activeCategory);
  searchStatus.textContent = query
    ? `Searching for "${query}"...`
    : `Loading ${activeGroup ? activeGroup.label.toLowerCase() : state.activeCategory}...`;

  const skeletonTimer = setTimeout(() => {
    if (!controller.signal.aborted) {
      renderSearchSkeletons(4);
    }
  }, 180);

  try {
    const url = `/api/species/search?q=${encodeURIComponent(query)}&category=${encodeURIComponent(apiCategory)}&page=1${shouldExplore ? '&explore=1' : ''}`;
    const res = await fetch(url, { signal: controller.signal });
    const data = await res.json();
    clearTimeout(skeletonTimer);
    if (controller.signal.aborted) return;

    state.lastSearchResults = data.results || [];
    state.searchPage = data.page || 1;
    state.searchHasMore = Boolean(data.hasMore);
    state.searchTotalResults = Number(data.totalResults) || state.lastSearchResults.length;
    state.lastUpstreamError = data.upstreamError || null;
    renderSearchResults(state.lastSearchResults, state.lastUpstreamError, { query, explore: shouldExplore });
  } catch (err) {
    clearTimeout(skeletonTimer);
    if (err && err.name === 'AbortError') return;
    searchStatus.textContent = 'Search unavailable — could not reach specimen database.';
  }
}

async function loadMoreSearchResults() {
  if (state.isLoadingMore || !state.searchHasMore) return;
  state.isLoadingMore = true;

  const btn = document.getElementById('load-more-btn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Loading more...';
  }

  const controller = new AbortController();
  state.searchAbortController = controller;
  const nextPage = state.searchPage + 1;
  const apiCategory = state.activeCategory || 'all';
  const query = state.lastSearchQuery || '';
  const shouldExplore = state.lastSearchExplore;

  try {
    const url = `/api/species/search?q=${encodeURIComponent(query)}&category=${encodeURIComponent(apiCategory)}&page=${nextPage}${shouldExplore ? '&explore=1' : ''}`;
    const res = await fetch(url, { signal: controller.signal });
    const data = await res.json();
    if (controller.signal.aborted) return;

    const existingKeys = new Set(
      state.lastSearchResults.map((item) => (item.inatTaxonId ? `inat-${item.inatTaxonId}` : item.id))
    );
    const incoming = (data.results || []).filter((item) => {
      const key = item.inatTaxonId ? `inat-${item.inatTaxonId}` : item.id;
      if (existingKeys.has(key)) return false;
      existingKeys.add(key);
      return true;
    });

    state.lastSearchResults = [...state.lastSearchResults, ...incoming];
    state.searchPage = data.page || nextPage;
    state.searchHasMore = Boolean(data.hasMore);
    state.searchTotalResults = Math.max(
      Number(data.totalResults) || 0,
      state.lastSearchResults.length
    );
    state.isLoadingMore = false;

    const existingWrap = document.getElementById('load-more-wrap');
    const tankCounts = getTankSpeciesCounts();
    const frag = document.createDocumentFragment();
    incoming.forEach((item) => {
      frag.appendChild(createResultCard(item, tankCounts));
    });
    if (existingWrap && existingWrap.parentNode === searchResultsEl) {
      searchResultsEl.insertBefore(frag, existingWrap);
    } else {
      searchResultsEl.appendChild(frag);
    }

    renderSearchStatus(state.lastSearchResults, data.upstreamError || state.lastUpstreamError);
    renderLoadMoreFooter();
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    state.isLoadingMore = false;
    const retryBtn = document.getElementById('load-more-btn');
    if (retryBtn) {
      retryBtn.disabled = false;
      retryBtn.textContent = 'Load More';
    }
    showToast('Could not load more species — try again.');
  }
}

function renderEmptySearchState({ query }) {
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

  title.textContent = query ? `No matches for "${query}"` : 'No specimens found';
  copy.textContent = 'Check your spelling or try a broader common or scientific name.';

  if (query) {
    actions.appendChild(
      makeBtn('Clear Search', true, () => {
        searchInput.value = '';
        runSearch('');
      })
    );
  }
  if (state.activeCategory) {
    actions.appendChild(
      makeBtn('Clear Category', !query, () => {
        state.activeCategory = null;
        runSearch(searchInput.value.trim());
      })
    );
  }

  empty.appendChild(title);
  empty.appendChild(copy);
  if (actions.children.length) empty.appendChild(actions);
  searchResultsEl.appendChild(empty);
}

function renderSearchStatus(list, upstreamError) {
  if (upstreamError) {
    searchStatus.textContent = `Offline starter results (${upstreamError})`;
  } else if (!list.length) {
    searchStatus.textContent = '0 found';
  } else if (state.searchTotalResults > list.length) {
    searchStatus.textContent = `Showing ${list.length.toLocaleString()} of ${state.searchTotalResults.toLocaleString()} verified species`;
  } else {
    searchStatus.textContent = `${list.length.toLocaleString()} verified species`;
  }
}

function renderLoadMoreFooter() {
  const existing = document.getElementById('load-more-wrap');
  if (existing) existing.remove();
  if (!state.searchHasMore) return;

  const wrap = document.createElement('div');
  wrap.id = 'load-more-wrap';
  wrap.className = 'load-more-wrap';

  const btn = document.createElement('button');
  btn.id = 'load-more-btn';
  btn.type = 'button';
  btn.className = 'game-btn load-more-btn';
  btn.textContent = state.isLoadingMore ? 'Loading more...' : 'Load More';
  btn.disabled = state.isLoadingMore;
  btn.addEventListener('click', loadMoreSearchResults);

  wrap.appendChild(btn);
  searchResultsEl.appendChild(wrap);
}

function renderSearchResults(results, upstreamError, meta = {}) {
  const query = meta.query !== undefined ? meta.query : searchInput.value.trim();
  const list = results || [];

  renderDrawerSubnav({ query });
  searchResultsEl.innerHTML = '';
  renderSearchStatus(list, upstreamError);
  if (!upstreamError && !list.length) {
    renderEmptySearchState({ query });
    return;
  }

  const tankCounts = getTankSpeciesCounts();
  list.forEach((item) => {
    searchResultsEl.appendChild(createResultCard(item, tankCounts));
  });
  renderLoadMoreFooter();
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

rosterToggleBtn.addEventListener('click', toggleTankRoster);
closeRosterBtn.addEventListener('click', closeTankRoster);
document.addEventListener('click', (e) => {
  if (
    !tankRosterPanel.classList.contains('hidden') &&
    !tankRosterPanel.contains(e.target) &&
    !rosterToggleBtn.contains(e.target)
  ) {
    closeTankRoster();
  }
});

openSearchBtn.addEventListener('click', openSearchDrawer);
closeSearchBtn.addEventListener('click', closeSearchDrawer);
drawerBackdrop.addEventListener('click', closeSearchDrawer);

searchInput.addEventListener('input', () => {
  clearTimeout(state.searchDebounceTimer);
  const query = searchInput.value.trim();
  if (!query && !state.activeCategory) {
    if (state.searchAbortController) {
      state.searchAbortController.abort();
    }
    renderBrowseHome();
    return;
  }
  state.searchDebounceTimer = setTimeout(() => {
    runSearch(query);
  }, 350);
});

searchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  runSearch(searchInput.value.trim());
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
    x: -3.65 + Math.random() * 7.3,
    z: -0.8 + Math.random() * 2.5,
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
    else if (!tankRosterPanel.classList.contains('hidden')) closeTankRoster();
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
