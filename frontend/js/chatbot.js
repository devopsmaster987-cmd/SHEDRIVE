// SheDrive support assistant widget.
//
// A self-contained, accessible chat panel that is mounted on every page.
// It calls the backend /api/support/* endpoints, which use a policy knowledge
// base and fall back to a hosted LLM only when one is configured.
//
// Usage:
//   import { initSupportChat } from "./chatbot.js";
//   initSupportChat();

import { api } from "./api.js";
import "../css/chatbot.css";

const STORAGE_KEY = "shedrive:support-chat";

const GREETING =
  "Hi, I'm the SheDrive guide. I can help with account formation, the selfie and phone " +
  "checks, booking rides, fares, payments, safety and driver questions. What do you need?";

const DEFAULT_SUGGESTIONS = [
  "How do I create an account?",
  "How does the selfie check work?",
  "How do I book a ride?",
  "Contact a human",
];

let mounted = false;
let opened = false;
let pending = false;
let topicsLoaded = false;
let messages = [];
let lastTopic = "";
let topicsFallback = DEFAULT_SUGGESTIONS;

let rootEl = null;
let launcherEl = null;
let panelEl = null;
let closeEl = null;
let logEl = null;
let chipsEl = null;
let formEl = null;
let inputEl = null;
let sendEl = null;
let typingEl = null;

function loadState() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (Array.isArray(saved?.messages)) {
      messages = saved.messages
        .filter(
          (item) =>
            item &&
            (item.role === "user" || item.role === "assistant") &&
            typeof item.content === "string"
        )
        .slice(-30);
    }
    if (typeof saved?.lastTopic === "string") lastTopic = saved.lastTopic;
  } catch {
    // Session storage can be blocked; the chat still works for this page view.
  }
}

function saveState() {
  try {
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ messages: messages.slice(-30), lastTopic })
    );
  } catch {
    // Persistence is optional.
  }
}

function template() {
  return `
    <button
      class="sdc-launcher"
      id="sdc-launcher"
      type="button"
      aria-expanded="false"
      aria-controls="sdc-panel"
      aria-label="Open the SheDrive guide"
    >
      <svg class="sdc-icon-chat" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 5.5h16v11H9l-4 3v-3H4v-11Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
        <path d="M8 9.5h8M8 12.5h5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" />
      </svg>
      <svg class="sdc-icon-close" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      </svg>
      <span class="sdc-launcher-dot" aria-hidden="true"></span>
    </button>

    <section
      class="sdc-panel"
      id="sdc-panel"
      role="dialog"
      aria-label="SheDrive support assistant"
      aria-modal="false"
      hidden
    >
      <header class="sdc-head">
        <div class="sdc-head-id">
          <span class="sdc-avatar" aria-hidden="true">SD</span>
          <div>
            <strong>SheDrive Guide</strong>
            <small><i aria-hidden="true"></i>Policy-aware assistant</small>
          </div>
        </div>
        <button class="sdc-close" id="sdc-close" type="button" aria-label="Close assistant">&times;</button>
      </header>

      <div class="sdc-log" id="sdc-log" role="log" aria-live="polite" aria-label="Conversation"></div>
      <div class="sdc-chips" id="sdc-chips"></div>

      <form class="sdc-form" id="sdc-form" autocomplete="off">
        <label class="sdc-sr" for="sdc-input">Ask the SheDrive guide</label>
        <textarea
          class="sdc-input"
          id="sdc-input"
          rows="1"
          maxlength="1000"
          placeholder="Ask about accounts, rides, fares, safety..."
        ></textarea>
        <button class="sdc-send" id="sdc-send" type="submit" aria-label="Send message">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 12 20 4l-6 16-2.5-6.5L4 12Z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
          </svg>
        </button>
      </form>

      <p class="sdc-foot">I explain policy only. Never share passwords or OTP codes.</p>
    </section>
  `;
}

function scrollToEnd() {
  if (!logEl) return;
  logEl.scrollTop = logEl.scrollHeight;
}

function renderMessage(role, content) {
  const row = document.createElement("div");
  row.className = `sdc-msg is-${role === "user" ? "user" : "assistant"}`;

  const bubble = document.createElement("div");
  bubble.className = "sdc-bubble";
  bubble.textContent = String(content || "");
  row.append(bubble);
  logEl.append(row);
  scrollToEnd();
}

function renderChips(suggestions) {
  chipsEl.replaceChildren();
  const list = Array.isArray(suggestions) ? suggestions.slice(0, 4) : [];

  for (const text of list) {
    if (!text) continue;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "sdc-chip";
    chip.textContent = text;
    chip.addEventListener("click", () => sendMessage(text));
    chipsEl.append(chip);
  }
}

function showTyping() {
  hideTyping();
  typingEl = document.createElement("div");
  typingEl.className = "sdc-msg is-assistant";
  typingEl.innerHTML =
    '<div class="sdc-typing" role="status" aria-label="The guide is typing">' +
    "<i></i><i></i><i></i></div>";
  logEl.append(typingEl);
  scrollToEnd();
}

function hideTyping() {
  typingEl?.remove();
  typingEl = null;
}

function setSending(sending) {
  pending = sending;
  if (!sendEl) return;
  sendEl.disabled = sending;
  if (inputEl) inputEl.disabled = false;
}

function resizeInput() {
  if (!inputEl) return;
  inputEl.style.height = "auto";
  inputEl.style.height = `${Math.min(inputEl.scrollHeight, 120)}px`;
}

async function loadTopics() {
  if (topicsLoaded) return;
  topicsLoaded = true;
  try {
    const data = await api.get("/support/topics");
    if (Array.isArray(data?.suggestions) && data.suggestions.length) {
      topicsFallback = data.suggestions;
    }
    if (!messages.length && typeof data?.greeting === "string" && data.greeting) {
      messages.push({ role: "assistant", content: data.greeting });
      saveState();
      renderMessage("assistant", data.greeting);
    }
    if (!opened || messages.length <= 1) renderChips(topicsFallback);
  } catch {
    // The local greeting and suggestions still make the widget usable.
    if (!opened || messages.length <= 1) renderChips(DEFAULT_SUGGESTIONS);
  }
}

async function sendMessage(rawText) {
  const text = String(rawText || "").trim();
  if (!text || pending) return;

  if (!messages.length) {
    messages.push({ role: "assistant", content: GREETING });
    renderMessage("assistant", GREETING);
  }

  const history = messages
    .filter((item) => item.role === "user" || item.role === "assistant")
    .slice(-10)
    .map((item) => ({ role: item.role, content: item.content }));

  messages.push({ role: "user", content: text });
  renderMessage("user", text);
  renderChips([]);
  saveState();

  if (inputEl) {
    inputEl.value = "";
    resizeInput();
    inputEl.focus();
  }

  setSending(true);
  showTyping();

  try {
    const data = await api.post("/support/chat", {
      message: text,
      history,
      topic: lastTopic,
    });

    hideTyping();
    const reply =
      typeof data?.reply === "string" && data.reply.trim()
        ? data.reply.trim()
        : "I could not find an answer for that. Try asking in a different way, or contact the human safety team.";

    messages.push({ role: "assistant", content: reply });
    lastTopic = typeof data?.topic === "string" ? data.topic : "";
    renderMessage("assistant", reply);
    renderChips(Array.isArray(data?.suggestions) ? data.suggestions : topicsFallback);
    saveState();
  } catch (error) {
    hideTyping();
    const reply =
      error?.code === "SUPPORT_RATE_LIMITED"
        ? error.message
        : "I could not reach the guide just now. Check your connection and try again, or ask to be connected to the human safety team.";
    messages.push({ role: "assistant", content: reply });
    lastTopic = "";
    renderMessage("assistant", reply);
    renderChips(DEFAULT_SUGGESTIONS);
    saveState();
  } finally {
    setSending(false);
  }
}

function openPanel() {
  if (opened) return;
  opened = true;
  panelEl.hidden = false;
  launcherEl.classList.add("is-open");
  launcherEl.setAttribute("aria-expanded", "true");
  launcherEl.setAttribute("aria-label", "Close the SheDrive guide");

  if (!messages.length) {
    messages.push({ role: "assistant", content: GREETING });
    saveState();
    renderMessage("assistant", GREETING);
    renderChips(topicsFallback);
  }

  loadTopics();
  scrollToEnd();
  inputEl?.focus({ preventScroll: true });
}

function closePanel({ restoreFocus = true } = {}) {
  if (!opened) return;
  opened = false;
  panelEl.hidden = true;
  launcherEl.classList.remove("is-open");
  launcherEl.setAttribute("aria-expanded", "false");
  launcherEl.setAttribute("aria-label", "Open the SheDrive guide");
  if (restoreFocus) launcherEl.focus({ preventScroll: true });
}

function bind() {
  launcherEl.addEventListener("click", () => {
    if (opened) closePanel();
    else openPanel();
  });

  closeEl.addEventListener("click", () => closePanel());

  formEl.addEventListener("submit", (event) => {
    event.preventDefault();
    sendMessage(inputEl.value);
  });

  inputEl.addEventListener("input", resizeInput);

  inputEl.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage(inputEl.value);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && opened) closePanel();
  });
}

function restore() {
  loadState();
  for (const item of messages) renderMessage(item.role, item.content);
  renderChips(topicsFallback);
}

function mount() {
  if (mounted || document.getElementById("sdc-root")) return;

  const container = document.createElement("div");
  container.className = "sdc-root";
  container.id = "sdc-root";
  container.innerHTML = template();
  document.body.append(container);

  rootEl = container;
  launcherEl = container.querySelector("#sdc-launcher");
  panelEl = container.querySelector("#sdc-panel");
  closeEl = container.querySelector("#sdc-close");
  logEl = container.querySelector("#sdc-log");
  chipsEl = container.querySelector("#sdc-chips");
  formEl = container.querySelector("#sdc-form");
  inputEl = container.querySelector("#sdc-input");
  sendEl = container.querySelector("#sdc-send");

  restore();
  bind();
  resizeInput();
  mounted = true;
}

export function initSupportChat() {
  if (typeof document === "undefined") return;

  if (!document.body) {
    document.addEventListener("DOMContentLoaded", () => mount(), { once: true });
    return;
  }

  mount();
}
