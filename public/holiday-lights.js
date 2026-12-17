(() => {
  const styleId = "betting-agency-holiday-lights-style";
  const lightsId = "betting-agency-holiday-lights";
  const colors = ["#f05353", "#f4c84b", "#58cf90", "#68a9ff", "#db8cff"];

  const css = `
    body[data-theme="christmas"] #${lightsId} {
      position: fixed;
      z-index: 80;
      top: 0;
      left: 0;
      right: 0;
      height: 38px;
      display: flex;
      align-items: flex-start;
      justify-content: space-around;
      padding: 0 clamp(8px, 3vw, 28px);
      overflow: hidden;
      pointer-events: none;
    }
    body[data-theme="christmas"] #${lightsId}::before {
      content: "";
      position: absolute;
      left: 0;
      right: 0;
      top: -12px;
      height: 30px;
      border-bottom: 1px solid rgba(255, 241, 196, .72);
      border-radius: 0 0 50% 50%;
    }
    body[data-theme="christmas"] #${lightsId} .holiday-light {
      position: relative;
      flex: 0 0 13px;
      width: 13px;
      height: 20px;
      margin-top: 8px;
      border-radius: 50% 50% 48% 48%;
      background: var(--holiday-light-color);
      box-shadow: 0 0 7px color-mix(in srgb, var(--holiday-light-color) 80%, transparent);
      transform-origin: top center;
      animation: holiday-light-sway 2.8s ease-in-out infinite alternate;
    }
    body[data-theme="christmas"] #${lightsId} .holiday-light::before {
      content: "";
      position: absolute;
      width: 5px;
      height: 4px;
      left: 4px;
      top: -3px;
      border-radius: 2px 2px 0 0;
      background: #d8cda9;
    }
    body[data-theme="christmas"] #${lightsId} .holiday-light:nth-child(3n) { animation-delay: -.7s; }
    body[data-theme="christmas"] #${lightsId} .holiday-light:nth-child(3n + 1) { animation-delay: -1.4s; }
    @keyframes holiday-light-sway {
      from { transform: rotate(-4deg); filter: brightness(.86); }
      to { transform: rotate(4deg); filter: brightness(1.2); }
    }
    @media (max-width: 520px) {
      body[data-theme="christmas"] #${lightsId} { height: 31px; padding: 0 5px; }
      body[data-theme="christmas"] #${lightsId} .holiday-light {
        flex-basis: 10px;
        width: 10px;
        height: 15px;
        margin-top: 7px;
      }
      body[data-theme="christmas"] #${lightsId} .holiday-light::before { left: 3px; }
    }
    @media (prefers-reduced-motion: reduce) {
      body[data-theme="christmas"] #${lightsId} .holiday-light {
        animation: none;
      }
    }
  `;

  function setThemeDecoration() {
    const active = document.body?.dataset.theme === "christmas";
    let style = document.getElementById(styleId);
    let lights = document.getElementById(lightsId);

    if (!active) {
      style?.remove();
      lights?.remove();
      return;
    }
    if (!style) {
      style = document.createElement("style");
      style.id = styleId;
      style.textContent = css;
      document.head.append(style);
    }
    if (!lights) {
      lights = document.createElement("div");
      lights.id = lightsId;
      lights.setAttribute("aria-hidden", "true");
      lights.setAttribute("role", "presentation");
      const fragment = document.createDocumentFragment();
      for (let index = 0; index < 24; index += 1) {
        const bulb = document.createElement("span");
        bulb.className = "holiday-light";
        bulb.style.setProperty("--holiday-light-color", colors[index % colors.length]);
        fragment.append(bulb);
      }
      lights.append(fragment);
      document.body.append(lights);
    }
  }

  function start() {
    setThemeDecoration();
    new MutationObserver(setThemeDecoration).observe(document.body, {
      attributes: true,
      attributeFilter: ["data-theme"]
    });
  }

  if (document.body) start();
  else document.addEventListener("DOMContentLoaded", start, { once: true });
})();
