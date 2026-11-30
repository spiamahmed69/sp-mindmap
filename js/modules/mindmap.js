/* SP MindMap — data model: tree, layout, storage, validation.
   Plain script (no modules / no build step). Exposes window.MindMapModel. */
(function () {
  'use strict';

  var COLORS = [
    { id: 'teal',   label: 'Teal',   value: '#0F766E' },
    { id: 'sienna', label: 'Sienna', value: '#9A3412' },
    { id: 'gold',   label: 'Gold',   value: '#B45309' },
    { id: 'plum',   label: 'Plum',   value: '#7E22CE' },
    { id: 'slate',  label: 'Slate',  value: '#475569' },
    { id: 'green',  label: 'Green',  value: '#15803D' }
  ];
  var uidCounter = 0;
  function newId() {
    uidCounter += 1;
    return 'n' + Date.now().toString(36) + uidCounter.toString(36) + Math.floor(Math.random() * 1296).toString(36);
  }

  function createNode(text, color) {
    return {
      id: newId(),
      text: (text || 'New idea').slice(0, 120),
      color: color || 'teal',
      collapsed: false,
      manual: false,
      x: 0, y: 0,
      children: []
    };
  }

  function createStarterRoot() {
    var root = createNode('Central Idea', 'sienna');
    root.children = [
      createNode('Ideas', 'teal'),
      createNode('Plan', 'gold'),
      createNode('Notes', 'plum')
    ];
    root.children[0].children = [createNode('What if we tried…', 'teal'), createNode('Questions to answer', 'teal')];
    root.children[1].children = [createNode('First step', 'gold'), createNode('Deadline', 'gold')];
    root.children[2].children = [createNode('Useful link or fact', 'plum')];
    return root;
  }

  function createMap(name, starter) {
    return {
      id: newId(),
      name: (name || 'Untitled map').slice(0, 80),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      root: starter ? createStarterRoot() : createNode('Central Idea', 'sienna')
    };
  }

  function findNode(node, id) {
    if (!node) return null;
    if (node.id === id) return node;
    for (var i = 0; i < node.children.length; i++) {
      var found = findNode(node.children[i], id);
      if (found) return found;
    }
    return null;
  }

  function findParent(node, id, parent) {
    if (!node) return null;
    if (node.id === id) return parent || null;
    for (var i = 0; i < node.children.length; i++) {
      var found = findParent(node.children[i], id, node);
      if (found) return found;
    }
    return null;
  }

  function countNodes(node, includeCollapsed) {
    if (!node) return 0;
    var n = 1;
    if (!node.collapsed || includeCollapsed) {
      for (var i = 0; i < node.children.length; i++) n += countNodes(node.children[i], includeCollapsed);
    }
    return n;
  }

  function countTotal(node) {
    if (!node) return 0;
    var n = 1;
    for (var i = 0; i < node.children.length; i++) n += countTotal(node.children[i]);
    return n;
  }

  function visibleNodes(root) {
    var out = [];
    (function walk(node) {
      if (!node) return;
      out.push(node);
      if (node.collapsed) return;
      for (var i = 0; i < node.children.length; i++) walk(node.children[i]);
    })(root);
    return out;
  }

  function visibleEdges(root) {
    var edges = [];
    (function walk(node) {
      if (!node || node.collapsed) return;
      for (var i = 0; i < node.children.length; i++) {
        edges.push([node, node.children[i]]);
        walk(node.children[i]);
      }
    })(root);
    return edges;
  }

  /* Tidy tree layout. Nodes the user dragged (manual=true) keep their
     position; every other node is placed by depth and leaf order. */
  var X_GAP = 250, Y_GAP = 96, NODE_W = 170;
  function layoutTree(root) {
    if (!root) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    var ySlot = 0;
    function place(node, depth) {
      if (!node.manual) node.x = depth * X_GAP;
      if (node.collapsed || node.children.length === 0) {
        if (!node.manual) node.y = ySlot * Y_GAP;
        ySlot += 1;
        return node.y;
      }
      var ys = [];
      for (var i = 0; i < node.children.length; i++) ys.push(place(node.children[i], depth + 1));
      var mid = (ys[0] + ys[ys.length - 1]) / 2;
      if (!node.manual) node.y = mid;
      return node.y;
    }
    place(root, 0);
    var nodes = visibleNodes(root);
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    nodes.forEach(function (n) {
      var w = n._w || NODE_W, h = n._h || 44;
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x + w > maxX) maxX = n.x + w;
      if (n.y + h > maxY) maxY = n.y + h;
    });
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function searchNodes(root, query) {
    var q = (query || '').trim().toLowerCase();
    if (!q) return [];
    return visibleNodes(root).filter(function (n) { return n.text.toLowerCase().indexOf(q) !== -1; });
  }

  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  /* Validate an imported map object. Returns {ok:true, map} or {ok:false, error}. */
  function validateImported(data) {
    if (!data || typeof data !== 'object') return { ok: false, error: 'That file is not a mind map (expected a JSON object).' };
    var root = data.root || data;
    if (!root || typeof root.text !== 'string' || !Array.isArray(root.children)) {
      return { ok: false, error: 'That file is not a valid mind map: it needs a root node with text and children.' };
    }
    function clean(node, depth) {
      if (depth > 12 || typeof node.text !== 'string') throw new Error('bad node');
      var out = createNode(node.text.slice(0, 120), typeof node.color === 'string' ? node.color : 'teal');
      out.collapsed = !!node.collapsed;
      out.children = node.children.slice(0, 200).map(function (c) { return clean(c, depth + 1); });
      return out;
    }
    try {
      var map = createMap(typeof data.name === 'string' && data.name ? data.name : 'Imported map', false);
      map.root = clean(root, 0);
      return { ok: true, map: map };
    } catch (e) {
      return { ok: false, error: 'That file is not a valid mind map: a node is missing text.' };
    }
  }

  window.MindMapModel = {
    COLORS: COLORS, newId: newId, createNode: createNode, createMap: createMap,
    findNode: findNode, findParent: findParent, countNodes: countNodes,
    countTotal: countTotal, visibleNodes: visibleNodes, visibleEdges: visibleEdges,
    layoutTree: layoutTree, searchNodes: searchNodes, clone: clone,
    validateImported: validateImported, NODE_W: NODE_W
  };
})();
