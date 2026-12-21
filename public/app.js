import { createPhotoEditor } from './photo-editor.js?v=2';

const STORAGE_LAST_ALBUM = 'framedrop_last_album_id';
const STORAGE_CUSTOM_FILTER = 'framedrop_custom_filter';

const state = {
  config: null,
  activeTab: 'upload', // 'upload' | 'albums' | 'kiosk'
  albums: [],
  albumIndex: new Map(),
  totalAlbumCount: 0,
  selectedAlbumId: null,
  lastUploadedAlbumId: null,
  lastAlbumId: localStorage.getItem(STORAGE_LAST_ALBUM) || null,
  showAllAlbums: false,
  customFilter: localStorage.getItem(STORAGE_CUSTOM_FILTER),
  searchQuery: '',
  photos: [],
  isUploading: false,
  browse: {
    album: null, // full album object with assets[]
    selectMode: false,
    selectedAssetIds: new Set(),
    lightboxIndex: -1,
    moveAssetIds: [],
    moveTargetAlbumId: null,
  },
  kiosk: {
    loaded: false,
    enabled: false,
    configured: false,
    mode: 'none',
    savedAlbumIds: [],
    draftAlbumIds: [],
    savedOrder: 'random',
    draftOrder: 'random',
    watchConfig: false,
    kioskUrl: '',
    isSaving: false,
  },
};

const els = {
  appTitle: document.getElementById('app-title'),
  demoBadge: document.getElementById('demo-badge'),
  settingsBtn: document.getElementById('settings-btn'),
  pinView: document.getElementById('pin-view'),
  pinForm: document.getElementById('pin-form'),
  pinInput: document.getElementById('pin-input'),
  pinError: document.getElementById('pin-error'),
  pinSubmit: document.getElementById('pin-submit'),
  mainView: document.getElementById('main-view'),
  tabUploadBtn: document.getElementById('tab-upload-btn'),
  tabAlbumsBtn: document.getElementById('tab-albums-btn'),
  tabKioskBtn: document.getElementById('tab-kiosk-btn'),
  kioskTabBadge: document.getElementById('kiosk-tab-badge'),
  panelUpload: document.getElementById('panel-upload'),
  panelAlbums: document.getElementById('panel-albums'),
  panelKiosk: document.getElementById('panel-kiosk'),
  alertBanner: document.getElementById('alert-banner'),
  alertMessage: document.getElementById('alert-message'),
  alertRetry: document.getElementById('alert-retry'),
  stepAlbum: document.getElementById('step-album'),
  stepPhotos: document.getElementById('step-photos'),
  toggleNewAlbumBtn: document.getElementById('toggle-new-album-btn'),
  newAlbumForm: document.getElementById('new-album-form'),
  cancelNewAlbumBtn: document.getElementById('cancel-new-album-btn'),
  newAlbumName: document.getElementById('new-album-name'),
  newAlbumHint: document.getElementById('new-album-hint'),
  newAlbumError: document.getElementById('new-album-error'),
  createAlbumSubmit: document.getElementById('create-album-submit'),
  albumToolbar: document.getElementById('album-toolbar'),
  filterPills: document.getElementById('filter-pills'),
  pillFiltered: document.getElementById('pill-filtered'),
  pillAll: document.getElementById('pill-all'),
  searchWrap: document.getElementById('search-wrap'),
  albumSearch: document.getElementById('album-search'),
  albumsLoading: document.getElementById('albums-loading'),
  albumsGrid: document.getElementById('albums-grid'),
  albumsEmpty: document.getElementById('albums-empty'),
  albumsEmptyText: document.getElementById('albums-empty-text'),
  emptyShowAllBtn: document.getElementById('empty-show-all-btn'),
  emptyNewAlbumBtn: document.getElementById('empty-new-album-btn'),
  selectedAlbumHint: document.getElementById('selected-album-hint'),
  clearPhotosBtn: document.getElementById('clear-photos-btn'),
  photoInput: document.getElementById('photo-input'),
  dropzone: document.getElementById('dropzone'),
  dropzoneSub: document.getElementById('dropzone-sub'),
  uploadProgressCard: document.getElementById('upload-progress-card'),
  progressLabel: document.getElementById('progress-label'),
  progressCount: document.getElementById('progress-count'),
  progressBar: document.getElementById('progress-bar'),
  previewSection: document.getElementById('preview-section'),
  previewGrid: document.getElementById('preview-grid'),
  doneView: document.getElementById('done-view'),
  doneTitle: document.getElementById('done-title'),
  doneSummary: document.getElementById('done-summary'),
  doneExtra: document.getElementById('done-extra'),
  doneShowOnKioskBtn: document.getElementById('done-show-on-kiosk-btn'),
  doneViewAlbumBtn: document.getElementById('done-view-album-btn'),
  doneMoreSameBtn: document.getElementById('done-more-same-btn'),
  doneOtherAlbumBtn: document.getElementById('done-other-album-btn'),
  stickyBar: document.getElementById('sticky-bar'),
  stickyCount: document.getElementById('sticky-count'),
  stickyTarget: document.getElementById('sticky-target'),
  uploadBtn: document.getElementById('upload-btn'),
  // Browse / Albums tab
  browseListView: document.getElementById('browse-list-view'),
  browseDetailView: document.getElementById('browse-detail-view'),
  browseFilterPills: document.getElementById('browse-filter-pills'),
  browsePillFiltered: document.getElementById('browse-pill-filtered'),
  browsePillAll: document.getElementById('browse-pill-all'),
  browseAlbumsGrid: document.getElementById('browse-albums-grid'),
  detailBackBtn: document.getElementById('detail-back-btn'),
  detailSelectBtn: document.getElementById('detail-select-btn'),
  detailAddPhotosBtn: document.getElementById('detail-add-photos-btn'),
  detailAlbumName: document.getElementById('detail-album-name'),
  detailAlbumMeta: document.getElementById('detail-album-meta'),
  detailRenameBtn: document.getElementById('detail-rename-btn'),
  detailDeleteBtn: document.getElementById('detail-delete-btn'),
  renameAlbumForm: document.getElementById('rename-album-form'),
  renameAlbumInput: document.getElementById('rename-album-input'),
  renameAlbumCancel: document.getElementById('rename-album-cancel'),
  detailLoading: document.getElementById('detail-loading'),
  detailPhotosGrid: document.getElementById('detail-photos-grid'),
  detailEmpty: document.getElementById('detail-empty'),
  detailEmptyAddBtn: document.getElementById('detail-empty-add-btn'),
  bulkStickyBar: document.getElementById('bulk-sticky-bar'),
  bulkCount: document.getElementById('bulk-count'),
  bulkMoveBtn: document.getElementById('bulk-move-btn'),
  bulkRemoveBtn: document.getElementById('bulk-remove-btn'),
  // Lightbox
  lightboxModal: document.getElementById('lightbox-modal'),
  lightboxFilename: document.getElementById('lightbox-filename'),
  lightboxCounter: document.getElementById('lightbox-counter'),
  lightboxCloseBtn: document.getElementById('lightbox-close-btn'),
  lightboxPrevBtn: document.getElementById('lightbox-prev-btn'),
  lightboxNextBtn: document.getElementById('lightbox-next-btn'),
  lightboxImg: document.getElementById('lightbox-img'),
  lightboxEditBtn: document.getElementById('lightbox-edit-btn'),
  lightboxCoverBtn: document.getElementById('lightbox-cover-btn'),
  lightboxMoveBtn: document.getElementById('lightbox-move-btn'),
  lightboxRemoveBtn: document.getElementById('lightbox-remove-btn'),
  // Move/Copy modal
  moveModal: document.getElementById('move-modal'),
  closeMoveBtn: document.getElementById('close-move-btn'),
  moveModalDesc: document.getElementById('move-modal-desc'),
  moveAlbumList: document.getElementById('move-album-list'),
  moveRemoveSourceCheck: document.getElementById('move-remove-source-check'),
  confirmMoveBtn: document.getElementById('confirm-move-btn'),
  // Kiosk UI
  kioskStatusCard: document.getElementById('kiosk-status-card'),
  kioskOpenLink: document.getElementById('kiosk-open-link'),
  kioskActiveChips: document.getElementById('kiosk-active-chips'),
  kioskWatchNote: document.getElementById('kiosk-watch-note'),
  kioskUnconfigured: document.getElementById('kiosk-unconfigured'),
  kioskPickerSection: document.getElementById('kiosk-picker-section'),
  kioskClearBtn: document.getElementById('kiosk-clear-btn'),
  kioskFilterPills: document.getElementById('kiosk-filter-pills'),
  kioskPillFiltered: document.getElementById('kiosk-pill-filtered'),
  kioskPillAll: document.getElementById('kiosk-pill-all'),
  kioskAlbumsGrid: document.getElementById('kiosk-albums-grid'),
  kioskStickyBar: document.getElementById('kiosk-sticky-bar'),
  kioskStickyCount: document.getElementById('kiosk-sticky-count'),
  kioskStickySub: document.getElementById('kiosk-sticky-sub'),
  kioskSaveBtn: document.getElementById('kiosk-save-btn'),
  orderPills: Array.from(document.querySelectorAll('.order-pill')),
  // Settings Modal
  settingsModal: document.getElementById('settings-modal'),
  closeSettingsBtn: document.getElementById('close-settings-btn'),
  filterSettingsGroup: document.getElementById('filter-settings-group'),
  lockedFilterNote: document.getElementById('locked-filter-note'),
  customFilterInput: document.getElementById('custom-filter-input'),
  saveFilterBtn: document.getElementById('save-filter-btn'),
  resetFilterBtn: document.getElementById('reset-filter-btn'),
  logoutBlock: document.getElementById('logout-block'),
  logoutBtn: document.getElementById('logout-btn'),
  toast: document.getElementById('toast'),
};

const photoEditor = createPhotoEditor({
  async onSave({ blob, filename, albumId, originalAsset, replaceInAlbum }) {
    const form = new FormData();
    form.append('albumId', albumId);
    form.append('lastModified', String(Date.now()));
    if (replaceInAlbum && originalAsset?.id) {
      form.append('replaceAssetId', originalAsset.id);
    }
    form.append('photo', blob, filename);

    await apiJson('/api/upload', { method: 'POST', body: form });
    closeLightbox();
    await Promise.all([loadAlbums(), openAlbumDetail(albumId)]);
    showToast(
      replaceInAlbum
        ? 'Photo modifiée et remplacée dans l’album !'
        : 'Copie modifiée ajoutée à l’album !'
    );
  },
});

let toastTimer = null;
function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2800);
}

function getEffectiveFilter() {
  if (!state.config) return '';
  if (state.config.lockAlbumFilter) return state.config.albumFilter || '';
  if (state.customFilter !== null) return state.customFilter;
  return state.config.albumFilter || '';
}

function getSelectedAlbum() {
  return state.albums.find((a) => a.id === state.selectedAlbumId) || null;
}

function formatPhotoCount(count) {
  if (count === 0) return 'Album vide';
  return count === 1 ? '1 photo' : `${count.toLocaleString('fr-FR')} photos`;
}

function formatFileSize(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} Mo`;
}

function showAlert(message) {
  els.alertMessage.textContent = message;
  els.alertBanner.classList.remove('hidden');
}

function hideAlert() {
  els.alertBanner.classList.add('hidden');
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && data.pinRequired) {
    showPinGate();
    throw new Error('PIN_REQUIRED');
  }
  if (!res.ok) {
    throw new Error(data.error || `Erreur serveur (${res.status})`);
  }
  return data;
}

function showPinGate() {
  els.mainView.classList.add('hidden');
  els.stickyBar.classList.add('hidden');
  els.bulkStickyBar.classList.add('hidden');
  els.kioskStickyBar.classList.add('hidden');
  els.pinView.classList.remove('hidden');
  els.pinInput.value = '';
  els.pinError.classList.add('hidden');
  setTimeout(() => els.pinInput.focus(), 50);
}

function showMainApp() {
  els.pinView.classList.add('hidden');
  els.mainView.classList.remove('hidden');
}

function setActiveTab(tab) {
  state.activeTab = tab;

  const tabs = [
    ['upload', els.tabUploadBtn, els.panelUpload],
    ['albums', els.tabAlbumsBtn, els.panelAlbums],
    ['kiosk', els.tabKioskBtn, els.panelKiosk],
  ];

  for (const [key, btn, panel] of tabs) {
    const active = key === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
    panel.classList.toggle('hidden', !active);
  }

  updateSelectionUI();
  updateBulkBar();
  renderKioskUI();
}

async function init() {
  try {
    const config = await apiJson('/api/config');
    state.config = config;

    document.title = config.appTitle;
    els.appTitle.textContent = config.appTitle;

    if (config.demoMode) els.demoBadge.classList.remove('hidden');

    if (config.allowVideos) {
      els.photoInput.setAttribute('accept', 'image/*,video/*,.heic,.heif');
      els.dropzoneSub.textContent = 'Sélectionnez des photos ou vidéos sur votre téléphone, ou glissez-déposez ici';
    }

    if (config.newAlbumPrefix) {
      els.newAlbumHint.textContent = `Astuce : les nouveaux albums commencent par « ${config.newAlbumPrefix} » pour apparaître automatiquement sur le cadre.`;
      els.newAlbumHint.classList.remove('hidden');
    }

    if (config.pinRequired) els.logoutBlock.classList.remove('hidden');

    if (config.lockAlbumFilter) {
      els.filterSettingsGroup.classList.add('hidden');
      els.lockedFilterNote.classList.remove('hidden');
    }

    if (config.pinRequired && !config.authenticated) {
      showPinGate();
      return;
    }

    showMainApp();
    await Promise.all([loadAlbums(), loadKioskState()]);
  } catch (err) {
    showMainApp();
    els.albumsLoading.classList.add('hidden');
    showAlert(err.message || 'Impossible de contacter le serveur.');
  }
}

async function loadKioskState() {
  try {
    const data = await apiJson('/api/kiosk');
    state.kiosk.loaded = true;
    state.kiosk.enabled = Boolean(data.enabled);
    state.kiosk.configured = Boolean(data.configured);
    state.kiosk.mode = data.mode || 'none';
    state.kiosk.savedAlbumIds = Array.isArray(data.albumIds) ? [...data.albumIds] : [];
    state.kiosk.draftAlbumIds = [...state.kiosk.savedAlbumIds];
    state.kiosk.savedOrder = data.albumOrder || 'random';
    state.kiosk.draftOrder = state.kiosk.savedOrder;
    state.kiosk.watchConfig = Boolean(data.watchConfig);
    state.kiosk.kioskUrl = data.kioskUrl || '';

    const missingNames = state.kiosk.savedAlbumIds.some(
      (id) => !state.albumIndex.has(id) && !['all', 'owned', 'shared', 'favorites', 'favourites'].includes(id.toLowerCase())
    );
    if (missingNames && state.config && !state.config.lockAlbumFilter) {
      apiJson('/api/albums?all=true')
        .then((allData) => {
          for (const a of allData.albums || []) state.albumIndex.set(a.id, a);
          renderKioskUI();
        })
        .catch(() => {});
    }

    renderAlbums();
    renderBrowseAlbumList();
    renderKioskUI();
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      state.kiosk.loaded = true;
      state.kiosk.configured = false;
      renderKioskUI();
    }
  }
}

async function loadAlbums() {
  hideAlert();
  els.albumsLoading.classList.remove('hidden');
  els.albumsGrid.classList.add('hidden');
  els.albumsEmpty.classList.add('hidden');

  const filter = getEffectiveFilter();
  const params = new URLSearchParams();
  if (state.showAllAlbums && !state.config.lockAlbumFilter) {
    params.set('all', 'true');
  } else if (filter) {
    params.set('filter', filter);
  }

  try {
    const query = params.toString();
    const data = await apiJson(`/api/albums${query ? `?${query}` : ''}`);
    state.albums = data.albums || [];
    state.totalAlbumCount = data.totalCount ?? state.albums.length;
    for (const album of state.albums) {
      state.albumIndex.set(album.id, album);
    }

    if (!state.selectedAlbumId && state.lastAlbumId) {
      if (state.albums.some((a) => a.id === state.lastAlbumId)) {
        state.selectedAlbumId = state.lastAlbumId;
      }
    }

    if (state.selectedAlbumId && !state.albums.some((a) => a.id === state.selectedAlbumId)) {
      state.selectedAlbumId = null;
    }

    renderToolbar();
    renderAlbums();
    renderBrowseAlbumList();
    renderKioskUI();
    updateSelectionUI();
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de charger les albums depuis Immich.');
    }
  } finally {
    els.albumsLoading.classList.add('hidden');
  }
}

function renderToolbar() {
  const filter = getEffectiveFilter();
  const showFilterPills = Boolean(filter) && !state.config.lockAlbumFilter;
  const showSearch = state.albums.length > 4 || Boolean(state.searchQuery);

  els.albumToolbar.classList.toggle('hidden', !showFilterPills && !showSearch);
  els.filterPills.classList.toggle('hidden', !showFilterPills);
  els.searchWrap.classList.toggle('hidden', !showSearch);
  els.browseFilterPills.classList.toggle('hidden', !showFilterPills);
  els.kioskFilterPills.classList.toggle('hidden', !showFilterPills);

  if (showFilterPills) {
    const label = `Albums « ${filter} »`;
    for (const [fBtn, aBtn] of [
      [els.pillFiltered, els.pillAll],
      [els.browsePillFiltered, els.browsePillAll],
      [els.kioskPillFiltered, els.kioskPillAll],
    ]) {
      fBtn.textContent = label;
      fBtn.classList.toggle('active', !state.showAllAlbums);
      aBtn.classList.toggle('active', state.showAllAlbums);
    }
  }
}

function createAlbumThumbElement(album) {
  const thumbWrap = document.createElement('div');
  thumbWrap.className = 'album-thumb-wrap';

  if (album.albumThumbnailAssetId) {
    const img = document.createElement('img');
    img.className = 'album-thumb';
    img.loading = 'lazy';
    img.alt = '';
    img.src = `/api/thumbnail/${encodeURIComponent(album.albumThumbnailAssetId)}`;
    img.addEventListener('error', () => {
      img.replaceWith(createAlbumPlaceholder());
    });
    thumbWrap.appendChild(img);
  } else {
    thumbWrap.appendChild(createAlbumPlaceholder());
  }

  return thumbWrap;
}

function renderAlbums() {
  const query = state.searchQuery.trim().toLowerCase();
  const visibleAlbums = query
    ? state.albums.filter((a) => a.albumName.toLowerCase().includes(query))
    : state.albums;

  els.albumsGrid.innerHTML = '';

  if (visibleAlbums.length === 0) {
    els.albumsGrid.classList.add('hidden');
    els.albumsEmpty.classList.remove('hidden');

    const filter = getEffectiveFilter();
    if (query) {
      els.albumsEmptyText.textContent = `Aucun album ne correspond à « ${state.searchQuery} ».`;
      els.emptyShowAllBtn.classList.add('hidden');
    } else if (filter && !state.showAllAlbums && !state.config.lockAlbumFilter && state.totalAlbumCount > 0) {
      els.albumsEmptyText.textContent = `Aucun album ne correspond au filtre « ${filter} » (${state.totalAlbumCount} autres albums existent dans Immich).`;
      els.emptyShowAllBtn.classList.remove('hidden');
    } else {
      els.albumsEmptyText.textContent = 'Aucun album pour le moment. Créez votre premier album photo !';
      els.emptyShowAllBtn.classList.add('hidden');
    }
    return;
  }

  els.albumsEmpty.classList.add('hidden');
  els.albumsGrid.classList.remove('hidden');

  const activeKioskSet = new Set(state.kiosk.savedAlbumIds);
  const fragment = document.createDocumentFragment();

  for (const album of visibleAlbums) {
    const isSelected = album.id === state.selectedAlbumId;
    const isLastUsed = album.id === state.lastAlbumId;
    const isOnKiosk = activeKioskSet.has(album.id);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `album-card${isSelected ? ' selected' : ''}`;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', String(isSelected));

    const thumbWrap = createAlbumThumbElement(album);

    if (isLastUsed) {
      const badge = document.createElement('span');
      badge.className = 'album-badge-last';
      badge.textContent = 'Dernier utilisé';
      thumbWrap.appendChild(badge);
    }

    if (isOnKiosk) {
      const kBadge = document.createElement('span');
      kBadge.className = 'album-badge-kiosk';
      kBadge.textContent = '● Sur le cadre';
      thumbWrap.appendChild(kBadge);
    }

    const check = document.createElement('span');
    check.className = 'album-check';
    check.setAttribute('aria-hidden', 'true');
    check.innerHTML =
      '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
    thumbWrap.appendChild(check);

    const info = document.createElement('div');
    info.className = 'album-info';

    const name = document.createElement('div');
    name.className = 'album-name';
    name.textContent = album.albumName;

    const meta = document.createElement('div');
    meta.className = 'album-meta';
    meta.textContent = formatPhotoCount(album.assetCount);

    info.append(name, meta);
    btn.append(thumbWrap, info);

    btn.addEventListener('click', () => {
      if (state.isUploading) return;
      state.selectedAlbumId = album.id;
      renderAlbums();
      updateSelectionUI();
      if (state.photos.length === 0) {
        els.stepPhotos.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    });

    fragment.appendChild(btn);
  }

  els.albumsGrid.appendChild(fragment);
}

/* ==========================================
   TAB 2: BROWSE & MODIFY ALBUM PHOTOS
   ========================================== */
function renderBrowseAlbumList() {
  els.browseAlbumsGrid.innerHTML = '';
  const activeKioskSet = new Set(state.kiosk.savedAlbumIds);
  const fragment = document.createDocumentFragment();

  for (const album of state.albums) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'album-card';

    const thumbWrap = createAlbumThumbElement(album);
    if (activeKioskSet.has(album.id)) {
      const kBadge = document.createElement('span');
      kBadge.className = 'album-badge-kiosk';
      kBadge.textContent = '● Sur le cadre';
      thumbWrap.appendChild(kBadge);
    }

    const info = document.createElement('div');
    info.className = 'album-info';

    const name = document.createElement('div');
    name.className = 'album-name';
    name.textContent = album.albumName;

    const meta = document.createElement('div');
    meta.className = 'album-meta';
    meta.textContent = formatPhotoCount(album.assetCount);

    info.append(name, meta);
    btn.append(thumbWrap, info);

    btn.addEventListener('click', () => openAlbumDetail(album.id));
    fragment.appendChild(btn);
  }

  els.browseAlbumsGrid.appendChild(fragment);
}

async function openAlbumDetail(albumId) {
  els.browseListView.classList.add('hidden');
  els.browseDetailView.classList.remove('hidden');
  els.detailLoading.classList.remove('hidden');
  els.detailPhotosGrid.classList.add('hidden');
  els.detailEmpty.classList.add('hidden');
  els.renameAlbumForm.classList.add('hidden');

  state.browse.selectMode = false;
  state.browse.selectedAssetIds.clear();
  els.detailSelectBtn.textContent = 'Sélectionner';
  updateBulkBar();

  const cached = state.albumIndex.get(albumId);
  if (cached) {
    els.detailAlbumName.textContent = cached.albumName;
    els.detailAlbumMeta.textContent = formatPhotoCount(cached.assetCount);
  }

  try {
    const data = await apiJson(`/api/albums/${encodeURIComponent(albumId)}`);
    state.browse.album = data.album;
    state.albumIndex.set(data.album.id, data.album);
    renderAlbumDetail();
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de charger les photos de cet album.');
    }
  } finally {
    els.detailLoading.classList.add('hidden');
  }
}

function renderAlbumDetail() {
  const album = state.browse.album;
  if (!album) return;

  const assets = album.assets || [];
  els.detailAlbumName.textContent = album.albumName;
  els.detailAlbumMeta.textContent = formatPhotoCount(assets.length);
  els.detailSelectBtn.classList.toggle('hidden', assets.length === 0);
  els.detailSelectBtn.textContent = state.browse.selectMode ? 'Terminer' : 'Sélectionner';

  els.detailPhotosGrid.innerHTML = '';

  if (assets.length === 0) {
    els.detailPhotosGrid.classList.add('hidden');
    els.detailEmpty.classList.remove('hidden');
    updateBulkBar();
    return;
  }

  els.detailEmpty.classList.add('hidden');
  els.detailPhotosGrid.classList.remove('hidden');

  const fragment = document.createDocumentFragment();
  assets.forEach((asset, index) => {
    const isCover = asset.id === album.albumThumbnailAssetId;
    const isSelected = state.browse.selectedAssetIds.has(asset.id);

    const tile = document.createElement('button');
    tile.type = 'button';
    tile.className = `gallery-item${isSelected ? ' is-selected' : ''}`;
    tile.setAttribute('aria-label', asset.originalFileName || 'Photo');

    const img = document.createElement('img');
    img.loading = 'lazy';
    img.alt = asset.originalFileName || '';
    img.src = `/api/thumbnail/${encodeURIComponent(asset.id)}?size=thumbnail`;
    tile.appendChild(img);

    if (isCover) {
      const badge = document.createElement('span');
      badge.className = 'gallery-cover-badge';
      badge.textContent = '★ Couverture';
      tile.appendChild(badge);
    }

    if (state.browse.selectMode) {
      const dot = document.createElement('span');
      dot.className = 'gallery-select-dot';
      dot.textContent = isSelected ? '✓' : '';
      tile.appendChild(dot);
    }

    tile.addEventListener('click', () => {
      if (state.browse.selectMode) {
        if (state.browse.selectedAssetIds.has(asset.id)) {
          state.browse.selectedAssetIds.delete(asset.id);
        } else {
          state.browse.selectedAssetIds.add(asset.id);
        }
        renderAlbumDetail();
        updateBulkBar();
      } else {
        openLightbox(index);
      }
    });

    fragment.appendChild(tile);
  });

  els.detailPhotosGrid.appendChild(fragment);
  updateBulkBar();
}

function updateBulkBar() {
  const count = state.browse.selectedAssetIds.size;
  const show = state.activeTab === 'albums' && state.browse.selectMode && count > 0;
  els.bulkStickyBar.classList.toggle('hidden', !show);
  if (show) {
    els.bulkCount.textContent =
      count === 1 ? '1 photo sélectionnée' : `${count} photos sélectionnées`;
  }
}

/* Lightbox */
function openLightbox(index) {
  const assets = state.browse.album?.assets || [];
  if (index < 0 || index >= assets.length) return;
  state.browse.lightboxIndex = index;
  renderLightbox();
  els.lightboxModal.classList.remove('hidden');
}

function closeLightbox() {
  state.browse.lightboxIndex = -1;
  els.lightboxModal.classList.add('hidden');
}

function renderLightbox() {
  const album = state.browse.album;
  const assets = album?.assets || [];
  const idx = state.browse.lightboxIndex;
  const asset = assets[idx];
  if (!asset) return;

  els.lightboxFilename.textContent = asset.originalFileName || 'Photo';
  els.lightboxCounter.textContent = `${idx + 1} / ${assets.length}`;
  els.lightboxImg.src = `/api/thumbnail/${encodeURIComponent(asset.id)}?size=preview`;
  els.lightboxPrevBtn.classList.toggle('hidden', assets.length <= 1);
  els.lightboxNextBtn.classList.toggle('hidden', assets.length <= 1);

  const isCover = asset.id === album.albumThumbnailAssetId;
  els.lightboxCoverBtn.textContent = isCover ? '★ Couverture actuelle' : '★ Couverture';
  els.lightboxCoverBtn.disabled = isCover;
}

async function removeAssetsFromCurrentAlbum(assetIds) {
  const album = state.browse.album;
  if (!album || assetIds.length === 0) return;

  const label =
    assetIds.length === 1
      ? 'Retirer cette photo de l’album ? (Elle restera en sécurité dans votre bibliothèque Immich.)'
      : `Retirer ces ${assetIds.length} photos de l’album ? (Elles resteront en sécurité dans votre bibliothèque Immich.)`;
  if (!confirm(label)) return;

  try {
    await apiJson(`/api/albums/${encodeURIComponent(album.id)}/assets`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetIds }),
    });
    closeLightbox();
    await Promise.all([loadAlbums(), openAlbumDetail(album.id)]);
    showToast(assetIds.length === 1 ? 'Photo retirée de l’album' : `${assetIds.length} photos retirées`);
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de retirer les photos.');
    }
  }
}

async function openMoveModal(assetIds) {
  const currentAlbum = state.browse.album;
  if (!currentAlbum || assetIds.length === 0) return;

  state.browse.moveAssetIds = [...assetIds];
  state.browse.moveTargetAlbumId = null;
  els.confirmMoveBtn.disabled = true;
  els.moveRemoveSourceCheck.checked = true;
  els.moveModalDesc.textContent =
    assetIds.length === 1
      ? 'Choisissez l’album de destination pour cette photo :'
      : `Choisissez l’album de destination pour ces ${assetIds.length} photos :`;

  // Load full album list when unlocked so user can move to any album
  let targetAlbums = state.albums;
  if (!state.config?.lockAlbumFilter) {
    try {
      const all = await apiJson('/api/albums?all=true');
      targetAlbums = all.albums || state.albums;
    } catch {
      // keep current list
    }
  }

  const options = targetAlbums.filter((a) => a.id !== currentAlbum.id);
  els.moveAlbumList.innerHTML = '';

  if (options.length === 0) {
    els.moveAlbumList.innerHTML = '<p class="setting-help">Créez d’abord un autre album pour pouvoir y déplacer des photos.</p>';
  } else {
    for (const album of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'move-album-option';
      btn.innerHTML = `<span>${escapeHtml(album.albumName)}</span><small style="color:var(--text-muted)">${formatPhotoCount(album.assetCount)}</small>`;
      btn.addEventListener('click', () => {
        state.browse.moveTargetAlbumId = album.id;
        for (const el of els.moveAlbumList.children) el.classList.remove('selected');
        btn.classList.add('selected');
        els.confirmMoveBtn.disabled = false;
      });
      els.moveAlbumList.appendChild(btn);
    }
  }

  els.moveModal.classList.remove('hidden');
}

/* ==========================================
   TAB 3: IMMICH KIOSK UI
   ========================================== */
function formatKioskIdLabel(id) {
  const lower = String(id).toLowerCase();
  if (lower === 'all') return 'Tous les albums';
  if (lower === 'owned') return 'Mes albums';
  if (lower === 'shared') return 'Albums partagés';
  if (lower === 'favorites' || lower === 'favourites') return 'Favoris';
  const album = state.albumIndex.get(id);
  return album ? album.albumName : `Album (${id.slice(0, 8)}…)`;
}

function hasUnsavedKioskChanges() {
  const a = [...state.kiosk.savedAlbumIds].sort().join(',');
  const b = [...state.kiosk.draftAlbumIds].sort().join(',');
  return a !== b || state.kiosk.savedOrder !== state.kiosk.draftOrder;
}

function renderKioskUI() {
  const { configured, savedAlbumIds, draftAlbumIds, draftOrder, watchConfig, kioskUrl, isSaving } = state.kiosk;

  if (configured && savedAlbumIds.length > 0) {
    els.kioskTabBadge.textContent = String(savedAlbumIds.length);
    els.kioskTabBadge.classList.remove('hidden');
  } else {
    els.kioskTabBadge.classList.add('hidden');
  }

  if (kioskUrl) {
    els.kioskOpenLink.href = kioskUrl;
    els.kioskOpenLink.classList.remove('hidden');
  } else {
    els.kioskOpenLink.classList.add('hidden');
  }

  els.kioskActiveChips.innerHTML = '';
  if (!configured) {
    const chip = document.createElement('span');
    chip.className = 'kiosk-chip muted-chip';
    chip.textContent = 'Non configuré';
    els.kioskActiveChips.appendChild(chip);
  } else if (savedAlbumIds.length === 0) {
    const chip = document.createElement('span');
    chip.className = 'kiosk-chip muted-chip';
    chip.textContent = 'Aucun album spécifique (toute la bibliothèque Immich)';
    els.kioskActiveChips.appendChild(chip);
  } else {
    for (const id of savedAlbumIds) {
      const chip = document.createElement('span');
      chip.className = 'kiosk-chip';
      chip.textContent = formatKioskIdLabel(id);
      els.kioskActiveChips.appendChild(chip);
    }
  }

  if (configured && state.kiosk.mode === 'file' && !watchConfig) {
    els.kioskWatchNote.textContent =
      'Conseil : activez « watch_config: true » sous « kiosk: » dans le fichier config.yaml d’Immich Kiosk pour que le cadre se mette à jour automatiquement sans redémarrer.';
    els.kioskWatchNote.classList.remove('hidden');
  } else if (configured && state.kiosk.mode === 'demo') {
    els.kioskWatchNote.textContent =
      'En mode démo, les changements simulent la mise à jour en direct du fichier config.yaml d’Immich Kiosk.';
    els.kioskWatchNote.classList.remove('hidden');
  } else {
    els.kioskWatchNote.classList.add('hidden');
  }

  els.kioskUnconfigured.classList.toggle('hidden', configured);
  els.kioskPickerSection.classList.toggle('hidden', !configured);

  for (const pill of els.orderPills) {
    pill.classList.toggle('active', pill.dataset.order === draftOrder);
  }

  els.kioskClearBtn.classList.toggle('hidden', !configured || draftAlbumIds.length === 0);

  els.kioskAlbumsGrid.innerHTML = '';
  if (configured) {
    const draftSet = new Set(draftAlbumIds);
    const fragment = document.createDocumentFragment();

    for (const album of state.albums) {
      const isSelected = draftSet.has(album.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `album-card${isSelected ? ' kiosk-selected' : ''}`;
      btn.setAttribute('aria-pressed', String(isSelected));

      const thumbWrap = createAlbumThumbElement(album);

      if (isSelected) {
        const badge = document.createElement('span');
        badge.className = 'album-badge-kiosk';
        badge.textContent = 'Affiché';
        thumbWrap.appendChild(badge);
      }

      const check = document.createElement('span');
      check.className = 'album-check';
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML =
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
      thumbWrap.appendChild(check);

      const info = document.createElement('div');
      info.className = 'album-info';

      const name = document.createElement('div');
      name.className = 'album-name';
      name.textContent = album.albumName;

      const meta = document.createElement('div');
      meta.className = 'album-meta';
      meta.textContent = formatPhotoCount(album.assetCount);

      info.append(name, meta);
      btn.append(thumbWrap, info);

      btn.addEventListener('click', () => {
        if (state.kiosk.isSaving) return;
        const idx = state.kiosk.draftAlbumIds.indexOf(album.id);
        if (idx === -1) state.kiosk.draftAlbumIds.push(album.id);
        else state.kiosk.draftAlbumIds.splice(idx, 1);
        renderKioskUI();
      });

      fragment.appendChild(btn);
    }

    els.kioskAlbumsGrid.appendChild(fragment);
  }

  const dirty = hasUnsavedKioskChanges();
  const showKioskSticky = state.activeTab === 'kiosk' && configured && dirty;
  els.kioskStickyBar.classList.toggle('hidden', !showKioskSticky);

  if (showKioskSticky) {
    const count = draftAlbumIds.length;
    els.kioskStickyCount.textContent =
      count === 0
        ? 'Aucun album sélectionné'
        : count === 1
          ? '1 album sélectionné'
          : `${count} albums sélectionnés`;
    els.kioskStickySub.textContent =
      count === 0
        ? 'Affichera toute la bibliothèque Immich'
        : draftAlbumIds.map(formatKioskIdLabel).join(', ');
    els.kioskSaveBtn.disabled = isSaving;
    els.kioskSaveBtn.textContent = isSaving ? 'Enregistrement...' : 'Appliquer sur le cadre';
  }
}

async function saveKioskSelection(albumIds, albumOrder) {
  if (state.kiosk.isSaving) return;
  state.kiosk.isSaving = true;
  renderKioskUI();

  try {
    const updated = await apiJson('/api/kiosk', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumIds, albumOrder }),
    });
    state.kiosk.savedAlbumIds = [...(updated.albumIds || [])];
    state.kiosk.draftAlbumIds = [...state.kiosk.savedAlbumIds];
    state.kiosk.savedOrder = updated.albumOrder || 'random';
    state.kiosk.draftOrder = state.kiosk.savedOrder;
    state.kiosk.watchConfig = Boolean(updated.watchConfig);
    showToast('Cadre photo Immich Kiosk mis à jour !');
    renderAlbums();
    renderBrowseAlbumList();
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de mettre à jour Immich Kiosk.');
    }
  } finally {
    state.kiosk.isSaving = false;
    renderKioskUI();
  }
}

function createAlbumPlaceholder() {
  const div = document.createElement('div');
  div.className = 'album-placeholder';
  div.innerHTML = `
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="3"></rect>
      <circle cx="8.5" cy="8.5" r="1.5"></circle>
      <polyline points="21 15 16 10 5 21"></polyline>
    </svg>
    <span>Pas encore d'aperçu</span>
  `;
  return div;
}

function updateSelectionUI() {
  const album = getSelectedAlbum();
  const pendingCount = state.photos.filter((p) => p.status === 'ready' || p.status === 'error').length;
  const totalCount = state.photos.length;

  if (album) {
    els.selectedAlbumHint.innerHTML = `Envoi vers <strong>${escapeHtml(album.albumName)}</strong> · <button type="button" class="btn-link inline-view-album" style="padding:0;font-size:inherit">Voir les photos →</button>`;
    const viewBtn = els.selectedAlbumHint.querySelector('.inline-view-album');
    if (viewBtn) {
      viewBtn.addEventListener('click', () => {
        setActiveTab('albums');
        openAlbumDetail(album.id);
      });
    }
  } else {
    els.selectedAlbumHint.textContent = 'Choisissez un album ci-dessus ou sélectionnez vos photos dès maintenant';
  }

  els.clearPhotosBtn.classList.toggle('hidden', totalCount === 0 || state.isUploading);

  const showSticky =
    state.activeTab === 'upload' && totalCount > 0 && els.doneView.classList.contains('hidden');
  els.stickyBar.classList.toggle('hidden', !showSticky);

  if (showSticky) {
    const totalBytes = state.photos.reduce((sum, p) => sum + p.file.size, 0);
    els.stickyCount.textContent = `${totalCount} ${totalCount === 1 ? 'photo' : 'photos'} (${formatFileSize(totalBytes)})`;

    if (album) {
      els.stickyTarget.textContent = `Vers « ${album.albumName} »`;
      els.uploadBtn.disabled = state.isUploading || pendingCount === 0;
      els.uploadBtn.textContent = state.isUploading
        ? 'Envoi en cours...'
        : pendingCount < totalCount
          ? `Réessayer (${pendingCount})`
          : pendingCount === 1
            ? 'Envoyer la photo'
            : `Envoyer ${pendingCount} photos`;
    } else {
      els.stickyTarget.textContent = 'Sélectionnez un album ci-dessus';
      els.uploadBtn.disabled = true;
      els.uploadBtn.textContent = 'Choisir un album';
    }
  }
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function addSelectedFiles(fileList) {
  if (!fileList || fileList.length === 0 || state.isUploading) return;

  if (!els.doneView.classList.contains('hidden')) {
    els.doneView.classList.add('hidden');
    els.stepAlbum.classList.remove('hidden');
    els.stepPhotos.classList.remove('hidden');
  }

  const maxBytes = (state.config?.maxFileSizeMb || 100) * 1024 * 1024;
  let skipped = 0;

  for (const file of Array.from(fileList)) {
    if (file.size > maxBytes) {
      skipped += 1;
      continue;
    }

    const exists = state.photos.some(
      (p) => p.file.name === file.name && p.file.size === file.size && p.file.lastModified === file.lastModified
    );
    if (exists) continue;

    const previewUrl = URL.createObjectURL(file);
    state.photos.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      file,
      previewUrl,
      status: 'ready',
      error: null,
    });
  }

  if (skipped > 0) {
    showToast(`${skipped} fichier(s) ignoré(s) : limite de ${state.config.maxFileSizeMb} Mo dépassée.`);
  }

  renderPhotoPreviews();
  updateSelectionUI();
}

function clearPhotos() {
  for (const photo of state.photos) {
    if (photo.previewUrl) URL.revokeObjectURL(photo.previewUrl);
  }
  state.photos = [];
  els.photoInput.value = '';
  els.uploadProgressCard.classList.add('hidden');
  renderPhotoPreviews();
  updateSelectionUI();
}

function removePhoto(photoId) {
  if (state.isUploading) return;
  const idx = state.photos.findIndex((p) => p.id === photoId);
  if (idx === -1) return;
  const [removed] = state.photos.splice(idx, 1);
  if (removed.previewUrl) URL.revokeObjectURL(removed.previewUrl);
  renderPhotoPreviews();
  updateSelectionUI();
}

function renderPhotoPreviews() {
  const hasPhotos = state.photos.length > 0;
  els.previewSection.classList.toggle('hidden', !hasPhotos);
  els.dropzone.classList.toggle('hidden', hasPhotos);
  els.previewGrid.innerHTML = '';

  if (!hasPhotos) return;

  const fragment = document.createDocumentFragment();
  for (const item of state.photos) {
    const tile = document.createElement('div');
    tile.className = 'photo-tile';

    const img = document.createElement('img');
    img.src = item.previewUrl;
    img.alt = item.file.name;
    img.addEventListener('error', () => {
      const fallback = document.createElement('div');
      fallback.className = 'photo-fallback';
      fallback.innerHTML = `
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <rect x="3" y="3" width="18" height="18" rx="3"></rect>
          <circle cx="8.5" cy="8.5" r="1.5"></circle>
          <polyline points="21 15 16 10 5 21"></polyline>
        </svg>
        <span>${escapeHtml(item.file.name.slice(0, 22))}</span>
      `;
      img.replaceWith(fallback);
    });
    tile.appendChild(img);

    if (!state.isUploading && item.status !== 'done' && item.status !== 'duplicate') {
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'photo-remove';
      rm.setAttribute('aria-label', `Retirer ${item.file.name}`);
      rm.textContent = '×';
      rm.addEventListener('click', () => removePhoto(item.id));
      tile.appendChild(rm);
    }

    if (item.status === 'uploading') {
      const overlay = document.createElement('div');
      overlay.className = 'photo-status';
      overlay.innerHTML = '<div class="spinner"></div><span>Envoi...</span>';
      tile.appendChild(overlay);
    } else if (item.status === 'done' || item.status === 'duplicate') {
      const overlay = document.createElement('div');
      overlay.className = 'photo-status done';
      overlay.innerHTML =
        item.status === 'duplicate'
          ? '<span>✓ Ajoutée<br><small>(déjà dans Immich)</small></span>'
          : '<span>✓ Ajoutée</span>';
      tile.appendChild(overlay);
    } else if (item.status === 'error') {
      const overlay = document.createElement('div');
      overlay.className = 'photo-status error';
      overlay.title = item.error || 'Échec de l’envoi';
      overlay.innerHTML = `<span>Échec<br><small>${escapeHtml((item.error || 'Réessayer').slice(0, 36))}</small></span>`;
      tile.appendChild(overlay);
    }

    fragment.appendChild(tile);
  }

  if (!state.isUploading) {
    const addMore = document.createElement('button');
    addMore.type = 'button';
    addMore.className = 'add-more-tile';
    addMore.innerHTML = `
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
        <line x1="12" y1="5" x2="12" y2="19"></line>
        <line x1="5" y1="12" x2="19" y2="12"></line>
      </svg>
      <span>Ajouter plus</span>
    `;
    addMore.addEventListener('click', () => els.photoInput.click());
    fragment.appendChild(addMore);
  }

  els.previewGrid.appendChild(fragment);
}

async function uploadSelectedPhotos() {
  const album = getSelectedAlbum();
  if (!album || state.isUploading) return;

  const queue = state.photos.filter((p) => p.status === 'ready' || p.status === 'error');
  if (queue.length === 0) return;

  state.isUploading = true;
  hideAlert();
  els.uploadProgressCard.classList.remove('hidden');
  updateSelectionUI();

  let completed = 0;
  let uploadedCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;

  const updateProgress = () => {
    const pct = Math.round((completed / queue.length) * 100);
    els.progressLabel.textContent = `Envoi vers « ${album.albumName} »...`;
    els.progressCount.textContent = `${completed} / ${queue.length}`;
    els.progressBar.style.width = `${pct}%`;
  };

  updateProgress();

  const CONCURRENCY = 2;
  let cursor = 0;

  async function worker() {
    while (cursor < queue.length) {
      const item = queue[cursor++];
      item.status = 'uploading';
      item.error = null;
      renderPhotoPreviews();

      try {
        const form = new FormData();
        form.append('albumId', album.id);
        form.append('lastModified', String(item.file.lastModified || Date.now()));
        form.append('photo', item.file, item.file.name);

        const result = await apiJson('/api/upload', { method: 'POST', body: form });

        if (result.status === 'duplicate') {
          item.status = 'duplicate';
          duplicateCount += 1;
        } else {
          item.status = 'done';
          uploadedCount += 1;
        }
      } catch (err) {
        item.status = 'error';
        item.error = err.message || 'Échec de l’envoi';
        failedCount += 1;
      }

      completed += 1;
      updateProgress();
      renderPhotoPreviews();
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));

  state.isUploading = false;

  if (uploadedCount + duplicateCount > 0) {
    state.lastAlbumId = album.id;
    state.lastUploadedAlbumId = album.id;
    localStorage.setItem(STORAGE_LAST_ALBUM, album.id);
  }

  if (failedCount === 0) {
    const totalSuccess = uploadedCount + duplicateCount;
    els.stepAlbum.classList.add('hidden');
    els.stepPhotos.classList.add('hidden');
    els.doneView.classList.remove('hidden');
    els.doneTitle.textContent = totalSuccess === 1 ? 'Photo ajoutée !' : `${totalSuccess} photos ajoutées !`;

    const alreadyOnKiosk = state.kiosk.savedAlbumIds.includes(album.id);
    els.doneSummary.textContent = alreadyOnKiosk
      ? totalSuccess === 1
        ? `Votre photo est maintenant dans « ${album.albumName} » et apparaîtra bientôt sur le cadre.`
        : `Vos photos sont maintenant dans « ${album.albumName} » et apparaîtront bientôt sur le cadre.`
      : totalSuccess === 1
        ? `Votre photo a bien été ajoutée à « ${album.albumName} ».`
        : `Vos photos ont bien été ajoutées à « ${album.albumName} ».`;

    els.doneShowOnKioskBtn.classList.toggle('hidden', !state.kiosk.configured || alreadyOnKiosk);

    if (duplicateCount > 0) {
      els.doneExtra.textContent =
        duplicateCount === totalSuccess
          ? totalSuccess === 1
            ? 'Cette photo était déjà sauvegardée dans Immich — elle a été ajoutée à l’album sans créer de doublon.'
            : 'Ces photos étaient déjà sauvegardées dans Immich — elles ont été ajoutées à l’album sans créer de doublon.'
          : `${duplicateCount} d'entre elles étaient déjà dans Immich et ont été liées à l’album sans doublon.`;
      els.doneExtra.classList.remove('hidden');
    } else {
      els.doneExtra.classList.add('hidden');
    }

    clearPhotos();
    await loadAlbums();
  } else {
    showAlert(
      `${failedCount} ${failedCount === 1 ? 'photo n’a' : 'photos n’ont'} pas pu être envoyée${failedCount === 1 ? '' : 's'}. Vous pouvez réessayer ci-dessous.`
    );
    updateSelectionUI();
    await loadAlbums();
  }
}

/* ==========================================
   EVENT LISTENERS
   ========================================== */
els.tabUploadBtn.addEventListener('click', () => setActiveTab('upload'));
els.tabAlbumsBtn.addEventListener('click', () => setActiveTab('albums'));
els.tabKioskBtn.addEventListener('click', () => setActiveTab('kiosk'));

els.pinForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = els.pinInput.value.trim();
  if (!pin) return;

  els.pinSubmit.disabled = true;
  els.pinError.classList.add('hidden');

  try {
    await apiJson('/api/auth/pin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
    });
    showMainApp();
    await Promise.all([loadAlbums(), loadKioskState()]);
  } catch (err) {
    els.pinError.textContent = err.message || 'Code PIN incorrect.';
    els.pinError.classList.remove('hidden');
    els.pinInput.select();
  } finally {
    els.pinSubmit.disabled = false;
  }
});

els.alertRetry.addEventListener('click', () => {
  loadAlbums();
  loadKioskState();
});

function openNewAlbumForm() {
  els.newAlbumForm.classList.remove('hidden');
  els.newAlbumError.classList.add('hidden');
  if (state.config?.newAlbumPrefix && !els.newAlbumName.value) {
    els.newAlbumName.value = state.config.newAlbumPrefix;
  }
  els.newAlbumName.focus();
  els.newAlbumName.setSelectionRange(els.newAlbumName.value.length, els.newAlbumName.value.length);
}

function closeNewAlbumForm() {
  els.newAlbumForm.classList.add('hidden');
  els.newAlbumName.value = '';
  els.newAlbumError.classList.add('hidden');
}

els.toggleNewAlbumBtn.addEventListener('click', () => {
  if (els.newAlbumForm.classList.contains('hidden')) openNewAlbumForm();
  else closeNewAlbumForm();
});
els.cancelNewAlbumBtn.addEventListener('click', closeNewAlbumForm);
els.emptyNewAlbumBtn.addEventListener('click', openNewAlbumForm);

els.newAlbumForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const albumName = els.newAlbumName.value.trim();
  if (!albumName) return;

  els.createAlbumSubmit.disabled = true;
  els.newAlbumError.classList.add('hidden');

  try {
    const data = await apiJson('/api/albums', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumName }),
    });

    const created = data.album;
    closeNewAlbumForm();

    const filter = getEffectiveFilter();
    if (filter && !state.showAllAlbums && !state.config.lockAlbumFilter) {
      const matches =
        state.config.albumFilterMode === 'prefix'
          ? created.albumName.toLowerCase().startsWith(filter.toLowerCase())
          : created.albumName.toLowerCase().includes(filter.toLowerCase());
      if (!matches) state.showAllAlbums = true;
    }

    state.selectedAlbumId = created.id;
    state.lastAlbumId = created.id;
    localStorage.setItem(STORAGE_LAST_ALBUM, created.id);
    await loadAlbums();
    showToast(`Album « ${created.albumName} » créé`);
  } catch (err) {
    els.newAlbumError.textContent = err.message || 'Impossible de créer l’album.';
    els.newAlbumError.classList.remove('hidden');
  } finally {
    els.createAlbumSubmit.disabled = false;
  }
});

function setShowAllAlbums(showAll) {
  if (state.showAllAlbums === showAll) return;
  state.showAllAlbums = showAll;
  loadAlbums();
}

els.pillFiltered.addEventListener('click', () => setShowAllAlbums(false));
els.pillAll.addEventListener('click', () => setShowAllAlbums(true));
els.browsePillFiltered.addEventListener('click', () => setShowAllAlbums(false));
els.browsePillAll.addEventListener('click', () => setShowAllAlbums(true));
els.kioskPillFiltered.addEventListener('click', () => setShowAllAlbums(false));
els.kioskPillAll.addEventListener('click', () => setShowAllAlbums(true));
els.emptyShowAllBtn.addEventListener('click', () => setShowAllAlbums(true));

els.albumSearch.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  renderAlbums();
});

els.dropzone.addEventListener('click', () => els.photoInput.click());
els.dropzone.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    els.photoInput.click();
  }
});

els.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  els.dropzone.classList.add('drag-over');
});
els.dropzone.addEventListener('dragleave', () => els.dropzone.classList.remove('drag-over'));
els.dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  els.dropzone.classList.remove('drag-over');
  addSelectedFiles(e.dataTransfer?.files);
});

els.photoInput.addEventListener('change', (e) => {
  addSelectedFiles(e.target.files);
  e.target.value = '';
});

els.clearPhotosBtn.addEventListener('click', clearPhotos);
els.uploadBtn.addEventListener('click', uploadSelectedPhotos);

els.doneShowOnKioskBtn.addEventListener('click', async () => {
  if (!state.lastUploadedAlbumId) return;
  await saveKioskSelection([state.lastUploadedAlbumId], state.kiosk.savedOrder);
  els.doneShowOnKioskBtn.classList.add('hidden');
});

els.doneViewAlbumBtn.addEventListener('click', () => {
  const id = state.lastUploadedAlbumId || state.selectedAlbumId;
  els.doneView.classList.add('hidden');
  els.stepAlbum.classList.remove('hidden');
  els.stepPhotos.classList.remove('hidden');
  setActiveTab('albums');
  if (id) openAlbumDetail(id);
});

els.doneMoreSameBtn.addEventListener('click', () => {
  els.doneView.classList.add('hidden');
  els.stepAlbum.classList.remove('hidden');
  els.stepPhotos.classList.remove('hidden');
  els.photoInput.click();
});

els.doneOtherAlbumBtn.addEventListener('click', () => {
  els.doneView.classList.add('hidden');
  els.stepAlbum.classList.remove('hidden');
  els.stepPhotos.classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

/* Browse / Album Detail Listeners */
els.detailBackBtn.addEventListener('click', () => {
  state.browse.album = null;
  state.browse.selectMode = false;
  state.browse.selectedAssetIds.clear();
  els.browseDetailView.classList.add('hidden');
  els.browseListView.classList.remove('hidden');
  updateBulkBar();
});

els.detailSelectBtn.addEventListener('click', () => {
  state.browse.selectMode = !state.browse.selectMode;
  if (!state.browse.selectMode) state.browse.selectedAssetIds.clear();
  renderAlbumDetail();
  updateBulkBar();
});

function jumpToUploadForCurrentAlbum() {
  if (!state.browse.album) return;
  state.selectedAlbumId = state.browse.album.id;
  els.doneView.classList.add('hidden');
  els.stepAlbum.classList.remove('hidden');
  els.stepPhotos.classList.remove('hidden');
  setActiveTab('upload');
  renderAlbums();
  updateSelectionUI();
  els.photoInput.click();
}

els.detailAddPhotosBtn.addEventListener('click', jumpToUploadForCurrentAlbum);
els.detailEmptyAddBtn.addEventListener('click', jumpToUploadForCurrentAlbum);

els.detailRenameBtn.addEventListener('click', () => {
  if (!state.browse.album) return;
  els.renameAlbumInput.value = state.browse.album.albumName;
  els.renameAlbumForm.classList.toggle('hidden');
  if (!els.renameAlbumForm.classList.contains('hidden')) {
    els.renameAlbumInput.focus();
    els.renameAlbumInput.select();
  }
});

els.detailDeleteBtn.addEventListener('click', async () => {
  const album = state.browse.album;
  if (!album) return;

  const confirmed = confirm(
    `Supprimer l’album « ${album.albumName} » ?\n\nLes photos ne seront PAS supprimées d’Immich — seul cet album sera retiré.`
  );
  if (!confirmed) return;

  els.detailDeleteBtn.disabled = true;
  try {
    await apiJson(`/api/albums/${encodeURIComponent(album.id)}`, {
      method: 'DELETE',
    });

    const deletedName = album.albumName;
    if (state.selectedAlbumId === album.id) state.selectedAlbumId = null;
    if (state.lastAlbumId === album.id) {
      state.lastAlbumId = null;
      localStorage.removeItem(STORAGE_LAST_ALBUM);
    }

    state.browse.album = null;
    state.browse.selectMode = false;
    state.browse.selectedAssetIds.clear();
    els.browseDetailView.classList.add('hidden');
    els.browseListView.classList.remove('hidden');
    updateBulkBar();

    await Promise.all([loadAlbums(), loadKioskState()]);
    showToast(`Album « ${deletedName} » supprimé`);
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de supprimer l’album.');
    }
  } finally {
    els.detailDeleteBtn.disabled = false;
  }
});

els.renameAlbumCancel.addEventListener('click', () => {
  els.renameAlbumForm.classList.add('hidden');
});

els.renameAlbumForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const album = state.browse.album;
  const newName = els.renameAlbumInput.value.trim();
  if (!album || !newName) return;

  try {
    const data = await apiJson(`/api/albums/${encodeURIComponent(album.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumName: newName }),
    });
    state.browse.album.albumName = data.album.albumName;
    els.renameAlbumForm.classList.add('hidden');
    renderAlbumDetail();
    await loadAlbums();
    showToast('Album renommé');
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de renommer l’album.');
    }
  }
});

els.bulkMoveBtn.addEventListener('click', () => {
  openMoveModal(Array.from(state.browse.selectedAssetIds));
});

els.bulkRemoveBtn.addEventListener('click', () => {
  removeAssetsFromCurrentAlbum(Array.from(state.browse.selectedAssetIds));
});

/* Lightbox Listeners */
els.lightboxCloseBtn.addEventListener('click', closeLightbox);
els.lightboxPrevBtn.addEventListener('click', () => {
  const len = state.browse.album?.assets?.length || 0;
  if (len < 2) return;
  state.browse.lightboxIndex = (state.browse.lightboxIndex - 1 + len) % len;
  renderLightbox();
});
els.lightboxNextBtn.addEventListener('click', () => {
  const len = state.browse.album?.assets?.length || 0;
  if (len < 2) return;
  state.browse.lightboxIndex = (state.browse.lightboxIndex + 1) % len;
  renderLightbox();
});

els.lightboxEditBtn.addEventListener('click', () => {
  const album = state.browse.album;
  const asset = album?.assets?.[state.browse.lightboxIndex];
  if (!album || !asset) return;
  photoEditor.open({ asset, albumId: album.id });
});

els.lightboxCoverBtn.addEventListener('click', async () => {
  const album = state.browse.album;
  const asset = album?.assets?.[state.browse.lightboxIndex];
  if (!album || !asset) return;

  try {
    await apiJson(`/api/albums/${encodeURIComponent(album.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ albumThumbnailAssetId: asset.id }),
    });
    album.albumThumbnailAssetId = asset.id;
    renderLightbox();
    renderAlbumDetail();
    await loadAlbums();
    showToast('Photo définie comme couverture !');
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de changer la couverture.');
    }
  }
});

els.lightboxMoveBtn.addEventListener('click', () => {
  const asset = state.browse.album?.assets?.[state.browse.lightboxIndex];
  if (asset) openMoveModal([asset.id]);
});

els.lightboxRemoveBtn.addEventListener('click', () => {
  const asset = state.browse.album?.assets?.[state.browse.lightboxIndex];
  if (asset) removeAssetsFromCurrentAlbum([asset.id]);
});

/* Move / Copy Modal Listeners */
els.closeMoveBtn.addEventListener('click', () => els.moveModal.classList.add('hidden'));
els.moveModal.addEventListener('click', (e) => {
  if (e.target === els.moveModal) els.moveModal.classList.add('hidden');
});

els.confirmMoveBtn.addEventListener('click', async () => {
  const sourceAlbum = state.browse.album;
  const targetId = state.browse.moveTargetAlbumId;
  const assetIds = state.browse.moveAssetIds;
  const removeFromSource = els.moveRemoveSourceCheck.checked;
  if (!sourceAlbum || !targetId || assetIds.length === 0) return;

  els.confirmMoveBtn.disabled = true;
  try {
    await apiJson(`/api/albums/${encodeURIComponent(targetId)}/assets`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetIds }),
    });

    if (removeFromSource) {
      await apiJson(`/api/albums/${encodeURIComponent(sourceAlbum.id)}/assets`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assetIds }),
      });
    }

    els.moveModal.classList.add('hidden');
    closeLightbox();
    await Promise.all([loadAlbums(), openAlbumDetail(sourceAlbum.id)]);
    showToast(removeFromSource ? 'Déplacé avec succès !' : 'Copié dans l’album !');
  } catch (err) {
    if (err.message !== 'PIN_REQUIRED') {
      showAlert(err.message || 'Impossible de déplacer les photos.');
    }
  } finally {
    els.confirmMoveBtn.disabled = false;
  }
});

/* Kiosk Controls */
for (const pill of els.orderPills) {
  pill.addEventListener('click', () => {
    if (state.kiosk.isSaving) return;
    state.kiosk.draftOrder = pill.dataset.order;
    renderKioskUI();
  });
}

els.kioskClearBtn.addEventListener('click', () => {
  if (state.kiosk.isSaving) return;
  state.kiosk.draftAlbumIds = [];
  renderKioskUI();
});

els.kioskSaveBtn.addEventListener('click', () => {
  saveKioskSelection(state.kiosk.draftAlbumIds, state.kiosk.draftOrder);
});

/* Settings Modal */
els.settingsBtn.addEventListener('click', () => {
  els.customFilterInput.value = getEffectiveFilter();
  els.settingsModal.classList.remove('hidden');
});

els.closeSettingsBtn.addEventListener('click', () => els.settingsModal.classList.add('hidden'));
els.settingsModal.addEventListener('click', (e) => {
  if (e.target === els.settingsModal) els.settingsModal.classList.add('hidden');
});

els.saveFilterBtn.addEventListener('click', () => {
  const val = els.customFilterInput.value.trim();
  state.customFilter = val;
  state.showAllAlbums = false;
  localStorage.setItem(STORAGE_CUSTOM_FILTER, val);
  els.settingsModal.classList.add('hidden');
  loadAlbums();
  showToast(val ? `Affichage des albums « ${val} »` : 'Affichage de tous les albums');
});

els.resetFilterBtn.addEventListener('click', () => {
  state.customFilter = null;
  state.showAllAlbums = false;
  localStorage.removeItem(STORAGE_CUSTOM_FILTER);
  els.settingsModal.classList.add('hidden');
  loadAlbums();
  showToast('Filtre réinitialisé');
});

els.logoutBtn.addEventListener('click', async () => {
  await fetch('/api/auth/logout', { method: 'POST' });
  els.settingsModal.classList.add('hidden');
  clearPhotos();
  showPinGate();
});

/* Keyboard support for Lightbox */
window.addEventListener('keydown', (e) => {
  if (!els.lightboxModal.classList.contains('hidden') && document.getElementById('editor-modal').classList.contains('hidden')) {
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowLeft') els.lightboxPrevBtn.click();
    else if (e.key === 'ArrowRight') els.lightboxNextBtn.click();
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

init();
