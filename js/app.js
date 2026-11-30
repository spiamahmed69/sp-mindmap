/* SP MindMap — editor controller: render, drag, pan/zoom, search,
   multiple maps, localStorage autosave, undo, JSON/PNG export. */
(function () {
  'use strict';
  var M = window.MindMapModel;
  var LS_KEY = 'spmindmap_maps_v1';
  var LS_CURRENT = 'spmindmap_current_v1';

  var maps = [];
  var currentId = null;
  var selectedId = null;
  var zoom = 1, panX = 40, panY = 60;
  var undoStack = [];
  var searchQuery = '';

  var $ = function (id) { return document.getElementById(id); };
  var viewport, world, linksSvg, mapSelect, searchInput, toastEl, hintEl, statusEl;

  /* ---------- storage ---------- */
  function loadMaps() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length) { maps = parsed; return; }
      }
    } catch (e) { /* corrupted storage: start fresh */ }
    var first = M.createMap('My first mind map', true);
    maps = [first];
    currentId = first.id;
    saveMaps();
  }
  function saveMaps() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify(maps));
      localStorage.setItem(LS_CURRENT, currentId || '');
    } catch (e) { toast('Could not save — browser storage is full or blocked.'); }
  }
  function currentMap() {
    var m = null;
    for (var i = 0; i < maps.length; i++) if (maps[i].id === currentId) m = maps[i];
    if (!m) { m = maps[0]; currentId = m.id; }
    return m;
  }
  function touch() { currentMap().updatedAt = new Date().toISOString(); saveMaps(); }

  /* ---------- undo ---------- */
  function pushUndo() {
    undoStack.push(JSON.stringify(currentMap().root));
    if (undoStack.length > 40) undoStack.shift();
    updateUndoButton();
  }
  function undo() {
    if (!undoStack.length) return;
    currentMap().root = JSON.parse(undoStack.pop());
    selectedId = currentMap().root.id;
    touch(); render(); toast('Undone.');
    updateUndoButton();
  }
  function updateUndoButton() {
    var b = $('btn-undo');
    if (b) b.disabled = undoStack.length === 0;
  }

  /* ---------- feedback ---------- */
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.textContent = ''; }, 3500);
  }

  /* ---------- rendering ---------- */
  function render() {
    var map = currentMap();
    var bounds = M.layoutTree(map.root);
    renderMapSelect();
    renderNodes(map);
    drawLinks(map);
    updateStatus(map, bounds);
    hintEl.hidden = M.countTotal(map.root) > 1;
  }

  function renderMapSelect() {
    mapSelect.innerHTML = '';
    maps.forEach(function (m) {
      var opt = document.createElement('option');
      opt.value = m.id; opt.textContent = m.name;
      if (m.id === currentId) opt.selected = true;
      mapSelect.appendChild(opt);
    });
  }

  function renderNodes(map) {
    world.querySelectorAll('.node').forEach(function (el) { el.remove(); });
    var nodes = M.visibleNodes(map.root);
    nodes.forEach(function (node) {
      var el = document.createElement('div');
      el.className = 'node' + (node.id === map.root.id ? ' root' : '');
      el.dataset.id = node.id;
      el.dataset.color = node.color;
      el.style.left = node.x + 'px';
      el.style.top = node.y + 'px';
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', 'Mind map node: ' + node.text + '. Press Enter to edit.');
      if (node.id === selectedId) el.classList.add('selected');
      if (searchQuery && node.text.toLowerCase().indexOf(searchQuery) !== -1) el.classList.add('match');

      var text = document.createElement('span');
      text.className = 'node-text';
      text.textContent = node.text;
      el.appendChild(text);

      var tools = document.createElement('span');
      tools.className = 'node-tools';
      var addBtn = document.createElement('button');
      addBtn.type = 'button'; addBtn.textContent = '+'; addBtn.title = 'Add child node';
      addBtn.setAttribute('aria-label', 'Add child to ' + node.text);
      addBtn.addEventListener('click', function (ev) { ev.stopPropagation(); selectNode(node.id); addChild(node.id); });
      tools.appendChild(addBtn);
      if (node.children.length) {
        var colBtn = document.createElement('button');
        colBtn.type = 'button'; colBtn.className = 'collapse-btn';
        colBtn.textContent = node.collapsed ? '+' : '−';
        colBtn.title = node.collapsed ? 'Expand branch' : 'Collapse branch';
        colBtn.setAttribute('aria-label', (node.collapsed ? 'Expand branch ' : 'Collapse branch ') + node.text);
        colBtn.addEventListener('click', function (ev) { ev.stopPropagation(); toggleCollapse(node.id); });
        tools.appendChild(colBtn);
        var count = document.createElement('span');
        count.className = 'child-count';
        count.textContent = node.collapsed ? M.countTotal(node) - 1 + ' hidden' : node.children.length + (node.children.length === 1 ? ' child' : ' children');
        el.appendChild(count);
      }
      el.appendChild(tools);

      el.addEventListener('pointerdown', function (ev) { onNodePointerDown(ev, node, el); });
      el.addEventListener('click', function () { selectNode(node.id); });
      el.addEventListener('dblclick', function () { startEditing(node, text); });
      el.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' && !text.isContentEditable) { ev.preventDefault(); startEditing(node, text); }
        if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); deleteNode(node.id); }
      });
      world.appendChild(el);
      node._w = el.offsetWidth; node._h = el.offsetHeight;
    });
    /* Connectors need measured sizes, so draw after paint. */
    requestAnimationFrame(function () { drawLinks(map); });
  }

  function drawLinks(map) {
    var edges = M.visibleEdges(map.root);
    var parts = [];
    edges.forEach(function (pair) {
      var a = pair[0], b = pair[1];
      var x1 = a.x + (a._w || 170), y1 = a.y + (a._h || 44) / 2;
      var x2 = b.x, y2 = b.y + (b._h || 44) / 2;
      var mx = (x1 + x2) / 2;
      var colour = (M.COLORS.filter(function (c) { return c.id === b.color; })[0] || {}).value || '#0F766E';
      parts.push('<path d="M ' + x1 + ' ' + y1 + ' C ' + mx + ' ' + y1 + ', ' + mx + ' ' + y2 + ', ' + x2 + ' ' + y2 +
        '" fill="none" stroke="' + colour + '" stroke-width="2.5" stroke-linecap="round" opacity="0.75"/>');
    });
    var nodes = M.visibleNodes(map.root);
    var maxX = 0, maxY = 0;
    nodes.forEach(function (n) { maxX = Math.max(maxX, n.x + (n._w || 170) + 40); maxY = Math.max(maxY, n.y + (n._h || 44) + 40); });
    linksSvg.setAttribute('width', Math.max(maxX, 800));
    linksSvg.setAttribute('height', Math.max(maxY, 600));
    linksSvg.innerHTML = parts.join('');
  }

  function applyTransform() {
    world.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')';
  }

  function updateStatus(map, bounds) {
    var total = M.countTotal(map.root);
    var visible = M.countNodes(map.root, false);
    statusEl.innerHTML = '<span><b>' + total + '</b> node' + (total === 1 ? '' : 's') + '</span>' +
      (visible !== total ? '<span><b>' + (total - visible) + '</b> hidden in collapsed branches</span>' : '') +
      '<span>Zoom <b>' + Math.round(zoom * 100) + '%</b></span>' +
      '<span>Saved on this device <b>' + new Date(map.updatedAt).toLocaleString() + '</b></span>';
  }

  /* ---------- selection & editing ---------- */
  function selectNode(id) {
    selectedId = id;
    world.querySelectorAll('.node.selected').forEach(function (el) { el.classList.remove('selected'); });
    var el = world.querySelector('.node[data-id="' + id + '"]');
    if (el) el.classList.add('selected');
    renderColourDots();
  }

  function startEditing(node, textEl) {
    textEl.contentEditable = 'true';
    textEl.focus();
    document.execCommand('selectAll', false, null);
    var done = false;
    function finish(commit) {
      if (done) return; done = true;
      textEl.contentEditable = 'false';
      var value = textEl.textContent.trim().slice(0, 120);
      if (commit && value && value !== node.text) {
        pushUndo(); node.text = value; touch(); render();
      } else { textEl.textContent = node.text; }
    }
    textEl.addEventListener('keydown', function handler(ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); finish(true); }
      if (ev.key === 'Escape') { ev.preventDefault(); finish(false); }
      ev.stopPropagation();
    });
    textEl.addEventListener('blur', function () { finish(true); });
  }

  /* ---------- node operations ---------- */
  function nextColourFor(parent) {
    var order = ['teal', 'gold', 'plum', 'green', 'slate', 'sienna'];
    var depth = 0, node = parent, map = currentMap();
    while (M.findParent(map.root, node.id)) { node = M.findParent(map.root, node.id); depth++; }
    return order[depth % order.length];
  }

  function addChild(parentId) {
    var map = currentMap();
    var parent = M.findNode(map.root, parentId) || map.root;
    pushUndo();
    parent.collapsed = false;
    var child = M.createNode('New idea', nextColourFor(parent));
    parent.children.push(child);
    selectedId = child.id;
    touch(); render();
    var el = world.querySelector('.node[data-id="' + child.id + '"] .node-text');
    if (el) startEditing(child, el);
  }

  function addSibling() {
    var map = currentMap();
    var node = M.findNode(map.root, selectedId) || map.root;
    if (node.id === map.root.id) { addChild(map.root.id); return; }
    var parent = M.findParent(map.root, node.id);
    pushUndo();
    var sib = M.createNode('New idea', node.color);
    parent.children.push(sib);
    selectedId = sib.id;
    touch(); render();
    var el = world.querySelector('.node[data-id="' + sib.id + '"] .node-text');
    if (el) startEditing(sib, el);
  }

  function deleteNode(id) {
    var map = currentMap();
    if (id === map.root.id) { toast('The central node cannot be deleted. Rename it instead.'); return; }
    var node = M.findNode(map.root, id);
    if (!node) return;
    var kids = M.countTotal(node) - 1;
    var label = kids ? 'Delete "' + node.text + '" and its ' + kids + ' sub-node' + (kids === 1 ? '' : 's') + '?' : 'Delete "' + node.text + '"?';
    if (!window.confirm(label)) return;
    pushUndo();
    var parent = M.findParent(map.root, id);
    parent.children = parent.children.filter(function (c) { return c.id !== id; });
    selectedId = parent.id;
    touch(); render(); toast('Node deleted. Press Undo to bring it back.');
  }

  function toggleCollapse(id) {
    var map = currentMap();
    var node = M.findNode(map.root, id);
    if (!node) return;
    node.collapsed = !node.collapsed;
    touch(); render();
  }

  function setNodeColour(colourId) {
    var map = currentMap();
    var node = M.findNode(map.root, selectedId);
    if (!node) { toast('Select a node first, then pick a colour.'); return; }
    pushUndo();
    node.color = colourId;
    touch(); render();
  }

  function renderColourDots() {
    var wrap = $('colour-dots');
    if (!wrap) return;
    wrap.querySelectorAll('.colour-dot').forEach(function (btn) {
      var node = M.findNode(currentMap().root, selectedId);
      btn.setAttribute('aria-pressed', node && node.color === btn.dataset.color ? 'true' : 'false');
    });
  }

  /* ---------- drag & pan ---------- */
  function worldPoint(clientX, clientY) {
    var r = viewport.getBoundingClientRect();
    return { x: (clientX - r.left - panX) / zoom, y: (clientY - r.top - panY) / zoom };
  }

  function onNodePointerDown(ev, node, el) {
    if (ev.target.closest('button') || ev.target.isContentEditable) return;
    ev.preventDefault();
    selectNode(node.id);
    el.setPointerCapture(ev.pointerId);
    var start = worldPoint(ev.clientX, ev.clientY);
    var origX = node.x, origY = node.y, moved = false;
    function move(e2) {
      var p = worldPoint(e2.clientX, e2.clientY);
      var dx = p.x - start.x, dy = p.y - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      if (moved) {
        node.x = origX + dx; node.y = origY + dy; node.manual = true;
        el.style.left = node.x + 'px'; el.style.top = node.y + 'px';
        drawLinks(currentMap());
      }
    }
    function up() {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.classList.remove('dragging');
      if (moved) { touch(); render(); }
    }
    el.classList.add('dragging');
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  }

  function onCanvasPointerDown(ev) {
    if (ev.target !== viewport && ev.target !== world && ev.target !== linksSvg && !ev.target.classList.contains('canvas-wrap')) return;
    ev.preventDefault();
    var startX = ev.clientX, startY = ev.clientY, startPanX = panX, startPanY = panY;
    viewport.setPointerCapture(ev.pointerId);
    function move(e2) {
      panX = startPanX + (e2.clientX - startX);
      panY = startPanY + (e2.clientY - startY);
      applyTransform();
    }
    function up() {
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', up);
    }
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', up);
  }

  /* ---------- zoom & fit ---------- */
  function setZoom(next) {
    zoom = Math.min(2, Math.max(0.3, next));
    applyTransform(); updateStatus(currentMap());
  }
  function fitToScreen() {
    var map = currentMap();
    var bounds = M.layoutTree(map.root);
    var r = viewport.getBoundingClientRect();
    var w = Math.max(1, bounds.maxX - bounds.minX), h = Math.max(1, bounds.maxY - bounds.minY);
    zoom = Math.min(1.4, Math.min((r.width - 80) / w, (r.height - 80) / h));
    panX = (r.width - w * zoom) / 2 - bounds.minX * zoom;
    panY = (r.height - h * zoom) / 2 - bounds.minY * zoom;
    applyTransform(); updateStatus(map);
  }

  /* ---------- search ---------- */
  function applySearch() {
    searchQuery = searchInput.value.trim().toLowerCase();
    render();
    if (!searchQuery) { toast(''); return; }
    var matches = M.searchNodes(currentMap().root, searchQuery);
    toast(matches.length ? matches.length + ' matching node' + (matches.length === 1 ? '' : 's') + ' highlighted.' : 'No nodes match "' + searchInput.value.trim() + '".');
  }
  function jumpToMatch() {
    var matches = M.searchNodes(currentMap().root, searchQuery);
    if (!matches.length) return;
    var node = matches[0];
    selectNode(node.id);
    var r = viewport.getBoundingClientRect();
    panX = r.width / 2 - (node.x + 85) * zoom;
    panY = r.height / 2 - (node.y + 22) * zoom;
    applyTransform();
  }

  /* ---------- maps ---------- */
  function newMap() {
    var name = window.prompt('Name for the new mind map:', 'Untitled map');
    if (name === null) return;
    name = name.trim() || 'Untitled map';
    var map = M.createMap(name, false);
    maps.push(map);
    currentId = map.id; selectedId = map.root.id; undoStack = [];
    touch(); render(); fitToScreen();
    toast('New map "' + name + '" created. Add your first child node with the + button.');
  }
  function renameMap() {
    var map = currentMap();
    var name = window.prompt('Rename this mind map:', map.name);
    if (name === null) return;
    name = name.trim();
    if (!name) { toast('A map needs a name.'); return; }
    map.name = name.slice(0, 80);
    touch(); render(); toast('Map renamed to "' + map.name + '".');
  }
  function deleteMap() {
    if (maps.length === 1) { toast('You need at least one map. Create another before deleting this one.'); return; }
    var map = currentMap();
    if (!window.confirm('Delete the whole map "' + map.name + '"? This cannot be undone.')) return;
    maps = maps.filter(function (m) { return m.id !== map.id; });
    currentId = maps[0].id; selectedId = maps[0].root.id; undoStack = [];
    touch(); render(); fitToScreen(); toast('Map deleted.');
  }

  /* ---------- export / import ---------- */
  function download(filename, content, type) {
    var blob = new Blob([content], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function exportJSON() {
    var map = currentMap();
    download(map.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '.mindmap.json',
      JSON.stringify(map, null, 2), 'application/json');
    toast('Map exported as JSON.');
  }
  function importJSON(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var parsed = null;
      try { parsed = JSON.parse(reader.result); } catch (e) { toast('Could not read that file — it is not valid JSON.'); return; }
      var result = M.validateImported(parsed);
      if (!result.ok) { toast(result.error); return; }
      pushUndo();
      maps.push(result.map);
      currentId = result.map.id; selectedId = result.map.root.id;
      touch(); render(); fitToScreen();
      toast('Map "' + result.map.name + '" imported.');
    };
    reader.readAsText(file);
  }
  function exportPNG() {
    var map = currentMap();
    var nodes = M.visibleNodes(map.root);
    if (!nodes.length) { toast('Nothing to export yet.'); return; }
    var bounds = M.layoutTree(map.root);
    var pad = 40;
    var canvas = document.createElement('canvas');
    var scale = 2;
    canvas.width = Math.ceil((bounds.maxX - bounds.minX + pad * 2) * scale);
    canvas.height = Math.ceil((bounds.maxY - bounds.minY + pad * 2) * scale);
    var ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.fillStyle = '#FAF7F2';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    var ox = pad - bounds.minX, oy = pad - bounds.minY;
    M.visibleEdges(map.root).forEach(function (pair) {
      var a = pair[0], b = pair[1];
      var x1 = a.x + (a._w || 170) + ox, y1 = a.y + (a._h || 44) / 2 + oy;
      var x2 = b.x + ox, y2 = b.y + (b._h || 44) / 2 + oy;
      var mx = (x1 + x2) / 2;
      var colour = (M.COLORS.filter(function (c) { return c.id === b.color; })[0] || {}).value || '#0F766E';
      ctx.strokeStyle = colour; ctx.globalAlpha = 0.75; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x1, y1);
      ctx.bezierCurveTo(mx, y1, mx, y2, x2, y2); ctx.stroke();
      ctx.globalAlpha = 1;
    });
    nodes.forEach(function (n) {
      var w = n._w || 170, h = n._h || 44, x = n.x + ox, y = n.y + oy;
      var isRoot = n.id === map.root.id;
      var colour = isRoot ? '#9A3412' : ((M.COLORS.filter(function (c) { return c.id === n.color; })[0] || {}).value || '#0F766E');
      ctx.fillStyle = isRoot ? '#9A3412' : '#FFFFFF';
      ctx.strokeStyle = colour; ctx.lineWidth = 2;
      roundRect(ctx, x, y, w, h, 12); ctx.fill(); ctx.stroke();
      ctx.fillStyle = isRoot ? '#FFFFFF' : '#292524';
      ctx.font = (isRoot ? '700 17px Georgia, serif' : '700 14px Manrope, system-ui, sans-serif');
      ctx.textBaseline = 'middle';
      wrapText(ctx, n.text, x + 12, y + h / 2, w - 24, 18);
    });
    canvas.toBlob(function (blob) {
      if (!blob) { toast('PNG export failed in this browser.'); return; }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = map.name.replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() + '.png';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast('Map exported as PNG.');
    }, 'image/png');
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function wrapText(ctx, text, x, cy, maxW, lineH) {
    var words = String(text).split(/\s+/), lines = [''];
    words.forEach(function (word) {
      var test = lines[lines.length - 1] ? lines[lines.length - 1] + ' ' + word : word;
      if (ctx.measureText(test).width > maxW && lines[lines.length - 1]) lines.push(word);
      else lines[lines.length - 1] = test;
    });
    var startY = cy - ((lines.length - 1) * lineH) / 2;
    lines.forEach(function (line, i) { ctx.fillText(line, x, startY + i * lineH); });
  }

  /* ---------- init ---------- */
  function init() {
    viewport = $('canvas-wrap'); world = $('world'); linksSvg = $('links');
    mapSelect = $('map-select'); searchInput = $('search-input');
    toastEl = $('toast'); hintEl = $('canvas-hint'); statusEl = $('status-bar');
    if (!viewport) return;

    loadMaps();
    var savedCurrent = null;
    try { savedCurrent = localStorage.getItem(LS_CURRENT); } catch (e) {}
    if (savedCurrent && maps.some(function (m) { return m.id === savedCurrent; })) currentId = savedCurrent;
    selectedId = currentMap().root.id;

    /* colour dots */
    var dotsWrap = $('colour-dots');
    M.COLORS.forEach(function (c) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = 'colour-dot'; b.dataset.color = c.id;
      b.style.background = c.value; b.title = c.label; b.setAttribute('aria-label', 'Colour node ' + c.label);
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () { setNodeColour(c.id); });
      dotsWrap.appendChild(b);
    });

    mapSelect.addEventListener('change', function () {
      currentId = mapSelect.value; selectedId = currentMap().root.id; undoStack = [];
      saveMaps(); render(); fitToScreen();
    });
    $('btn-new-map').addEventListener('click', newMap);
    $('btn-rename-map').addEventListener('click', renameMap);
    $('btn-delete-map').addEventListener('click', deleteMap);
    $('btn-undo').addEventListener('click', undo);
    $('btn-add-child').addEventListener('click', function () { addChild(selectedId); });
    $('btn-add-sibling').addEventListener('click', addSibling);
    $('btn-delete-node').addEventListener('click', function () { deleteNode(selectedId); });
    $('btn-zoom-out').addEventListener('click', function () { setZoom(zoom - 0.15); });
    $('btn-zoom-in').addEventListener('click', function () { setZoom(zoom + 0.15); });
    $('btn-fit').addEventListener('click', fitToScreen);
    $('btn-export-json').addEventListener('click', exportJSON);
    $('btn-export-png').addEventListener('click', exportPNG);
    $('btn-import-json').addEventListener('click', function () { $('import-file').click(); });
    $('import-file').addEventListener('change', function (ev) {
      if (ev.target.files && ev.target.files[0]) importJSON(ev.target.files[0]);
      ev.target.value = '';
    });
    searchInput.addEventListener('input', applySearch);
    searchInput.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); jumpToMatch(); } });
    $('btn-clear-search').addEventListener('click', function () { searchInput.value = ''; applySearch(); searchInput.focus(); });

    viewport.addEventListener('pointerdown', onCanvasPointerDown);
    viewport.addEventListener('wheel', function (ev) {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      setZoom(zoom + (ev.deltaY < 0 ? 0.1 : -0.1));
    }, { passive: false });
    viewport.addEventListener('dblclick', function (ev) {
      if (ev.target === viewport || ev.target === world || ev.target === linksSvg) addChild(selectedId);
    });

    document.addEventListener('keydown', function (ev) {
      var typing = ev.target && (ev.target.isContentEditable || ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT' || ev.target.tagName === 'TEXTAREA');
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z' && !typing) { ev.preventDefault(); undo(); return; }
      if (typing) return;
      if (ev.key === 'Tab' && selectedId) { ev.preventDefault(); addChild(selectedId); }
      if (ev.key === 'Enter' && selectedId && ev.target === document.body) { ev.preventDefault(); addSibling(); }
    });

    render();
    applyTransform();
    fitToScreen();
    updateUndoButton();
    renderColourDots();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
