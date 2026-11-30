# SP MindMap — Visual Mind Map Editor

A visual mind map editor that runs entirely in the browser. Start from a central idea, grow branches, drag nodes into place, colour them, collapse branches, and export your map as JSON or PNG. No account, no sign-up, no server — maps are saved in the browser's local storage on your own device.

Project 4 of the **SP Siam Ahmed Projects** collection.

- **Live demo:** https://spiamahmed69.github.io/sp-mindmap/ (after GitHub Pages is enabled)
- **Repository:** https://github.com/spiamahmed69/sp-mindmap
- **Developer:** SP Siam Ahmed — Full Stack Web Developer, CEO Nlith Agency
- **Project by:** Nlith Agency — https://nlith-agency.netlify.app/

## Features

- Draggable nodes with curved connectors that redraw live
- Add child (Tab) and sibling (Enter) nodes; double-click to edit inline
- Six node colours, collapse/expand branches with hidden-node counts
- Zoom (30–200%), pan, fit-to-screen, Ctrl + scroll zoom
- Multiple saved maps with create, rename, delete and switch (autosaved to localStorage)
- Search nodes with highlighting and jump-to-match
- Undo for deletes (Ctrl+Z), with confirmation before deleting a branch
- Export as JSON (importable back, validated) and as PNG
- Keyboard accessible nodes; responsive from 320px to 1920px

## Technology

HTML5 + CSS3 + vanilla JavaScript (ES6+). No framework, no build step, no backend. The only external request is the Google Fonts stylesheet (Fraunces + Manrope); the editor works without it using system serif/sans fallbacks.

## Structure

```
sp-mindmap/
├── index.html          # the editor (home page)
├── features.html       # feature list
├── how-to.html         # step-by-step guide
├── faq.html            # FAQ (FAQPage structured data)
├── developer.html      # developer page
├── 404.html            # custom 404 (noindex)
├── css/style.css       # main styles
├── css/responsive.css  # responsive rules
├── js/app.js           # editor controller
├── js/modules/mindmap.js  # tree model, layout, storage, validation
├── favicon.svg
├── manifest.json
├── robots.txt
├── sitemap.xml
└── README.md
```

## Run locally

Serve the folder over HTTP (module-free plain scripts, but a server avoids file-URL quirks), for example:

```bash
cd sp-mindmap
python3 -m http.server 8000
```

Then open http://localhost:8000/ in a browser.

## Privacy and limits

- Maps are stored only in the visitor's browser (localStorage). Clearing browser data removes them — export a JSON backup of maps that matter.
- There is no cloud sync and no real-time collaboration. Move a map to another device by exporting its JSON file and importing it there.
- Imported JSON is validated: it must be a mind map object with a root node containing text and children.

## SEO

Every page has a unique title, meta description, canonical URL, Open Graph and Twitter Card tags, and JSON-LD (WebApplication, Person, Organization, BreadcrumbList; FAQPage on the FAQ page). The footer on every page credits the developer and Nlith Agency.
