// Draws a simple sneaker silhouette into every .shoe element (colors from data attributes).
document.querySelectorAll('.shoe').forEach(el => {
  const upper = el.dataset.upper || '#ffffff';
  const accent = el.dataset.accent || '#111111';
  const sole = el.dataset.sole || '#f2f2f2';
  el.style.background = el.dataset.bg || '#f3f3f0';
  el.insertAdjacentHTML('afterbegin', `
  <svg viewBox="0 0 200 100" xmlns="http://www.w3.org/2000/svg">
    <ellipse cx="102" cy="90" rx="88" ry="5" fill="rgba(0,0,0,.08)"/>
    <path d="M10 70 Q9 84 24 84 H180 Q194 84 192 70 Z" fill="${sole}" stroke="#1112" stroke-width="1"/>
    <path d="M14 71 C13 50 30 45 52 43 L76 20 C83 13 96 13 101 21 L113 37 C132 43 160 49 178 55 C190 59 193 65 192 71 Z" fill="${upper}" stroke="#1113" stroke-width="1.2"/>
    <path d="M14 71 C14 60 22 54 36 52 L40 71 Z" fill="${accent}" opacity=".9"/>
    <path d="M150 50 C170 53 186 58 190 66 L192 71 H160 Z" fill="${accent}" opacity=".9"/>
    <path d="M58 64 C95 60 135 52 176 56 C140 60 102 66 66 72 Z" fill="${accent}"/>
    <path d="M84 30 L96 40 M90 25 L102 35 M78 36 L90 45" stroke="${accent}" stroke-width="3" stroke-linecap="round" opacity=".7"/>
    <circle cx="30" cy="62" r="2.5" fill="#fff" opacity=".8"/>
  </svg>`);
});
