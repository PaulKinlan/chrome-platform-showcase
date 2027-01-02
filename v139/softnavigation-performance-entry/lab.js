// Helpers shared by the soft navigation pages. Every entry shown comes from
// the browser. Nothing here is simulated.
export { row, setOff, wait } from "/v148/container-timing/lab.js";

const types = globalThis.PerformanceObserver?.supportedEntryTypes ?? [];
export const has = (type) => types.includes(type);
export const supported = has("soft-navigation") && has("interaction-contentful-paint");
export const ms = (value) => (value == null ? "–" : `${Math.round(value)} ms`);

export function announceSupport() {
  document.getElementById("support-line").textContent = supported
    ? "This browser records soft navigations."
    : "This browser does not record soft navigations. The small app works, but no entries will appear.";
  window.showcaseTelemetry?.support("PerformanceSoftNavigation", supported ? "supported" : "unsupported");
  return supported;
}

/** Calls back for each entry of one type. Does nothing when the type is missing. */
export function observe(type, callback, options = {}) {
  if (!has(type)) return () => {};
  const observer = new PerformanceObserver((list) => list.getEntries().forEach(callback));
  observer.observe({ type, buffered: true, ...options });
  return () => observer.disconnect();
}

/** The route part of an address, such as "docs". */
export const routeOf = (address) => new URL(address, location.href).searchParams.get("page") ?? "home";

/**
 * A small single-page app. Each route is { title, text }. A click changes the
 * address and then draws the route, which is what a router does.
 * before(name) runs first and can wait, for example for data.
 */
export function app({ nav, view, routes, before = () => {}, after = () => {} }) {
  function draw(name) {
    const { title, text } = routes[name] ?? routes.home;
    const heading = document.createElement("h3");
    heading.textContent = title;
    const body = document.createElement("p");
    body.textContent = text;
    view.replaceChildren(heading, body);
    for (const button of nav.querySelectorAll("button")) {
      if (button.dataset.route === name) button.setAttribute("aria-current", "page");
      else button.removeAttribute("aria-current");
    }
  }
  async function go(name, { replace = false } = {}) {
    history[replace ? "replaceState" : "pushState"]({}, "", `?page=${name}`);
    await before(name);
    draw(name);
    after(name);
  }
  for (const [name, { title }] of Object.entries(routes)) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "secondary";
    button.dataset.route = name;
    button.textContent = title;
    button.addEventListener("click", () => go(name));
    nav.append(button);
  }
  addEventListener("popstate", () => draw(routeOf(location.href)));
  draw(routeOf(location.href));
  return { go, draw };
}

export const SHOP = {
  home: { title: "Home", text: "Welcome to the shop. Everything you see here is drawn by a script, without loading a new page." },
  products: { title: "Products", text: "Twelve lamps, four chairs and one very large table. Delivery takes three days." },
  cart: { title: "Cart", text: "One lamp and two chairs are waiting in your cart. The total is 214 euros." },
  account: { title: "Account", text: "You have ordered here four times. Your next parcel arrives on Thursday." },
};
