import type { App, TFile, Vault } from 'obsidian';

const { Plugin, PluginSettingTab, Modal, Notice, Setting, normalizePath, requestUrl } = require('obsidian');

const SEARCH_ENDPOINT = 'https://api.openverse.org/v1/images/';
const MAX_RESULTS = 20;
const UNTITLED = 'Untitled image';
const UNKNOWN_CREATOR = 'Unknown photographer';
const NO_EDITOR = 'Open a note first, then search again.';
const SEARCH_ERROR = 'Could not reach Openverse. Check your connection and try again.';
const DOWNLOAD_ERROR = 'That image could not be downloaded. Try another one.';

const LICENSE_FILTERS = {
  all: 'All',
  by: 'CC BY',
  'by-sa': 'CC BY-SA',
  'by-nc': 'CC BY-NC',
  'by-nd': 'CC BY-ND',
  cc0: 'CC0',
  pdm: 'Public Domain Mark',
};

const DEFAULT_SETTINGS = {
  attachmentsFolder: '',
  maxResults: MAX_RESULTS,
  attribution: true,
  license: 'all',
};

function buildSearchUrl(query: string, { pageSize = MAX_RESULTS, license = 'all', page = 1 } = {}) {
  const url = new URL(SEARCH_ENDPOINT);
  url.searchParams.set('q', query);
  url.searchParams.set('page_size', String(pageSize));
  if (license && license !== 'all') url.searchParams.set('license', license);
  url.searchParams.set('page', String(page));
  return url.toString();
}

function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

function webUrl(value: unknown) {
  const candidate = text(value);
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' || url.protocol === 'http:' ? candidate : '';
  } catch {
    return '';
  }
}

function parseResults(json: unknown) {
  const entries = (json as { results?: unknown })?.results;
  if (!Array.isArray(entries)) return [];
  return entries.flatMap((entry) => {
    const url = webUrl(entry?.url);
    if (!url) return [];
    return [{
      id: text(entry.id),
      title: text(entry.title) || UNTITLED,
      creator: text(entry.creator) || UNKNOWN_CREATOR,
      license: text(entry.license).toLowerCase(),
      licenseVersion: text(entry.license_version),
      licenseUrl: webUrl(entry.license_url),
      url,
      thumbnailUrl: webUrl(entry.thumbnail),
      foreignLandingUrl: webUrl(entry.foreign_landing_url),
      attribution: text(entry.attribution),
    }];
  });
}

type SearchResult = ReturnType<typeof parseResults>[number];

function sanitizeFilename(name: string) {
  const cleaned = text(name).split('?')[0]
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, '')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!cleaned) return 'image.jpg';
  const hasExtension = cleaned.includes('.');
  const safeName = /^(?:CON|PRN|AUX|NUL|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3]) *(?:\.|$)/i.test(cleaned)
    ? '_' + cleaned
    : cleaned;
  if (!hasExtension) return safeName.slice(0, 120) + '.jpg';
  const dot = safeName.lastIndexOf('.');
  const extension = safeName.slice(dot);
  return safeName.slice(0, dot).slice(0, 120) + extension;
}

function filenameFromUrl(url: string) {
  const segment = new URL(url).pathname.split('/').pop() || '';
  let name = segment;
  try {
    name = decodeURIComponent(segment);
  } catch {
    // Some providers return malformed percent escapes.
  }
  return sanitizeFilename(name.replace(/[\[\]#^]/g, ''));
}

function buildEmbedText(filename: string) {
  return '![[' + filename + ']]';
}

function licenseLabel(license: string, version: string) {
  const code = text(license).toLowerCase();
  if (!code) return 'License unknown';
  const label = code === 'pdm' ? 'Public Domain Mark' : code === 'cc0' ? 'CC0' : 'CC ' + code.toUpperCase();
  return version ? label + ' ' + version : label;
}

function buildAttribution(creator: string, license: string, licenseVersion: string) {
  const name = (text(creator) || UNKNOWN_CREATOR).replace(/\s+/g, ' ').replace(/[\\*_\x60[\]<>]/g, '\\$&');
  return '*Photo by ' + name + ', ' + licenseLabel(license, licenseVersion) + ', via Openverse*';
}

function resultLimit(value: unknown) {
  const count = Number(value);
  return Number.isInteger(count) ? Math.min(MAX_RESULTS, Math.max(1, count)) : MAX_RESULTS;
}

function attachmentPath(vault: Vault, override: string, note: TFile) {
  const configurable = vault as Vault & {
    getConfig?: (key: string) => unknown;
    config?: { attachmentFolderPath?: unknown };
  };
  const folder = text(override)
    || text(configurable.getConfig?.('attachmentFolderPath'))
    || text(configurable.config?.attachmentFolderPath)
    || 'attachments';
  if (folder === '.' || folder === '/') return '';
  if (/^[a-z]:/i.test(folder) || folder.split(/[\\/]/).includes('..')) throw new Error('Invalid folder path');
  const path = !override && folder.startsWith('./')
    ? normalizePath([note.parent?.path, folder.slice(2)].filter(Boolean).join('/'))
    : normalizePath(folder);
  return path === '.' || path === '/' ? '' : path;
}

async function ensureFolder(vault: Vault, folder: string) {
  if (!folder) return;
  let path = '';
  for (const segment of folder.split('/')) {
    path = path ? path + '/' + segment : segment;
    if (await vault.adapter.exists(path)) continue;
    try {
      await vault.createFolder(path);
    } catch (error) {
      if (!await vault.adapter.exists(path)) throw error;
    }
  }
}

async function saveImage(vault: Vault, folder: string, filename: string, bytes: ArrayBuffer, isOpen: () => boolean) {
  const dot = filename.lastIndexOf('.');
  for (let suffix = 0; isOpen(); suffix++) {
    const name = suffix === 0 ? filename : filename.slice(0, dot) + '-' + suffix + filename.slice(dot);
    const path = folder ? folder + '/' + name : name;
    if (await vault.adapter.exists(path)) continue;
    if (!isOpen()) return null;
    try {
      return await vault.createBinary(path, bytes);
    } catch (error) {
      if (!await vault.adapter.exists(path)) throw error;
    }
  }
  return null;
}

function activeNote(app: App) {
  const target = app.workspace.activeEditor;
  if (!target?.editor || target.file?.extension !== 'md') return null;
  return { editor: target.editor, file: target.file };
}

class ImageSearchModal extends Modal {
  declare plugin: ImageSearchEmbedPlugin;
  declare input: HTMLInputElement;
  declare searchButton: HTMLButtonElement;
  declare status: HTMLElement;
  declare actions: HTMLElement;
  declare grid: HTMLElement;
  results: SearchResult[] = [];
  cards: HTMLButtonElement[] = [];
  selected = -1;
  searchRequest: AbortController | null = null;
  downloading = false;
  closed = false;

  constructor(app: App, plugin: ImageSearchEmbedPlugin) {
    super(app);
    this.plugin = plugin;
  }

  onOpen() {
    this.setTitle('Search for an image');
    this.modalEl.addClass('image-search-embed-modal');
    const form = this.contentEl.createEl('form', { cls: 'ise-search' });
    this.input = form.createEl('input', {
      type: 'search',
      placeholder: 'Search for images',
      attr: { 'aria-label': 'Search for images', enterkeyhint: 'search' },
    });
    this.searchButton = form.createEl('button', { type: 'submit', text: 'Search' });
    this.searchButton.addClass('mod-cta');
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      void this.search(this.input.value);
    });
    this.status = this.contentEl.createDiv({ cls: 'ise-status', attr: { role: 'status', 'aria-atomic': 'true' } });
    this.actions = this.contentEl.createDiv({ cls: 'ise-actions' });
    this.grid = this.contentEl.createDiv({ cls: 'ise-grid', attr: { role: 'group', 'aria-label': 'Image results' } });
    this.input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown' && this.cards.length && !this.downloading) {
        event.preventDefault();
        this.select(this.selected, true);
      }
    });
    this.grid.addEventListener('keydown', (event) => this.navigate(event));
    this.input.focus();
  }

  onClose() {
    this.closed = true;
    this.searchRequest?.abort();
    this.contentEl.empty();
  }

  showStatus(message: string, state = '', retry?: () => void) {
    this.status.dataset.state = state;
    this.status.textContent = message;
    this.actions.empty();
    if (retry) {
      this.actions.createEl('button', { type: 'button', text: 'Retry' }).addEventListener('click', retry);
    }
  }

  async search(value: string) {
    if (this.closed || this.downloading) return;
    const query = value.trim();
    this.searchRequest?.abort();
    this.searchRequest = null;
    this.renderResults([]);
    if (!query) {
      this.showStatus('Enter a few words to search for images.');
      this.input.focus();
      return;
    }
    if (this.actions.contains(this.actions.ownerDocument.activeElement)) this.input.focus();
    this.showStatus('Searching Openverse\u2026', 'loading');

    const controller = new AbortController();
    this.searchRequest = controller;
    const timer = setTimeout(() => controller.abort(), 15000);
    const { maxResults, license } = this.plugin.settings;
    try {
      const response = await fetch(buildSearchUrl(query, { pageSize: maxResults, license }), {
        signal: controller.signal,
        credentials: 'omit',
      });
      if (response.status === 429) {
        if (!this.closed && this.searchRequest === controller) {
          this.searchFailure(query, 'Openverse is receiving too many requests. Wait a moment and try again.');
        }
        return;
      }
      if (!response.ok) throw new Error('Search failed');
      const json = await response.json();
      if (!Array.isArray(json?.results)) throw new Error('Invalid search response');
      if (this.closed || this.searchRequest !== controller) return;
      const results = parseResults(json);
      this.renderResults(results);
      this.showStatus(results.length
        ? results.length + (results.length === 1 ? ' image found.' : ' images found.')
        : "No images found for '" + query + "'. Try different words.");
    } catch {
      if (!this.closed && this.searchRequest === controller) this.searchFailure(query, SEARCH_ERROR);
    } finally {
      clearTimeout(timer);
      if (this.searchRequest === controller) this.searchRequest = null;
    }
  }

  searchFailure(query: string, message: string) {
    this.showStatus(message, 'error', () => { void this.search(query); });
  }

  renderResults(results: SearchResult[]) {
    this.results = results;
    this.grid.empty();
    this.cards = results.map((result, index) => {
      const card = this.grid.createEl('button', { cls: 'ise-result', type: 'button' });
      const preview = card.createSpan({ cls: 'ise-preview' });
      const noPreview = () => {
        preview.empty();
        preview.createSpan({ text: 'Preview unavailable' });
      };
      if (result.thumbnailUrl) {
        const thumbnail = preview.createEl('img', {
          attr: { src: result.thumbnailUrl, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' },
        });
        thumbnail.addEventListener('error', noPreview, { once: true });
      } else {
        noPreview();
      }
      const details = card.createSpan({ cls: 'ise-details' });
      details.createSpan({ cls: 'ise-title', text: result.title });
      details.createSpan({ cls: 'ise-creator', text: result.creator });
      details.createSpan({ cls: 'ise-license', text: licenseLabel(result.license, result.licenseVersion) });
      card.tabIndex = -1;
      card.addEventListener('focus', () => this.select(index));
      card.addEventListener('click', () => { void this.pick(index); });
      return card;
    });
    this.selected = -1;
    if (results.length) this.select(0);
  }

  select(index: number, focus = false) {
    const card = this.cards[index];
    if (!card) return;
    const previous = this.cards[this.selected];
    if (previous && previous !== card) {
      previous.removeClass('is-selected');
      previous.tabIndex = -1;
    }
    this.selected = index;
    card.addClass('is-selected');
    card.tabIndex = 0;
    if (focus) card.focus();
  }

  navigate(event: KeyboardEvent) {
    if (this.downloading || !this.cards.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      void this.pick(this.selected);
      return;
    }
    const nextRow = this.cards.findIndex((card) => card.offsetTop !== this.cards[0].offsetTop);
    const columns = nextRow < 0 ? this.cards.length : nextRow;
    const offsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    this.select(Math.max(0, Math.min(this.selected + offset, this.cards.length - 1)), true);
  }

  async pick(index: number) {
    const result = this.results[index];
    if (!result || this.closed || this.downloading) return;
    const target = activeNote(this.plugin.app);
    if (!target) {
      this.showStatus(NO_EDITOR, 'error');
      return;
    }
    this.select(index);
    this.downloading = true;
    this.searchButton.disabled = true;
    this.grid.setAttribute('aria-busy', 'true');
    this.showStatus('Downloading image\u2026', 'loading');
    const { app, settings } = this.plugin;
    const sameNote = () => {
      const current = activeNote(app);
      return current?.editor === target.editor && current.file === target.file;
    };
    let filename: string;
    try {
      const response = await requestUrl({ url: result.url, method: 'GET' });
      const contentType = text(response.headers?.['content-type']).toLowerCase();
      if (response.status < 200 || response.status >= 300 || !response.arrayBuffer?.byteLength
        || /^(?:text\/|application\/(?:json|xml))/.test(contentType)) {
        throw new Error('Invalid image response');
      }
      if (this.closed) return;
      if (!sameNote()) {
        this.showStatus(NO_EDITOR, 'error');
        return;
      }
      const folder = attachmentPath(app.vault, settings.attachmentsFolder, target.file);
      await ensureFolder(app.vault, folder);
      const image = await saveImage(app.vault, folder, filenameFromUrl(result.url), response.arrayBuffer,
        () => !this.closed && sameNote());
      if (this.closed) return;
      if (!image || !sameNote()) {
        this.showStatus(NO_EDITOR, 'error');
        return;
      }
      filename = image.name;
    } catch {
      if (!this.closed) this.showStatus(DOWNLOAD_ERROR, 'error', () => {
        this.select(index, true);
        void this.pick(index);
      });
      return;
    } finally {
      this.downloading = false;
      this.searchButton.disabled = false;
      this.grid.removeAttribute('aria-busy');
    }
    try {
      const embed = buildEmbedText(filename);
      const credit = buildAttribution(result.creator, result.license, result.licenseVersion);
      target.editor.replaceSelection(settings.attribution ? embed + '\n' + credit : embed);
    } catch {
      this.showStatus('The image was saved, but it could not be added to this note. Open the note and insert it from your files.', 'error');
      return;
    }
    this.close();
  }
}

class ImageSearchSettings extends PluginSettingTab {
  declare plugin: ImageSearchEmbedPlugin;

  constructor(app: App, plugin: ImageSearchEmbedPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl, plugin } = this;
    containerEl.empty();
    const update = async (changes: Partial<typeof DEFAULT_SETTINGS>) => {
      try {
        await plugin.updateSettings(changes);
      } catch {
        new Notice('Could not save Image Search settings. Try again.');
      }
    };
    new Setting(containerEl)
      .setName('Attachments folder')
      .setDesc('Use a folder path in this vault. Leave blank to use the vault default.')
      .addText((input) => input.setPlaceholder('Use vault default')
        .setValue(plugin.settings.attachmentsFolder)
        .onChange((value) => update({ attachmentsFolder: value.trim() })));
    new Setting(containerEl)
      .setName('Maximum results')
      .setDesc('Show between 1 and 20 images per search.')
      .addText((input) => {
        input.inputEl.type = 'number';
        input.inputEl.min = '1';
        input.inputEl.max = String(MAX_RESULTS);
        input.setValue(String(plugin.settings.maxResults));
        input.inputEl.addEventListener('change', () => {
          const maxResults = input.inputEl.value === '' ? MAX_RESULTS : resultLimit(input.inputEl.value);
          input.setValue(String(maxResults));
          void update({ maxResults });
        });
      });
    new Setting(containerEl)
      .setName('Include attribution')
      .setDesc('Add a line crediting the photographer and license below the image.')
      .addToggle((toggle) => toggle.setValue(plugin.settings.attribution)
        .onChange((attribution) => update({ attribution })));
    new Setting(containerEl)
      .setName('License filter')
      .setDesc('Limit searches to images with this license.')
      .addDropdown((dropdown) => dropdown.addOptions(LICENSE_FILTERS)
        .setValue(plugin.settings.license)
        .onChange((license) => update({ license })));
  }
}

class ImageSearchEmbedPlugin extends Plugin {
  declare app: App;
  settings = { ...DEFAULT_SETTINGS };
  settingsSave: Promise<void> = Promise.resolve();
  modal: ImageSearchModal | null = null;

  async onload() {
    const saved = await this.loadData();
    this.settings = {
      attachmentsFolder: text(saved?.attachmentsFolder),
      maxResults: resultLimit(saved?.maxResults ?? MAX_RESULTS),
      attribution: typeof saved?.attribution === 'boolean' ? saved.attribution : DEFAULT_SETTINGS.attribution,
      license: Object.prototype.hasOwnProperty.call(LICENSE_FILTERS, saved?.license) ? saved.license : DEFAULT_SETTINGS.license,
    };
    this.addCommand({
      id: 'search-and-embed',
      name: 'Search and embed an image',
      callback: () => {
        if (this.modal && !this.modal.closed) return;
        this.modal = new ImageSearchModal(this.app, this);
        this.modal.open();
      },
    });
    this.addSettingTab(new ImageSearchSettings(this.app, this));
  }

  onunload() {
    if (this.modal && !this.modal.closed) this.modal.close();
  }

  updateSettings(changes: Partial<typeof DEFAULT_SETTINGS>) {
    const settings = { ...this.settings, ...changes };
    this.settings = settings;
    this.settingsSave = this.settingsSave.catch(() => {}).then(() => this.saveData(settings));
    return this.settingsSave;
  }
}

module.exports = ImageSearchEmbedPlugin;
module.exports.__test = { buildSearchUrl, parseResults, sanitizeFilename, buildEmbedText, buildAttribution };
