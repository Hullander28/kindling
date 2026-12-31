import "./styles.css";
import { CATEGORIES } from "./data/subjects.js";
import {
  DRAWING_CHALLENGES,
  DRAWING_TOOLS,
  MEDIUMS,
  MOODS,
  PAINTING_CHALLENGES,
  PAINTING_MEDIA,
  PALETTES,
  TATTOO_PLACEMENTS,
  TATTOO_SIZES,
  TATTOO_STYLES,
  TIMERS,
} from "./data/extras.js";

const KEYS = {
  settings: "kindling.settings.v1",
  favorites: "kindling.favorites.v1",
  history: "kindling.history.v1",
  last: "kindling.last.v1",
};

const HISTORY_LIMIT = 40;
const ALL_CATEGORY_IDS = CATEGORIES.map((category) => category.id);

const app = document.querySelector("#app");

const state = {
  medium: "tattoo",
  categories: [...ALL_CATEGORY_IDS],
  twists: {
    second: false,
    mood: true,
    palette: true,
    timer: false,
    size: true,
  },
  prompt: null,
  view: "spark",
  spinning: false,
  toast: "",
  categoriesOpen: false,
  reveal: false,
};

let toastTimer = 0;
let spinToken = 0;

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    showToast("Could not save on this device");
  }
}

function haptic(pattern = 14) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* vibration is optional */
  }
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function pickDifferent(list, current, same) {
  if (list.length < 2) return pick(list);
  let next = pick(list);
  let guard = 0;
  while (same(next, current) && guard < 12) {
    next = pick(list);
    guard += 1;
  }
  return next;
}

function enabledCategories() {
  const selected = CATEGORIES.filter((category) => state.categories.includes(category.id));
  return selected.length ? selected : CATEGORIES;
}

function categoryById(id) {
  return CATEGORIES.find((category) => category.id === id) || CATEGORIES[0];
}

function rollSubject(avoid) {
  const pool = enabledCategories();
  let category = pick(pool);
  if (avoid && pool.length > 1) {
    let guard = 0;
    while (category.id === avoid.categoryId && guard < 10) {
      category = pick(pool);
      guard += 1;
    }
  }
  let text = pick(category.items);
  if (avoid && category.id === avoid.categoryId) {
    text = pickDifferent(category.items, avoid.text, (a, b) => a === b);
  }
  return {
    categoryId: category.id,
    categoryName: category.name,
    text,
  };
}

function rollPalette(current) {
  const palette = current
    ? pickDifferent(PALETTES, current, (a, b) => a.name === b.name)
    : pick(PALETTES);
  return { name: palette.name, colors: [...palette.colors] };
}

function rollSize(current) {
  const size = current
    ? pickDifferent(TATTOO_SIZES, current, (a, b) => a.id === b.id)
    : pick(TATTOO_SIZES);
  return { ...size };
}

function cardKeys() {
  const keys = ["subject"];
  if (state.twists.second) keys.push("second");
  if (state.twists.mood) keys.push("mood");
  if (state.twists.palette) keys.push("palette");
  if (state.medium === "tattoo") {
    keys.push("placement", "style");
    if (state.twists.size) keys.push("size");
  } else if (state.medium === "painting") {
    keys.push("technique", "challenge");
  } else {
    keys.push("technique", "challenge");
  }
  if (state.twists.timer) keys.push("timer");
  return keys;
}

function freshCard(key, prompt) {
  const locked = false;
  if (key === "subject") return { key, locked, value: rollSubject() };
  if (key === "second") return { key, locked, value: rollSubject(prompt?.subject?.value) };
  if (key === "mood") return { key, locked, value: pick(MOODS) };
  if (key === "palette") return { key, locked, value: rollPalette() };
  if (key === "timer") return { key, locked, value: pick(TIMERS) };
  if (key === "placement") return { key, locked, value: pick(TATTOO_PLACEMENTS) };
  if (key === "style") return { key, locked, value: pick(TATTOO_STYLES) };
  if (key === "size") return { key, locked, value: rollSize() };
  if (key === "technique") {
    const list = state.medium === "painting" ? PAINTING_MEDIA : DRAWING_TOOLS;
    return { key, locked, value: pick(list) };
  }
  if (key === "challenge") {
    const list = state.medium === "painting" ? PAINTING_CHALLENGES : DRAWING_CHALLENGES;
    return { key, locked, value: pick(list) };
  }
  return { key, locked, value: "" };
}

function rerollValue(card, prompt) {
  const key = card.key;
  if (key === "subject") return rollSubject(card.value);
  if (key === "second") {
    const next = rollSubject(prompt.subject?.value);
    if (next.text === card.value.text) return rollSubject(prompt.subject?.value);
    return next;
  }
  if (key === "mood") return pickDifferent(MOODS, card.value, (a, b) => a === b);
  if (key === "palette") return rollPalette(card.value);
  if (key === "timer") return pickDifferent(TIMERS, card.value, (a, b) => a === b);
  if (key === "placement") {
    return pickDifferent(TATTOO_PLACEMENTS, card.value, (a, b) => a === b);
  }
  if (key === "style") return pickDifferent(TATTOO_STYLES, card.value, (a, b) => a === b);
  if (key === "size") return rollSize(card.value);
  if (key === "technique") {
    const list = state.medium === "painting" ? PAINTING_MEDIA : DRAWING_TOOLS;
    return pickDifferent(list, card.value, (a, b) => a === b);
  }
  if (key === "challenge") {
    const list = state.medium === "painting" ? PAINTING_CHALLENGES : DRAWING_CHALLENGES;
    return pickDifferent(list, card.value, (a, b) => a === b);
  }
  return card.value;
}

function clonePrompt(prompt) {
  return prompt ? JSON.parse(JSON.stringify(prompt)) : null;
}

function buildPrompt(previous, { respectLocks }) {
  const next = {
    id: crypto.randomUUID(),
    medium: state.medium,
    createdAt: Date.now(),
    cards: {},
  };
  for (const key of cardKeys()) {
    const prior = previous?.cards?.[key];
    if (respectLocks && prior?.locked) {
      next.cards[key] = clonePrompt(prior);
      next.cards[key].locked = true;
    } else if (prior && respectLocks) {
      next.cards[key] = {
        key,
        locked: false,
        value: rerollValue(prior, previous),
      };
    } else {
      next.cards[key] = freshCard(key, next);
    }
  }
  if (next.cards.second && next.cards.subject) {
    let guard = 0;
    while (
      next.cards.second.value.text === next.cards.subject.value.text &&
      guard < 8
    ) {
      if (!(respectLocks && previous?.cards?.second?.locked)) {
        next.cards.second.value = rollSubject(next.cards.subject.value);
      }
      guard += 1;
    }
  }
  return next;
}

function syncPromptToSettings() {
  if (!state.prompt) return;
  const previous = state.prompt;
  const next = {
    ...previous,
    medium: state.medium,
    cards: {},
  };
  for (const key of cardKeys()) {
    if (previous.cards[key] && previous.medium === state.medium) {
      next.cards[key] = previous.cards[key];
    } else if (
      previous.cards[key] &&
      ["subject", "second", "mood", "palette", "timer"].includes(key)
    ) {
      next.cards[key] = previous.cards[key];
    } else {
      next.cards[key] = freshCard(key, next);
    }
  }
  state.prompt = next;
  persistLast();
}

function persistSettings() {
  saveJSON(KEYS.settings, {
    medium: state.medium,
    categories: state.categories,
    twists: state.twists,
  });
}

function persistLast() {
  if (state.prompt) saveJSON(KEYS.last, state.prompt);
  else localStorage.removeItem(KEYS.last);
}

function readList(key) {
  const value = loadJSON(key, []);
  return Array.isArray(value) ? value : [];
}

function promptSignature(prompt) {
  if (!prompt) return "";
  return JSON.stringify({
    medium: prompt.medium,
    cards: Object.fromEntries(
      Object.entries(prompt.cards).map(([key, card]) => [key, card.value]),
    ),
  });
}

function rememberHistory(prompt) {
  const history = readList(KEYS.history);
  const signature = promptSignature(prompt);
  const next = [
    clonePrompt(prompt),
    ...history.filter((entry) => promptSignature(entry) !== signature),
  ].slice(0, HISTORY_LIMIT);
  saveJSON(KEYS.history, next);
}

function isFavorite(prompt) {
  if (!prompt) return false;
  const signature = promptSignature(prompt);
  return readList(KEYS.favorites).some((entry) => promptSignature(entry) === signature);
}

function toggleFavorite() {
  if (!state.prompt) return;
  const favorites = readList(KEYS.favorites);
  const signature = promptSignature(state.prompt);
  const exists = favorites.some((entry) => promptSignature(entry) === signature);
  const next = exists
    ? favorites.filter((entry) => promptSignature(entry) !== signature)
    : [clonePrompt(state.prompt), ...favorites];
  saveJSON(KEYS.favorites, next);
  haptic(10);
  showToast(exists ? "Removed from saved" : "Saved");
  render();
}

function mediumLabel(id) {
  return MEDIUMS.find((medium) => medium.id === id)?.label || id;
}

function cardLabel(key, medium) {
  const labels = {
    subject: "Subject",
    second: "Combine with",
    mood: "Mood",
    palette: "Colors",
    timer: "Time limit",
    placement: "Placement",
    style: "Style",
    size: "Size",
    technique: medium === "painting" ? "Medium" : "Tool",
    challenge: medium === "painting" ? "Light & composition" : "Style challenge",
  };
  return labels[key] || key;
}

function cardText(card) {
  if (!card) return "";
  const { key, value } = card;
  if (key === "subject" || key === "second") return value.text;
  if (key === "palette") return value.name;
  if (key === "timer") return `${value} minutes`;
  if (key === "size") return `${value.label} · ${value.detail}`;
  return String(value);
}

function formatPrompt(prompt) {
  if (!prompt) return "";
  const lines = [`Kindling · ${mediumLabel(prompt.medium)} prompt`, ""];
  for (const key of Object.keys(prompt.cards)) {
    const card = prompt.cards[key];
    if (key === "palette") {
      lines.push(`Colors: ${card.value.name} (${card.value.colors.join(", ")})`);
    } else if (key === "subject" || key === "second") {
      lines.push(`${cardLabel(key, prompt.medium)}: ${card.value.text} [${card.value.categoryName}]`);
    } else {
      lines.push(`${cardLabel(key, prompt.medium)}: ${cardText(card)}`);
    }
  }
  return lines.join("\n");
}

function showToast(message) {
  state.toast = message;
  renderToast();
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    state.toast = "";
    renderToast();
  }, 1800);
}

function renderToast() {
  const existing = document.querySelector(".toast");
  if (existing) existing.remove();
  if (!state.toast) return;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.setAttribute("role", "status");
  toast.textContent = state.toast;
  document.body.appendChild(toast);
}

async function copyPrompt(prompt = state.prompt) {
  if (!prompt) return;
  const text = formatPrompt(prompt);
  try {
    await navigator.clipboard.writeText(text);
    haptic(10);
    showToast("Copied");
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
    showToast("Copied");
  }
}

async function sharePrompt() {
  if (!state.prompt) return;
  const text = formatPrompt(state.prompt);
  if (navigator.share) {
    try {
      await navigator.share({ title: "Kindling prompt", text });
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
  }
  await copyPrompt();
}

function setMedium(medium) {
  if (state.medium === medium || state.spinning) return;
  state.medium = medium;
  haptic(8);
  syncPromptToSettings();
  persistSettings();
  render();
}

function toggleCategory(id) {
  if (state.spinning) return;
  const has = state.categories.includes(id);
  if (has && state.categories.length === 1) {
    showToast("Keep at least one category");
    return;
  }
  state.categories = has
    ? state.categories.filter((categoryId) => categoryId !== id)
    : [...state.categories, id];
  persistSettings();
  haptic(8);
  render();
}

function selectAllCategories() {
  state.categories = [...ALL_CATEGORY_IDS];
  persistSettings();
  haptic(8);
  render();
}

function toggleTwist(key) {
  if (state.spinning) return;
  state.twists[key] = !state.twists[key];
  persistSettings();
  haptic(8);
  syncPromptToSettings();
  render();
}

function toggleLock(key) {
  if (!state.prompt?.cards[key] || state.spinning) return;
  state.prompt.cards[key].locked = !state.prompt.cards[key].locked;
  persistLast();
  haptic(8);
  render();
}

function loadPrompt(prompt) {
  state.prompt = clonePrompt(prompt);
  state.medium = prompt.medium;
  state.view = "spark";
  persistSettings();
  persistLast();
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function sleep(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function previewValue(key, prompt) {
  const card = freshCard(key, prompt);
  return card;
}

async function animateRoll(nextPrompt, keys) {
  const token = ++spinToken;
  if (prefersReducedMotion() || keys.length === 0) {
    state.prompt = nextPrompt;
    return;
  }

  for (const key of keys) {
    document.querySelector(`[data-card="${key}"]`)?.classList.add("is-flickering");
  }
  await sleep(420);
  if (token !== spinToken) return;
  state.prompt = nextPrompt;
}

function paintCardValue(node, card) {
  node.replaceChildren();
  if (card.key === "palette") {
    const name = document.createElement("span");
    name.className = "palette-name";
    name.textContent = card.value.name;
    const swatches = document.createElement("span");
    swatches.className = "swatches";
    swatches.setAttribute("aria-hidden", "true");
    for (const color of card.value.colors) {
      const swatch = document.createElement("span");
      swatch.className = "swatch";
      swatch.style.background = color;
      swatches.appendChild(swatch);
    }
    node.append(name, swatches);
    return;
  }
  if (card.key === "subject" || card.key === "second") {
    const meta = document.createElement("span");
    meta.className = "card-meta";
    meta.textContent = card.value.categoryName;
    const text = document.createElement("span");
    text.className = "card-text";
    text.textContent = card.value.text;
    node.append(meta, text);
    return;
  }
  const text = document.createElement("span");
  text.className = "card-text";
  text.textContent = cardText(card);
  node.append(text);
}

async function strike() {
  if (state.spinning) return;
  if (!state.categories.length) {
    showToast("Pick at least one category");
    return;
  }
  state.spinning = true;
  haptic([12, 28, 18]);
  render();

  const previous = state.prompt;
  const next = buildPrompt(previous, { respectLocks: Boolean(previous) });
  const unlocked = cardKeys().filter((key) => !previous?.cards?.[key]?.locked);

  if (!previous) {
    state.prompt = {
      ...next,
      cards: Object.fromEntries(
        cardKeys().map((key) => [key, { ...next.cards[key], value: previewValue(key, next).value }]),
      ),
    };
    render();
  }

  await animateRoll(next, previous ? unlocked : cardKeys());
  state.prompt = next;
  state.spinning = false;
  state.reveal = true;
  persistLast();
  rememberHistory(next);
  render();
  state.reveal = false;
  announce(next);
  if (window.innerWidth < 900) {
    document.querySelector(".results")?.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
  }
}

async function rerollCard(key) {
  if (!state.prompt || state.spinning) return;
  const card = state.prompt.cards[key];
  if (!card) return;
  state.spinning = true;
  haptic(12);
  const next = clonePrompt(state.prompt);
  next.id = crypto.randomUUID();
  next.createdAt = Date.now();
  next.cards[key] = {
    ...card,
    value: rerollValue(card, state.prompt),
  };
  if (key === "subject" && next.cards.second && next.cards.second.value.text === next.cards.subject.value.text) {
    next.cards.subject.value = rollSubject(next.cards.second.value);
  }
  render();
  await animateRoll(next, [key]);
  state.prompt = next;
  state.spinning = false;
  state.reveal = true;
  persistLast();
  rememberHistory(next);
  render();
  state.reveal = false;
}

function announce(prompt) {
  const live = document.querySelector("#live");
  if (!live || !prompt) return;
  live.textContent = formatPrompt(prompt);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function iconButton(label, className, onClick) {
  const button = el("button", className);
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

function renderHeader() {
  const header = el("header", "topbar");
  const brand = el("div", "brand");
  brand.innerHTML = `
    <svg class="flame" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 3c1.6 4.2-.4 6.2-1.6 8.1 2.8-.4 5.6-2.4 6.2-5.6 3.4 3.3 5.2 6.6 5.2 10.3 0 6.2-4.4 10.7-9.8 10.7S6.2 22 6.2 15.8c0-3.2 1.5-6.2 4.2-8.7.2 2.6 1.4 4.3 3.2 5.2C12.2 8.6 13.4 5.8 16 3z"/>
    </svg>
  `;
  const titles = el("div", "brand-text");
  titles.append(el("p", "wordmark", "Kindling"), el("p", "tagline", "Prompts to break the block"));
  brand.append(titles);

  const actions = el("div", "top-actions");
  const saved = iconButton("Saved prompts", "icon-btn", () => {
    state.view = "saved";
    state.toast = "";
    render();
  });
  saved.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg>`;
  const history = iconButton("Recent rolls", "icon-btn", () => {
    state.view = "history";
    state.toast = "";
    render();
  });
  history.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2"/><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 5v4h4"/></svg>`;
  actions.append(saved, history);
  header.append(brand, actions);
  return header;
}

function renderMediums() {
  const group = el("div", "mediums");
  group.setAttribute("role", "tablist");
  group.setAttribute("aria-label", "Medium");
  for (const medium of MEDIUMS) {
    const button = el("button", `medium${state.medium === medium.id ? " is-active" : ""}`, medium.label);
    button.type = "button";
    button.setAttribute("role", "tab");
    button.setAttribute("aria-selected", state.medium === medium.id ? "true" : "false");
    button.addEventListener("click", () => setMedium(medium.id));
    group.append(button);
  }
  return group;
}

function categorySummary() {
  if (state.categories.length === ALL_CATEGORY_IDS.length) return "All subjects";
  const names = CATEGORIES.filter((category) => state.categories.includes(category.id)).map(
    (category) => category.name,
  );
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names[0]}, ${names[1]}, and ${names.length - 2} more`;
}

function renderCategories() {
  const section = el("section", "panel");
  const head = el("div", "panel-head");
  const title = el("h2", "panel-title", "Subjects");
  const toggle = el("button", "subject-toggle", state.categoriesOpen ? "Done" : "Edit");
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", state.categoriesOpen ? "true" : "false");
  toggle.addEventListener("click", () => {
    state.categoriesOpen = !state.categoriesOpen;
    render();
  });
  head.append(title, toggle);

  if (!state.categoriesOpen) {
    section.append(head, el("p", "subject-summary", categorySummary()));
    return section;
  }

  const chips = el("div", "chips");
  const allOn = state.categories.length === ALL_CATEGORY_IDS.length;
  const all = el("button", `chip${allOn ? " is-on" : ""}`, "All");
  all.type = "button";
  all.addEventListener("click", selectAllCategories);
  chips.append(all);
  for (const category of CATEGORIES) {
    const on = state.categories.includes(category.id);
    const chip = el("button", `chip${on ? " is-on" : ""}`, category.name);
    chip.type = "button";
    chip.setAttribute("aria-pressed", on ? "true" : "false");
    chip.addEventListener("click", () => toggleCategory(category.id));
    chips.append(chip);
  }
  section.append(head, chips);
  return section;
}

function twistOptions() {
  const options = [
    { key: "second", label: "Second subject" },
    { key: "mood", label: "Mood" },
    { key: "palette", label: "Colors" },
    { key: "timer", label: "Timer" },
  ];
  if (state.medium === "tattoo") options.push({ key: "size", label: "Size" });
  return options;
}

function renderTwists() {
  const section = el("section", "panel");
  const head = el("div", "panel-head");
  head.append(el("h2", "panel-title", "Extras"), el("p", "panel-note", "Optional"));
  const grid = el("div", "twists");
  for (const option of twistOptions()) {
    const on = Boolean(state.twists[option.key]);
    const button = el("button", `twist${on ? " is-on" : ""}`);
    button.type = "button";
    button.setAttribute("aria-pressed", on ? "true" : "false");
    button.append(el("span", "twist-label", option.label), el("span", "twist-state", on ? "On" : "Off"));
    button.addEventListener("click", () => toggleTwist(option.key));
    grid.append(button);
  }
  section.append(head, grid);
  return section;
}

function renderCard(card) {
  const article = el(
    "article",
    `card${card.locked ? " is-locked" : ""}${state.reveal && !card.locked ? " is-fresh" : ""}`,
  );
  article.dataset.card = card.key;

  const top = el("div", "card-top");
  top.append(el("p", "card-kicker", cardLabel(card.key, state.medium)));

  const lock = iconButton(
    card.locked ? `Unlock ${cardLabel(card.key, state.medium)}` : `Lock ${cardLabel(card.key, state.medium)}`,
    `lock${card.locked ? " is-locked" : ""}`,
    (event) => {
      event.stopPropagation();
      toggleLock(card.key);
    },
  );
  lock.innerHTML = card.locked
    ? `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-1.8"/></svg>`;
  top.append(lock);

  const value = el("div", "card-value");
  paintCardValue(value, card);

  article.append(top, value);

  let startX = 0;
  let startY = 0;
  let moved = false;
  article.addEventListener("pointerdown", (event) => {
    startX = event.clientX;
    startY = event.clientY;
    moved = false;
  });
  article.addEventListener("pointermove", (event) => {
    if (Math.hypot(event.clientX - startX, event.clientY - startY) > 10) moved = true;
  });
  article.addEventListener("click", (event) => {
    if (event.target.closest(".lock")) return;
    if (moved || state.spinning) return;
    rerollCard(card.key);
  });
  return article;
}

function renderResults() {
  const section = el("section", "results");
  section.setAttribute("aria-live", "polite");
  if (!state.prompt) {
    const empty = el("div", "empty");
    empty.append(
      el("p", "empty-kicker", "Ready when you are"),
      el("h2", "empty-title", "Strike to light a prompt"),
      el(
        "p",
        "empty-copy",
        "Choose a medium, then strike. Lock what you want to keep and reroll the rest.",
      ),
    );
    section.append(empty);
    return section;
  }

  const intro = el("div", "result-head");
  intro.append(
    el("p", "result-kicker", mediumLabel(state.prompt.medium)),
    el("h2", "result-title", "Your prompt"),
    el("p", "result-hint", "Tap a card to reroll it. Lock keeps it on the next strike."),
  );
  section.append(intro);

  for (const key of cardKeys()) {
    const card = state.prompt.cards[key];
    if (card) section.append(renderCard(card));
  }

  const actions = el("div", "result-actions");
  const save = el("button", `ghost${isFavorite(state.prompt) ? " is-on" : ""}`, isFavorite(state.prompt) ? "Saved" : "Save");
  save.type = "button";
  save.addEventListener("click", toggleFavorite);
  const copy = el("button", "ghost", "Copy");
  copy.type = "button";
  copy.addEventListener("click", () => copyPrompt());
  const share = el("button", "ghost", "Share");
  share.type = "button";
  share.addEventListener("click", sharePrompt);
  actions.append(save, copy, share);
  section.append(actions);
  return section;
}

function renderStrikeBar() {
  const bar = el("div", "strike-bar");
  const button = el("button", `strike${state.spinning ? " is-spinning" : ""}`);
  button.type = "button";
  button.disabled = state.spinning;
  button.append(
    el("span", "strike-flame", ""),
    el("span", "strike-label", state.spinning ? "Striking" : state.prompt ? "Strike again" : "Strike"),
  );
  button.addEventListener("click", strike);
  bar.append(button);
  return bar;
}

function renderListView(kind) {
  const saved = kind === "saved";
  const items = readList(saved ? KEYS.favorites : KEYS.history);
  const wrap = el("section", "sheet");
  const head = el("div", "sheet-head");
  const back = el("button", "text-btn", "Back");
  back.type = "button";
  back.addEventListener("click", () => {
    state.view = "spark";
    render();
  });
  head.append(back, el("h2", "sheet-title", saved ? "Saved" : "Recent"));
  if (!saved && items.length) {
    const clear = el("button", "text-btn", "Clear");
    clear.type = "button";
    clear.addEventListener("click", () => {
      saveJSON(KEYS.history, []);
      render();
    });
    head.append(clear);
  } else {
    head.append(el("span", "sheet-spacer"));
  }
  wrap.append(head);

  if (!items.length) {
    wrap.append(
      el(
        "p",
        "sheet-empty",
        saved ? "Nothing saved yet. Roll a prompt, then tap Save." : "No rolls yet. Strike one and it will land here.",
      ),
    );
    return wrap;
  }

  const list = el("div", "sheet-list");
  for (const item of items) {
    const row = el("article", "history-card");
    const button = el("button", "history-open");
    button.type = "button";
    const subject = item.cards?.subject?.value?.text || "Prompt";
    button.append(
      el("span", "history-medium", mediumLabel(item.medium)),
      el("span", "history-subject", subject),
    );
    const extras = Object.keys(item.cards || {})
      .filter((key) => key !== "subject")
      .slice(0, 3)
      .map((key) => cardText(item.cards[key]))
      .join(" · ");
    if (extras) button.append(el("span", "history-extra", extras));
    button.addEventListener("click", () => loadPrompt(item));
    const copy = el("button", "mini-btn", "Copy");
    copy.type = "button";
    copy.addEventListener("click", () => copyPrompt(item));
    row.append(button, copy);
    if (saved) {
      const remove = el("button", "mini-btn", "Remove");
      remove.type = "button";
      remove.addEventListener("click", () => {
        const signature = promptSignature(item);
        saveJSON(
          KEYS.favorites,
          readList(KEYS.favorites).filter((entry) => promptSignature(entry) !== signature),
        );
        render();
      });
      row.append(remove);
    }
    list.append(row);
  }
  wrap.append(list);
  return wrap;
}

function render() {
  const scrollY = window.scrollY;
  app.replaceChildren();
  const shell = el("div", `shell${state.view === "spark" ? "" : " is-sheet"}`);
  shell.append(renderHeader());

  if (state.view === "saved" || state.view === "history") {
    shell.append(renderListView(state.view));
  } else {
    const layout = el("div", "layout");
    const controls = el("div", "controls");
    controls.append(renderMediums(), renderCategories(), renderTwists());
    const stage = el("div", "stage");
    stage.append(renderResults(), renderStrikeBar());
    layout.append(controls, stage);
    shell.append(layout);
  }

  const live = el("div", "sr-only");
  live.id = "live";
  shell.append(live);
  app.append(shell);
  renderToast();
  if (state.view === "spark") window.scrollTo(0, scrollY);
}

function restore() {
  if (window.matchMedia("(min-width: 900px)").matches) state.categoriesOpen = true;
  const settings = loadJSON(KEYS.settings, null);
  if (settings && typeof settings === "object") {
    if (MEDIUMS.some((medium) => medium.id === settings.medium)) state.medium = settings.medium;
    if (Array.isArray(settings.categories)) {
      const valid = settings.categories.filter((id) => ALL_CATEGORY_IDS.includes(id));
      if (valid.length) state.categories = valid;
    }
    if (settings.twists && typeof settings.twists === "object") {
      state.twists = { ...state.twists, ...settings.twists };
    }
  }
  const last = loadJSON(KEYS.last, null);
  if (last?.cards?.subject) {
    state.prompt = last;
    if (MEDIUMS.some((medium) => medium.id === last.medium)) state.medium = last.medium;
    syncPromptToSettings();
  }
}

restore();
render();

function appRootUrl() {
  const url = new URL(window.location.href);
  url.hash = "";
  url.search = "";
  if (url.pathname.endsWith("index.html")) {
    url.pathname = url.pathname.slice(0, -"index.html".length);
  } else if (!url.pathname.endsWith("/")) {
    url.pathname += "/";
  }
  return url;
}

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    const root = appRootUrl();
    navigator.serviceWorker
      .register(new URL("sw.js", root), { scope: root.pathname })
      .catch(() => {});
  });
}
