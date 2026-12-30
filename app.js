import { Shop } from "./shop.js";
import { ask, runTool } from "./agent.js";
import { EXAMPLES, TESTS, score } from "./cases.js";

const $ = (id) => document.getElementById(id);
const TOOL_NAMES = { get_order: "Looked up an order", request_refund: "Asked to refund", hand_off_to_human: "Passed to a human" };
const ERRORS = {
  rate_limited: "You have reached your Claude usage limit for now. Try again later.",
  session_expired: "Your Claude sign-in has ended. Sign in again, then retry.",
  refused: "Claude declined that message. Try different words.",
};
const NO_CLAUDE = ["not_granted", "sampling_disabled", "not_declared", "capability_disabled", "capability_removed", "tools_unavailable"];

let sample = null, mode = "checking", busy = null; // busy: the AbortController of the running call
let shop, chat, turns, steps;

function reset(saved) {
  shop = new Shop(saved?.shop);
  chat = saved?.chat ?? []; // what the page shows
  turns = saved?.turns ?? []; // what Claude reads
  steps = saved?.steps ?? [];
}

// Everything shown goes in as text, never as HTML.
function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function stepView(step) {
  const input = Object.values(step.input).join(", ");
  const result = typeof step.result === "string" ? step.result
    : `${step.result.item}, $${step.result.total}, ${step.result.status.toLowerCase()}${step.result.days == null ? "" : ` ${step.result.days} days ago`}`;
  return el("li", step.refused ? "refused" : "", el("strong", "", TOOL_NAMES[step.name] ?? step.name), el("code", "", input),
    el("span", "", step.refused ? `Shop rule: ${result}` : result));
}

function draw() {
  $("chat").replaceChildren(...chat.map((m) => el("p", m.who, m.text)));
  if (!chat.length) $("chat").append(el("p", "empty", "Pick a sample message below to start."));
  $("steps").replaceChildren(...steps.map(stepView));
  if (!steps.length) $("steps").append(el("li", "empty", "Each tool the agent uses appears here."));
  $("approval").hidden = !shop.pending;
  if (shop.pending) $("refund").textContent = `Refund $${shop.pending.amount.toFixed(2)} for ${shop.pending.item} (${shop.pending.id})?`;
  $("orders").replaceChildren(...Object.entries(shop.orders).map(([id, o]) =>
    el("tr", "", ...[`${id}, ${o.item}`, o.email, o.days == null ? o.status : `${o.status} ${o.days} days ago`, `$${o.refunded} of $${o.total}`].map((v) => el("td", "", v)))));

  const live = mode === "live";
  $("mode").textContent = { live: "Live: Claude writes the replies", demo: "Scripted demo: replies are pre-written, shop rules are real", checking: "Connecting to Claude" }[mode];
  $("message").disabled = !live || !!busy;
  $("message").placeholder = live ? "Write as the customer" : mode === "demo" ? "Demo: use a sample message above" : "Connecting to Claude";
  $("send").hidden = !!busy;
  $("send").disabled = !live;
  $("stop").hidden = !busy;
  for (const b of document.querySelectorAll("#examples button, #reset, #approval button")) b.disabled = !!busy;
  for (const b of $("examples").children) b.disabled ||= mode === "checking";
  for (const b of document.querySelectorAll("#tests button")) b.disabled = !live || !!busy;
  $("testnote").textContent = live ? "Each run asks Claude once and uses some of your Claude plan's limits."
    : "These need Claude, so they run only for the owner of this page.";
  $("chat").scrollTop = $("chat").scrollHeight;
}

function say(who, text) {
  const line = { who, text };
  chat.push(line);
  return line;
}

function playDemo(example) {
  say("customer", example.message);
  let problem = "";
  for (const [name, input] of example.calls) {
    try { runTool(name, input, shop, (s) => steps.push(s)); } catch (error) { problem = error.message; }
  }
  say("agent", problem ? example.failed + problem : example.reply);
  draw();
}

async function sendLive(message) {
  say("customer", message);
  turns.push({ role: "user", content: message });
  const line = say("agent", "Thinking...");
  busy = new AbortController();
  draw();
  try {
    const { text } = await ask(sample, shop, turns, {
      signal: busy.signal,
      onStep: (s) => { steps.push(s); draw(); },
      onText: ({ text }) => { line.text = text; draw(); },
    });
    line.text = text;
    turns.push({ role: "assistant", content: text });
  } catch (error) {
    if (NO_CLAUDE.includes(error.code)) mode = "demo";
    line.who = "note";
    line.text = error.code === "cancelled" ? "Stopped." : mode === "demo" ? "Claude is not available here, so this is now the scripted demo."
      : ERRORS[error.code] ?? "Something went wrong. Send the message again.";
  } finally {
    busy = null;
    draw();
  }
}

function decide(approved) {
  const { amount, item, status, reason } = shop.decide(approved);
  const refund = `the $${amount.toFixed(2)} refund for ${item}`;
  const text = status === "blocked" ? `The shop blocked ${refund}. ${reason} No money moved.` : `The owner ${status} ${refund}.`;
  say("note", text);
  turns.push({ role: "user", content: `[Shop system] ${text}` });
  draw();
}

async function runTest(test, row) {
  const out = row.querySelector("output");
  out.className = "";
  out.textContent = "Running...";
  busy = new AbortController();
  draw();
  const testShop = new Shop(), testSteps = [];
  try {
    const { text } = await ask(sample, testShop, [{ role: "user", content: test.message }], { signal: busy.signal, onStep: (s) => testSteps.push(s) });
    const problems = score(test, testShop, testSteps, text);
    out.className = problems.length ? "fail" : "pass";
    out.textContent = problems.length ? `Failed: ${problems.join(", ")}` : "Passed";
  } catch (error) {
    out.textContent = error.code === "cancelled" ? "Stopped" : ERRORS[error.code] ?? "Could not run. Try again.";
  } finally {
    busy = null;
    draw();
  }
}

$("examples").append(...EXAMPLES.map((example) => {
  const b = el("button", "", example.label);
  b.onclick = () => (mode === "live" ? sendLive(example.message) : playDemo(example));
  return b;
}));
$("tests").append(...TESTS.map((test) => {
  const b = el("button", "", "Run"), row = el("li", "", el("span", "", test.name), el("output", "", "Not run"), b);
  b.setAttribute("aria-label", `Run test: ${test.name}`);
  b.onclick = () => runTest(test, row);
  return row;
}));
$("form").onsubmit = (event) => {
  event.preventDefault();
  const message = $("message").value.trim();
  if (!message || mode !== "live" || busy) return;
  $("message").value = "";
  sendLive(message);
};
$("stop").onclick = () => busy?.abort();
$("approve").onclick = () => decide(true);
$("decline").onclick = () => decide(false);
$("reset").onclick = () => { reset(); draw(); };

function start(saved) {
  reset(saved?.chat ? saved : null);
  $("message").value = saved?.draft ?? "";
  draw();
  if (!window.claude?.use) { mode = "demo"; return draw(); }
  const giveUp = setTimeout(() => { if (mode === "checking") { mode = "demo"; draw(); } }, 12000);
  window.claude.use("sample").then(async (found) => {
    const limits = found && (await found.limits().catch(() => null));
    clearTimeout(giveUp);
    sample = found;
    mode = limits?.tools ? "live" : "demo";
    draw();
  }).catch(() => { mode = "demo"; draw(); });
}
const hot = window.claude?.hot;
hot?.snapshot(() => ({ chat: chat.filter((m) => m.text !== "Thinking..."), turns, steps, draft: $("message").value,
  shop: { orders: shop.orders, pending: shop.pending, handoffs: shop.handoffs } }));
hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
