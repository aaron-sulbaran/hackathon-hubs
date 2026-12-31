# site

The Hackathon Hubs landing page as static files, carried over from the design session. `index.html` is the page. `hub.html`, `connect.html` and `judge.html` are the sample pages it opens: the sample hub (also shown inside the phone), an agent connecting, and a judge note.

To look at it: `cd site && python3 -m http.server 8000`, then open http://localhost:8000.

It is not deployed anywhere.

Vendored: three.js 0.188.0 in `vendor/` (MIT, `vendor/LICENSE-three.txt`). The typefaces are embedded in `fonts.css` and in each look's `type.css`, cut down to the characters the pages use, and all are under the SIL Open Font License 1.1: Archivo, Martian Mono, and three that are renamed here because their licenses reserve their names (Saira Condensed as Layover Display, New Rocker as Beanstalk Display, Alfa Slab One as Far Side Display). Their notices and the license text are in `LICENSE-fonts.txt`.
