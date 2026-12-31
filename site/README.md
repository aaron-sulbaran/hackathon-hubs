# site

The Hackathon Hubs landing page as static files, carried over from the design unchanged. `index.html` is the page, and `hub.html` is the sample hub it shows inside the phone.

To look at it: `cd site && python3 -m http.server 8000`, then open http://localhost:8000.

It is not deployed anywhere.

Vendored: three.js 0.188.0 in `vendor/` (MIT, `vendor/LICENSE-three.txt`). The typefaces are embedded in the CSS and are all under the SIL Open Font License 1.1: Archivo and Martian Mono in `fonts.css` (`fonts-OFL-Archivo.txt`, `fonts-OFL-Martian-Mono.txt`), Archivo again in `looks/as-it-comes/type.css` (`OFL.txt` beside it), and Saira Condensed, New Rocker and Alfa Slab One in the other three looks. The license files of those three are not in the repo yet; their texts are in github.com/google/fonts under `ofl/sairacondensed`, `ofl/newrocker` and `ofl/alfaslabone`.
