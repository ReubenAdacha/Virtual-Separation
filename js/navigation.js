import { toggleTheme, applyTheme, getTheme } from "./theme.js";

const LINKS = [
  ["home", "index.html", "Home"],
  ["dashboard", "dashboard.html", "Dashboard"],
  ["modules", "modules.html", "Modules"],
  ["equipment", "equipment.html", "Equipment"],
  ["challenges", "challenges.html", "Challenges"],
  ["notebook", "notebook.html", "Notebook"],
  ["progress", "progress.html", "Progress"],
  ["about", "about.html", "About"],
];

const GEM = `
<svg
  xmlns="http://www.w3.org/2000/svg"
  viewBox="0 0 400 500"
  role="img"
  aria-label="RubyCore fox scientist mascot"
>
  <defs>
    <linearGradient id="foxFur" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#ff795c"/>
      <stop offset="100%" stop-color="#c93632"/>
    </linearGradient>

    <linearGradient id="coat" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#e8eaf2"/>
    </linearGradient>
  </defs>

  <!-- Tail -->
  <path
    d="M280 355 C350 340 385 390 350 435 C325 465 280 435 270 410"
    fill="url(#foxFur)"
    stroke="#8f252b"
    stroke-width="5"
  />
  <path
    d="M350 435 C325 455 295 425 285 405 C315 410 330 405 350 435Z"
    fill="#fff4e8"
  />

  <!-- Legs -->
  <path d="M145 385 L140 450 Q140 470 165 470 L190 470 L190 450 L175 445 L180 385Z"
        fill="#bd3434"/>
  <path d="M220 385 L225 450 Q225 470 250 470 L275 470 L275 450 L255 445 L255 385Z"
        fill="#bd3434"/>

  <!-- Shoes -->
  <path d="M140 450 Q120 455 125 475 L190 475 L190 460 L165 450Z"
        fill="#572b45"/>
  <path d="M225 450 Q205 455 210 475 L275 475 L275 460 L250 450Z"
        fill="#572b45"/>

  <!-- Body -->
  <path
    d="M125 190 Q200 155 275 190 L290 385 Q200 420 110 385Z"
    fill="url(#coat)"
    stroke="#c7cbd8"
    stroke-width="4"
  />

  <!-- Shirt -->
  <path d="M175 190 L200 225 L225 190 L240 385 L160 385Z"
        fill="#6d3e78"/>

  <!-- Coat lapels -->
  <path d="M125 190 L180 215 L200 260 L165 285 L145 235Z"
        fill="#ffffff"
        stroke="#c7cbd8"
        stroke-width="3"/>
  <path d="M275 190 L220 215 L200 260 L235 285 L255 235Z"
        fill="#ffffff"
        stroke="#c7cbd8"
        stroke-width="3"/>

  <!-- Coat pockets -->
  <path d="M130 315 L175 315 L175 350 L130 350Z"
        fill="#f5f6fa"
        stroke="#c7cbd8"
        stroke-width="2"/>
  <path d="M225 315 L270 315 L270 350 L225 350Z"
        fill="#f5f6fa"
        stroke="#c7cbd8"
        stroke-width="2"/>

  <!-- Stethoscope -->
  <path d="M185 245 Q155 280 185 310 Q200 325 215 310"
        fill="none"
        stroke="#5b5367"
        stroke-width="5"
        stroke-linecap="round"/>
  <circle cx="215" cy="310" r="7" fill="#8c6ca7"/>

  <!-- Neck -->
  <path d="M170 150 L170 195 Q200 220 230 195 L230 150Z"
        fill="#f5b18d"/>

  <!-- Head -->
  <path
    d="M105 95 L75 20 Q125 35 155 60 Q200 35 245 60 Q275 35 325 20 L295 105
       Q320 145 290 180 Q260 215 200 215 Q140 215 110 180 Q80 145 105 95Z"
    fill="url(#foxFur)"
    stroke="#982b30"
    stroke-width="5"
  />

  <!-- Face -->
  <path d="M120 135 Q145 100 175 125 Q200 145 225 125 Q255 100 280 135
           Q285 175 245 190 Q200 210 155 190 Q115 175 120 135Z"
        fill="#fff0df"/>

  <!-- Ears -->
  <path d="M100 90 L78 28 Q125 45 150 80Z" fill="#d94743"/>
  <path d="M300 90 L322 28 Q275 45 250 80Z" fill="#d94743"/>
  <path d="M105 72 L91 43 L130 78Z" fill="#ffb5a0"/>
  <path d="M295 72 L309 43 L270 78Z" fill="#ffb5a0"/>

  <!-- Eyes -->
  <ellipse cx="165" cy="140" rx="9" ry="12" fill="#342b35"/>
  <ellipse cx="235" cy="140" rx="9" ry="12" fill="#342b35"/>
  <circle cx="168" cy="136" r="3" fill="#ffffff"/>
  <circle cx="238" cy="136" r="3" fill="#ffffff"/>

  <!-- Glasses -->
  <g fill="none" stroke="#493b52" stroke-width="5">
    <circle cx="165" cy="140" r="22"/>
    <circle cx="235" cy="140" r="22"/>
    <path d="M187 140 Q200 132 213 140"/>
    <path d="M143 135 L125 130"/>
    <path d="M257 135 L275 130"/>
  </g>

  <!-- Nose and smile -->
  <path d="M192 165 Q200 157 208 165 Q200 177 192 165Z" fill="#74323c"/>
  <path d="M200 175 Q190 188 180 180 M200 175 Q210 188 220 180"
        fill="none"
        stroke="#74323c"
        stroke-width="3"
        stroke-linecap="round"/>

  <!-- Lab coat badge -->
  <circle cx="245" cy="285" r="15" fill="#7d4b91"/>
  <text x="245" y="291" font-size="17" font-weight="bold"
        text-anchor="middle" fill="#ffffff">R</text>

  <!-- Arms -->
  <path d="M125 205 Q90 235 95 290 L115 305 Q140 275 150 235Z"
        fill="#ffffff" stroke="#c7cbd8" stroke-width="4"/>
  <path d="M275 205 Q310 235 305 290 L285 305 Q260 275 250 235Z"
        fill="#ffffff" stroke="#c7cbd8" stroke-width="4"/>

  <!-- Paws -->
  <path d="M95 290 Q75 300 85 320 Q100 335 120 310Z" fill="#d94743"/>
  <path d="M305 290 Q325 300 315 320 Q300 335 280 310Z" fill="#d94743"/>
</svg>
`;

export function renderHeader(root, page) {
  const el = document.getElementById("site-header");
  if (!el) return;
  const links = LINKS.map(
    ([k, href, label]) =>
      `<a href="${root}${href}"${
        k === page ? ' aria-current="page"' : ""
      }>${label}</a>`
  ).join("");
  el.innerHTML = `<div class="header-inner">
    <a class="brand" href="${root}index.html">${GEM}<span>Ruby Lab<b>X</b></span></a>
    <nav class="nav" id="site-nav" aria-label="Main">${links}</nav>
    <button class="icon-btn theme-toggle" type="button" aria-pressed="false"><span aria-hidden="true">◐</span></button>
    <button class="icon-btn menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav" aria-label="Open menu"><span aria-hidden="true">☰</span></button>
  </div>`;

  const nav = el.querySelector("#site-nav");
  const menu = el.querySelector(".menu-toggle");
  const setOpen = (open) => {
    nav.classList.toggle("is-open", open);
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  };
  menu.addEventListener("click", () =>
    setOpen(!nav.classList.contains("is-open"))
  );
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") setOpen(false);
  });
  el.querySelector(".theme-toggle").addEventListener("click", toggleTheme);
  applyTheme(getTheme());
}

export function renderFooter() {
  const el = document.getElementById("site-footer");
  if (!el) return;

  el.innerHTML = `<div class="footer-inner">
    <strong>Ruby LabX — Learn. Experiment. Discover.</strong>
    <span>Designed & Developed by RubyCore.</span>
    <span>© ${new Date().getFullYear()} RubyCore. All Rights Reserved.</span>
  </div>`;
}
