# Totally antimagic total labelling of K_{n,n}

Interactive pages based on an M.Sc. dissertation result. The construction is
f(u_i) = 2i - 1, f(v_j) = 2j, f(u_i v_j) = n(2+i) - (j-1). It gives a super TAT
labelling of K_{n,n} for every n > 3.

- `index.html`: 2D explorer with live verification, Dijkstra routing, and a computer search for K_{m,n}.
- `3d.html`: 3D leaf–spine data-centre view (three.js r128 from a CDN).
- `verify_formula.py`: checks the formula for n = 1..200. It fails only at n = 2 and n = 3.

Static files with no build step. They work on GitHub Pages as they are.
