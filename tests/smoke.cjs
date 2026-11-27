const assert = require('node:assert/strict');
const Module = require('node:module');

const document = { activeElement: null };

class FakeElement {
  constructor(tag, options = {}) {
    this.tag = tag;
    this.textContent = options.text || '';
    this.classes = new Set(options.cls ? [options.cls] : []);
    this.attributes = { ...options.attr };
    this.children = [];
    this.listeners = {};
    this.dataset = {};
    this.ownerDocument = document;
    this.offsetTop = 0;
    this.tabIndex = 0;
  }

  createEl(tag, options) {
    const element = new FakeElement(tag, options);
    this.children.push(element);
    return element;
  }

  createDiv(options) { return this.createEl('div', options); }
  createSpan(options) { return this.createEl('span', options); }
  empty() { this.children = []; }
  addClass(name) { this.classes.add(name); }
  removeClass(name) { this.classes.delete(name); }
  setAttribute(name, value) { this.attributes[name] = value; }
  removeAttribute(name) { delete this.attributes[name]; }
  contains(child) { return this === child || this.children.some((element) => element.contains(child)); }

  focus() {
    if (document.activeElement === this) return;
    document.activeElement = this;
    this.emit('focus');
  }

  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }

  emit(name, details = {}) {
    const event = { preventDefault() { this.defaultPrevented = true; }, ...details };
    for (const fn of this.listeners[name] || []) fn(event);
    return event;
  }
}

class FakeModal {
  constructor(app) {
    this.app = app;
    this.modalEl = new FakeElement('modal');
    this.contentEl = this.modalEl.createDiv();
  }
  setTitle(title) { this.title = title; }
  open() { this.onOpen(); }
  close() { this.onClose(); }
}

class FakePlugin {
  constructor(app, saved) { this.app = app; this.saved = saved; }
  async loadData() { return this.saved; }
  async saveData(data) { this.saved = data; }
  addCommand(command) { this.command = command; }
  addSettingTab(tab) { this.tab = tab; }
}

let download;
const obsidian = {
  Modal: FakeModal,
  Plugin: FakePlugin,
  PluginSettingTab: class { constructor(app, plugin) { Object.assign(this, { app, plugin }); } },
  normalizePath: (path) => path.replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''),
  requestUrl: (request) => download(request),
};

const originalLoad = Module._load;
let ImageSearchEmbed;
try {
  Module._load = function (name, ...args) {
    return name === 'obsidian' ? obsidian : originalLoad.call(this, name, ...args);
  };
  ImageSearchEmbed = require('../main.js');
} finally {
  Module._load = originalLoad;
}

const { buildSearchUrl, parseResults, sanitizeFilename, buildEmbedText, buildAttribution } = ImageSearchEmbed.__test;
const mountain = {
  id: 'f561777d-24ea-483f-9cf8-f17aa1fd6aa3',
  title: 'Mountains',
  foreign_landing_url: 'https://www.flickr.com/photos/22178197@N00/16129656628',
  url: 'https://live.staticflickr.com/7539/16129656628_ddd1db38c2_b.jpg',
  creator: 'Kamil Porembi\u0144ski',
  license: 'by-sa',
  license_version: '2.0',
  license_url: 'https://creativecommons.org/licenses/by-sa/2.0/',
  thumbnail: 'https://api.openverse.org/v1/images/f561777d-24ea-483f-9cf8-f17aa1fd6aa3/thumb/',
  attribution: '"Mountains" by Kamil Porembi\u0144ski is licensed under CC BY-SA 2.0.',
};
const sea = { ...mountain, id: 'sea', title: 'Sea', url: 'https://example.com/blue%20sea.webp?size=full' };

function checkPureFunctions() {
  const defaults = new URL(buildSearchUrl('snow + sea & caf\u00e9', { license: 'all' }));
  assert.equal(defaults.origin + defaults.pathname, 'https://api.openverse.org/v1/images/');
  assert.equal(defaults.searchParams.get('q'), 'snow + sea & caf\u00e9');
  assert.equal(defaults.searchParams.get('page_size'), '20');
  assert.equal(defaults.searchParams.get('page'), '1');
  assert.equal(defaults.searchParams.has('license'), false);

  const filtered = new URL(buildSearchUrl('sea', { pageSize: 8, license: 'by-sa', page: 3 }));
  assert.equal(filtered.searchParams.get('page_size'), '8');
  assert.equal(filtered.searchParams.get('license'), 'by-sa');
  assert.equal(filtered.searchParams.get('page'), '3');

  const results = parseResults({ results: [mountain, { title: '  ', url: sea.url }, null, {}, { url: 'javascript:alert(1)' }] });
  assert.deepEqual(results, [{
    id: mountain.id,
    title: 'Mountains',
    creator: mountain.creator,
    license: 'by-sa',
    licenseVersion: '2.0',
    licenseUrl: mountain.license_url,
    url: mountain.url,
    thumbnailUrl: mountain.thumbnail,
    foreignLandingUrl: mountain.foreign_landing_url,
    attribution: mountain.attribution,
  }, {
    id: '',
    title: 'Untitled image',
    creator: 'Unknown photographer',
    license: '',
    licenseVersion: '',
    licenseUrl: '',
    url: sea.url,
    thumbnailUrl: '',
    foreignLandingUrl: '',
    attribution: '',
  }]);
  assert.deepEqual(parseResults(null), []);
  assert.equal(sanitizeFilename(' .ba<>d:"/\\|*\x01.png. ?token=foo'), 'bad.png');
  assert.equal(sanitizeFilename(' .. '), 'image.jpg');
  assert.equal(sanitizeFilename('mountain'), 'mountain.jpg');
  assert.equal(sanitizeFilename('CON.jpg'), '_CON.jpg');
  assert.equal(buildEmbedText('mountain.jpg'), '![[mountain.jpg]]');
  assert.equal(buildAttribution(mountain.creator, 'by-sa', '2.0'), '*Photo by Kamil Porembi\u0144ski, CC BY-SA 2.0, via Openverse*');
  assert.equal(buildAttribution('', 'cc0', '1.0'), '*Photo by Unknown photographer, CC0 1.0, via Openverse*');
}

const tick = () => new Promise(setImmediate);
const ok = (results) => ({ ok: true, status: 200, json: async () => ({ results }) });
const bytes = new Uint8Array([0xff, 0xd8, 0xff]).buffer;

async function fixture(saved = {}, folder) {
  const files = new Map();
  const folders = new Set();
  const inserts = [];
  const note = {
    editor: { replaceSelection: (value) => inserts.push(value) },
    file: { extension: 'md', parent: { path: 'Notes' } },
  };
  const app = {
    workspace: { activeEditor: note },
    vault: {
      getConfig: () => folder,
      adapter: { exists: async (path) => folders.has(path) || files.has(path) },
      createFolder: async (path) => { folders.add(path); },
      createBinary: async (path, data) => {
        assert.equal(files.has(path), false);
        files.set(path, data);
        return { name: path.split('/').pop() };
      },
    },
  };
  const plugin = new ImageSearchEmbed(app, saved);
  await plugin.onload();
  assert.equal(plugin.command.name, 'Search and embed an image');
  assert.ok(plugin.tab);
  plugin.command.callback();
  const modal = plugin.modal;
  assert.equal(document.activeElement, modal.input);
  return { app, plugin, modal, files, folders, inserts, note };
}

async function checkSearchAndEmbed() {
  const { modal, files, folders, inserts } = await fixture({ maxResults: 7, license: 'by-sa' }, 'Media');
  const collision = 'Media/blue sea.webp';
  files.set(collision, 'existing file');
  let finishSearch;
  global.fetch = (url) => {
    const params = new URL(url).searchParams;
    assert.equal(params.get('q'), 'mountain and sea');
    assert.equal(params.get('page_size'), '7');
    assert.equal(params.get('license'), 'by-sa');
    return new Promise((resolve) => { finishSearch = resolve; });
  };
  modal.input.value = 'mountain and sea';
  assert.equal(modal.contentEl.children[0].emit('submit').defaultPrevented, true);
  assert.equal(modal.status.textContent, 'Searching Openverse\u2026');
  finishSearch(ok([mountain, sea]));
  await tick();
  assert.equal(modal.cards.length, 2);
  assert.equal(modal.cards[0].children[0].children[0].attributes.src, mountain.thumbnail);
  assert.equal(modal.cards[0].children[1].children[2].textContent, 'CC BY-SA 2.0');
  assert.equal(modal.selected, 0);
  modal.input.emit('keydown', { key: 'ArrowDown' });
  assert.equal(document.activeElement, modal.cards[0]);
  modal.grid.emit('keydown', { key: 'ArrowRight' });
  assert.equal(modal.selected, 1);
  assert.ok(modal.cards[1].classes.has('is-selected'));
  modal.grid.emit('keydown', { key: 'ArrowLeft' });
  assert.equal(modal.selected, 0);
  modal.cards[1].offsetTop = 100;
  modal.grid.emit('keydown', { key: 'ArrowDown' });
  assert.equal(modal.selected, 1);
  modal.grid.emit('keydown', { key: 'ArrowUp' });
  assert.equal(modal.selected, 0);
  modal.grid.emit('keydown', { key: 'ArrowDown' });

  download = async ({ url }) => {
    assert.equal(url, sea.url);
    return { status: 200, arrayBuffer: bytes };
  };
  assert.equal(modal.grid.emit('keydown', { key: 'Enter' }).defaultPrevented, true);
  await tick();
  assert.ok(folders.has('Media'));
  assert.equal(files.get(collision), 'existing file');
  assert.equal(files.get('Media/blue sea-1.webp'), bytes);
  assert.deepEqual(inserts, ['![[blue sea-1.webp]]\n*Photo by Kamil Porembi\u0144ski, CC BY-SA 2.0, via Openverse*']);
  assert.equal(modal.closed, true);
}

async function checkRecovery() {
  const { app, plugin, modal, files, folders, inserts, note } = await fixture({ attribution: false }, './Pictures');
  global.fetch = async () => { throw new Error('mock network failure'); };
  await modal.search('mountain');
  assert.equal(modal.status.textContent, 'Could not reach Openverse. Check your connection and try again.');
  const retry = modal.actions.children[0];
  assert.equal(retry.textContent, 'Retry');
  global.fetch = async () => ok([]);
  retry.emit('click');
  await tick();
  assert.equal(modal.status.textContent, "No images found for 'mountain'. Try different words.");
  assert.equal(modal.cards.length, 0);

  global.fetch = async () => ({ ok: false, status: 500 });
  await modal.search('mountain');
  assert.equal(modal.status.dataset.state, 'error');
  global.fetch = async () => ({ ok: false, status: 429 });
  await modal.search('mountain');
  assert.match(modal.status.textContent, /Wait a moment/);

  global.fetch = async () => ok([mountain]);
  await modal.search('mountain');
  let downloadCount = 0;
  download = async () => {
    downloadCount++;
    throw new Error('mock download failure');
  };
  app.workspace.activeEditor = null;
  await modal.pick(0);
  assert.equal(modal.status.textContent, 'Open a note first, then search again.');
  assert.equal(downloadCount, 0);
  app.workspace.activeEditor = note;
  modal.cards[0].emit('click');
  await tick();
  assert.equal(downloadCount, 1);
  assert.equal(modal.status.textContent, 'That image could not be downloaded. Try another one.');
  assert.equal(modal.closed, false);
  assert.equal(files.size, 0);
  assert.deepEqual(inserts, []);
  download = async () => ({ status: 200, arrayBuffer: bytes });
  modal.actions.children[0].emit('click');
  await tick();
  assert.ok(folders.has('Notes/Pictures'));
  assert.equal(files.get('Notes/Pictures/16129656628_ddd1db38c2_b.jpg'), bytes);
  assert.deepEqual(inserts, ['![[16129656628_ddd1db38c2_b.jpg]]']);
  await plugin.updateSettings({ attachmentsFolder: 'Custom', license: 'pdm' });
  assert.equal(plugin.saved.attachmentsFolder, 'Custom');
  assert.equal(plugin.saved.license, 'pdm');
}

async function checkClosedModal() {
  const { modal, files, inserts } = await fixture();
  global.fetch = async () => ok([mountain]);
  await modal.search('mountain');
  let finish;
  download = () => new Promise((resolve) => { finish = resolve; });
  const picking = modal.pick(0);
  modal.close();
  finish({ status: 200, arrayBuffer: bytes });
  await picking;
  assert.equal(files.size, 0);
  assert.deepEqual(inserts, []);
}

async function main() {
  const originalFetch = global.fetch;
  try {
    checkPureFunctions();
    await checkSearchAndEmbed();
    await checkRecovery();
    await checkClosedModal();
    console.log('Image Search and Embed smoke tests passed.');
  } finally {
    global.fetch = originalFetch;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
