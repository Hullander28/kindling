import "./styles.css";
import { CATEGORIES, LEGACY_ANIMALS } from "./data/subjects.js";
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

const SUBJECT_LABELS = {
  objects: "Object",
  animals: "Animal",
  mammals: "Mammal",
  birds: "Bird",
  reptiles: "Reptile",
  weapons: "Weapon",
};

const LEGACY_CATEGORY_IDS = [
  "food", "objects", "animals", "plants", "people", "mythology",
  "places", "nature", "vehicles", "fantasy", "symbols", "abstract",
];

function resolvedCategoryId(value) {
  if (value.categoryId === "animals") {
    return LEGACY_ANIMALS[value.text] || "mammals";
  }
  return value.categoryId;
}

function restoreCategories(saved) {
  // A former "All" selection should still include the new categories.
  if (LEGACY_CATEGORY_IDS.every((id) => saved.includes(id))) {
    return [...ALL_CATEGORY_IDS];
  }
  const expanded = saved.flatMap((id) =>
    id === "animals" ? ["mammals", "birds", "reptiles"] : [id],
  );
  return [...new Set(expanded.filter((id) => ALL_CATEGORY_IDS.includes(id)))];
}

function isSubjectKey(key) {
  return key === "subject" || key === "second" || key.startsWith("subject:");
}

function isPrimarySubject(key) {
  return key === "subject" || key.startsWith("subject:");
}

function subjectKey(id) {
  return "subject:" + id;
}

function allSubjects() {
  return enabledCategories().length === CATEGORIES.length;
}

function secondAvailable() {
  return allSubjects() || enabledCategories().length === 1;
}

function subjectCards(prompt) {
  return Object.entries(prompt?.cards || {})
    .filter(([key]) => isSubjectKey(key))
    .map(([, card]) => card);
}

function subjectLabel(categoryId) {
  return SUBJECT_LABELS[categoryId] || categoryById(categoryId).name;
}

function rollCategorySubject(category, avoid = []) {
  const choices = category.items.filter((item) => !avoid.includes(item));
  return {
    categoryId: category.id,
    categoryName: category.name,
    text: pick(choices.length ? choices : category.items),
  };
}

function rollSecond(prompt, avoid = []) {
  const primary = subjectCards(prompt).filter((card) => card.key !== "second");
  let pool = enabledCategories();
  if (allSubjects()) {
    const unused = pool.filter(
      (category) => !primary.some((card) => resolvedCategoryId(card.value) === category.id),
    );
    if (unused.length) pool = unused;
  } else if (pool.length > 1 && primary.length) {
    const unused = pool.filter(
      (category) => !primary.some((card) => resolvedCategoryId(card.value) === category.id),
    );
    if (unused.length) pool = unused;
  }
  const category = pick(pool);
  return rollCategorySubject(category, [
    ...primary.map((card) => card.value.text),
    ...avoid,
  ]);
}

function buildSubjectCards(previous, respectLocks) {
  const prior = {};
  const cards = {};
  const pool = enabledCategories();
  for (const [key, card] of Object.entries(previous?.cards || {})) {
    if (!isPrimarySubject(key)) continue;
    const nextKey = subjectKey(resolvedCategoryId(card.value));
    prior[nextKey] = { ...clonePrompt(card), key: nextKey };
  }
  if (respectLocks) {
    for (const [key, card] of Object.entries(prior)) {
      if (card.locked) cards[key] = clonePrompt(card);
    }
  }

  const priorSecond = previous?.cards?.second;
  const keepSecond = Boolean(respectLocks && priorSecond?.locked);
  const used = () => [
    ...Object.values(cards).map((card) => card.value.text),
    ...(keepSecond ? [priorSecond.value.text] : []),
  ];
  const add = (category) => {
    const key = subjectKey(category.id);
    cards[key] = {
      key,
      locked: false,
      value: rollCategorySubject(category, [
        ...used(),
        ...(prior[key] ? [prior[key].value.text] : []),
      ]),
    };
  };

  if (allSubjects()) {
    if (!Object.keys(cards).length) {
      let choices = CATEGORIES;
      const previousIds = Object.values(prior).map((card) => resolvedCategoryId(card.value));
      const fresh = choices.filter(
        (category) =>
          !previousIds.includes(category.id) &&
          !(keepSecond && resolvedCategoryId(priorSecond.value) === category.id),
      );
      if (fresh.length) choices = fresh;
      add(pick(choices));
    }
  } else {
    for (const category of pool) {
      if (!cards[subjectKey(category.id)]) add(category);
    }
    const ordered = {};
    for (const category of CATEGORIES) {
      const key = subjectKey(category.id);
      if (cards[key]) ordered[key] = cards[key];
    }
    for (const key of Object.keys(cards)) {
      if (!ordered[key]) ordered[key] = cards[key];
    }
    for (const key of Object.keys(cards)) delete cards[key];
    Object.assign(cards, ordered);
  }

  if (keepSecond) {
    cards.second = clonePrompt(priorSecond);
  } else if (state.twists.second && secondAvailable()) {
    cards.second = {
      key: "second",
      locked: false,
      value: rollSecond({ cards }, priorSecond ? [priorSecond.value.text] : []),
    };
  }
  return cards;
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
  const keys = [];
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
  if (key.startsWith("subject:")) {
    return { key, locked, value: rollCategorySubject(categoryById(key.slice(8))) };
  }
  if (key === "second") return { key, locked, value: rollSecond(prompt) };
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
  if (isPrimarySubject(key)) {
    const category = categoryById(resolvedCategoryId(card.value));
    return rollCategorySubject(category, [
      card.value.text,
      ...subjectCards(prompt).map((other) => other.value.text),
    ]);
  }
  if (key === "second") return rollSecond(prompt, [card.value.text]);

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
    cards: buildSubjectCards(previous, respectLocks),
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
  return next;
}

function syncPromptToSettings(changedTwist = null) {
  if (!state.prompt) return;
  const previous = state.prompt;
  const next = {
    ...previous,
    medium: state.medium,
    cards: Object.fromEntries(
      Object.entries(previous.cards).filter(([key]) => isSubjectKey(key)),
    ),
  };
  if (changedTwist === "second") {
    if (!state.twists.second) {
      if (next.cards.second && !next.cards.second.locked) delete next.cards.second;
    } else if (!next.cards.second && secondAvailable()) {
      next.cards.second = freshCard("second", next);
    }
  }
  for (const key of cardKeys()) {
    if (previous.cards[key] && previous.medium === state.medium) {
      next.cards[key] = previous.cards[key];
    } else if (
      previous.cards[key] &&
      ["mood", "palette", "timer"].includes(key)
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
  if (key.startsWith("subject:")) return subjectLabel(key.slice(8));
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

function displayLabel(card, medium) {
  if (isPrimarySubject(card.key)) return subjectLabel(card.value.categoryId);
  return cardLabel(card.key, medium);
}

function cardText(card) {
  if (!card) return "";
  const { key, value } = card;
  if (isSubjectKey(key)) return value.text;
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
    } else if (isPrimarySubject(key)) {
      lines.push(`${subjectLabel(card.value.categoryId)}: ${card.value.text}`);
    } else if (key === "second") {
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
  if (state.spinning) return;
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
  syncPromptToSettings(key);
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
  if (isSubjectKey(card.key)) {
    const text = document.createElement("span");
    text.className = "card-text";
    text.textContent = card.value.text;
    if (card.key === "second") {
      const meta = document.createElement("span");
      meta.className = "card-meta";
      meta.textContent = subjectLabel(card.value.categoryId);
      node.append(meta);
    }
    node.append(text);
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
  const unlocked = Object.keys(next.cards).filter((key) => {
    const prior = previous?.cards?.[key];
    return !prior?.locked;
  });

  if (!previous) {
    state.prompt = {
      ...next,
      cards: Object.fromEntries(
        Object.keys(next.cards).map((key) => [key, { ...next.cards[key], value: previewValue(key, next).value }]),
      ),
    };
    render();
  }

  await animateRoll(next, previous ? unlocked : Object.keys(next.cards));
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
  const rerolled = {
    ...card,
    value: rerollValue(card, state.prompt),
  };
  const migratedKey =
    isPrimarySubject(key) && card.value.categoryId === "animals"
      ? subjectKey(rerolled.value.categoryId)
      : key;
  if (migratedKey !== key && !next.cards[migratedKey]) {
    rerolled.key = migratedKey;
    next.cards = Object.fromEntries(
      Object.entries(next.cards).map(([k, existing]) =>
        k === key ? [migratedKey, rerolled] : [k, existing],
      ),
    );
  } else {
    next.cards[key] = rerolled;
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
  const hint = allOn
    ? "All gives you one random subject. Choose specific categories to get one item from each."
    : "Each selected category gives you one item on your next strike.";
  section.append(head, chips, el("p", "subject-hint", hint));
  return section;
}

function twistOptions() {
  const options = [
    ...(secondAvailable() ? [{ key: "second", label: "Second subject" }] : []),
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
  const label = displayLabel(card, state.medium);
  top.append(el("p", "card-kicker", label));

  const lock = iconButton(
    card.locked ? `Unlock ${label}` : `Lock ${label}`,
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

  for (const key of Object.keys(state.prompt.cards)) {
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
    const subjects = subjectCards(item);
    const subject = el("span", "history-subject");
    if (subjects.length > 1) {
      for (const card of subjects) {
        const row = el("span", "history-subject-row");
        const name = card.key === "second"
          ? subjectLabel(card.value.categoryId)
          : displayLabel(card, item.medium);
        row.append(
          el("span", "history-category", name),
          document.createTextNode(card.value.text),
        );
        subject.append(row);
      }
    } else {
      subject.textContent = subjects[0]?.value?.text || "Prompt";
    }
    button.append(
      el("span", "history-medium", mediumLabel(item.medium)),
      subject,
    );
    const extras = Object.keys(item.cards || {})
      .filter((key) => !isSubjectKey(key))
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
      const valid = restoreCategories(settings.categories);
      if (valid.length) state.categories = valid;
    }
    if (settings.twists && typeof settings.twists === "object") {
      state.twists = { ...state.twists, ...settings.twists };
    }
  }
  const last = loadJSON(KEYS.last, null);
  if (last?.cards && subjectCards(last).length) {
    state.prompt = last;
    if (MEDIUMS.some((medium) => medium.id === last.medium)) state.medium = last.medium;
    syncPromptToSettings();
  }
}

restore();
if (loadJSON(KEYS.settings, null)?.categories?.includes?.("animals")) {
  persistSettings();
}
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
