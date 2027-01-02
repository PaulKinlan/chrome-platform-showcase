// Runs inside the framed page that the demos navigate.
const params = new URLSearchParams(location.search);
const strategy = params.get("s");
const names = { home: "Home", products: "Products", item: "Product 42" };
const page = names[params.get("page")] ? params.get("page") : "home";
const age = (stamp) => /^\d+$/.test(stamp) ? `${((Date.now() - Number(stamp)) / 1000).toFixed(1)}s old` : "straight from the server";
const link = (name) => {
  const next = new URLSearchParams(params);
  next.set("page", name);
  return `?${next}`;
};

document.getElementById("title").textContent = names[page];
document.getElementById("self").href = location.href;
for (const name of Object.keys(names)) document.getElementById(`to-${name}`).href = link(name);
document.getElementById("document-age").textContent = age(document.documentElement.dataset.fetchedAt);

const part = await (await fetch(strategy ? `part.json?s=${strategy}` : "part.json")).json();
document.getElementById("part-age").textContent = age(part.fetchedAt);

const draft = document.getElementById("draft");
draft.value = history.state?.draft ?? "";
document.getElementById("draft-field").hidden = !params.has("draft");
draft.addEventListener("input", () => history.replaceState({ draft: draft.value }, ""));

if (params.has("nest")) {
  const child = document.createElement("iframe");
  child.src = "stage.html?child";
  child.title = "Nested page";
  document.body.append(child);
}
document.documentElement.dataset.ready = "true";
