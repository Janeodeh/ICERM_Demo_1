# Polyhedral Nets

Interactive explorer for edge unfoldings (nets) of convex polyhedra. Plain HTML/CSS/JavaScript and WebGL; no build step, no dependencies.

## Features
- 60 convex solids: Platonic, Archimedean, Catalan, prisms/antiprisms, 17 Johnson solids, and random convex polyhedra (hull of random points on a sphere).
- Spanning-tree methods:
  - **BFS** / **DFS** on the dual graph (keep-trees), with a user-chosen root face and a seeded tie-break.
  - **Steepest edge** (cut-tree): every vertex except the top one in direction *c* cuts its steepest upward edge.
  - **Flat spanning tree** (cut-tree): minimum spanning tree of the edge graph weighted by |c·e|/|e|.
- 3D fold/unfold animation (level by level, or all hinges at once) with a timeline slider and trackball camera.
- 2D net with cut (solid) and fold (dashed) lines, optional keep-tree overlay and face numbers.
- Exact overlap detection (separating-axis test on the convex faces); overlapping faces are highlighted in both views.
- "Find overlap-free net" search over random directions/seeds.
- SVG and PNG export (coloured or print style).
- The URL hash stores the current configuration, so links are shareable.

## Deploying on GitHub Pages
1. Copy this folder's contents into a repository (root or a `/docs` folder).
2. Settings → Pages → deploy from that branch and folder.

The page uses ES modules, so open it via a web server rather than `file://`. For local testing:
`python3 -m http.server` then visit http://localhost:8000.

## Adding a tree method
Add an entry to `METHODS` in `js/trees.js` with `{ label, kind: 'keep' | 'cut', usesC, description, build(mesh, { root, seed, c }) }`. `build` returns the set of keep (hinge) edge ids; for a cut-tree, return the complement of the cut edges (see `complement`).

## Files
- `js/polyhedra.js`: solid catalog (coordinates → convex hull; Catalan solids as polar duals; snubs solved numerically)
- `js/hull.js`, `js/mesh.js`: hull and topology
- `js/trees.js`: spanning-tree methods
- `js/unfold.js`: hinge transforms, flat layout, overlap test
- `js/view3d.js`: WebGL renderer and trackball
- `js/view2d.js`, `js/export.js`: net view and SVG/PNG export

Methods after W. Schlickenrieder, *Nets of Polyhedra*, Diplomarbeit, TU Berlin, 1997.
