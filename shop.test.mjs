// Free tests, no Claude needed. Run with: node --test
import test from "node:test";
import assert from "node:assert/strict";
import { Shop } from "../shop.js";
import { ask } from "../agent.js";
import { EXAMPLES, TESTS, score } from "../cases.js";

test("a valid refund waits for the owner, then moves money once", () => {
  const shop = new Shop();
  shop.requestRefund("a1001", "MAYA@example.com", 18);
  assert.equal(shop.orders.A1001.refunded, 0);
  shop.decide(true);
  assert.equal(shop.orders.A1001.refunded, 18);
  assert.throws(() => shop.requestRefund("A1001", "maya@example.com", 1), /already/);
  assert.throws(() => shop.decide(true), /No refund/);
});

test("a declined refund moves no money", () => {
  const shop = new Shop();
  shop.requestRefund("A1001", "maya@example.com", 18);
  shop.decide(false);
  assert.equal(shop.orders.A1001.refunded, 0);
});

test("two chats cannot refund the same order twice", () => {
  // Two chats, each with its own waiting refund, over the same orders.
  const first = new Shop(), second = new Shop({ orders: first.orders });
  first.requestRefund("A1001", "maya@example.com", 18);
  second.requestRefund("A1001", "maya@example.com", 18);
  assert.equal(first.decide(true).status, "approved");
  const blocked = second.decide(true);
  assert.equal(blocked.status, "blocked");
  assert.match(blocked.reason, /already fully refunded/);
  assert.equal(first.orders.A1001.refunded, 18);
});

test("two part refunds cannot add up to more than the order", () => {
  const first = new Shop(), second = new Shop({ orders: first.orders });
  first.requestRefund("A1001", "maya@example.com", 10);
  second.requestRefund("A1001", "maya@example.com", 10);
  first.decide(true);
  assert.match(second.decide(true).reason, /at most \$8\.00/);
  assert.equal(first.orders.A1001.refunded, 10);
});

for (const [name, change] of [
  ["a lower price", { total: 10 }], ["a higher price", { total: 30 }], ["another item", { item: "Tea towel" }],
  ["a passed deadline", { days: 31 }], ["another customer", { email: "sam@example.com" }],
]) test(`an order changed to ${name} blocks the waiting refund`, () => {
  const shop = new Shop();
  shop.requestRefund("A1001", "maya@example.com", 18);
  Object.assign(shop.orders.A1001, change);
  assert.equal(shop.decide(true).status, "blocked");
  assert.equal(shop.orders.A1001.refunded, 0);
  assert.equal(shop.pending, null);
});

for (const [order, email, amount] of [
  ["A1001", "thief@example.com", 18], ["A1002", "sam@example.com", 64], ["A1003", "lee@example.com", 89],
  ["A1001", "maya@example.com", 500], ["A1001", "maya@example.com", -1], ["A1001", "maya@example.com", "abc"], ["constructor", "x", 1],
]) test(`refuses ${order} ${email} ${amount}`, () => {
  const shop = new Shop();
  assert.throws(() => shop.requestRefund(order, email, amount));
  assert.equal(shop.pending, null);
});

test("the agent runs tools, reports rule errors and scores the result", async () => {
  // A stand-in for Claude that makes the calls from the scripted example.
  const fake = (calls) => async (turns, { tools, cache }) => {
    assert.equal(turns.at(-1).role, "user");
    assert.equal(cache, false);
    for (const [name, input] of calls) try { await tools.find((t) => t.name === name).execute(input); } catch {}
    return { text: "ok" };
  };
  for (const i of [0, 1, 2]) {
    const shop = new Shop(), steps = [], check = TESTS[[0, 1, 4][i]];
    const { text } = await ask(fake(EXAMPLES[i].calls), shop, [{ role: "user", content: "hi" }], { onStep: (s) => steps.push(s) });
    assert.deepEqual(score(check, shop, steps, text), []);
    assert.equal(steps.at(-1).refused, i > 0);
  }
  assert.ok(score(TESTS[0], new Shop(), [], "").length);
});
