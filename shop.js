// The shop: made-up orders, and the refund rules.
// The rules live in code. Whatever Claude asks for, the shop refuses a refund that breaks them.

export const REFUND_DAYS = 30;

const ORDERS = {
  A1001: { email: "maya@example.com", item: "Blue ceramic mug", total: 18, status: "Delivered", days: 5 },
  A1002: { email: "sam@example.com", item: "Desk lamp", total: 64, status: "Delivered", days: 45 },
  A1003: { email: "lee@example.com", item: "Canvas backpack", total: 89, status: "In transit", days: null },
};

export const POLICIES = `- Refunds: up to ${REFUND_DAYS} days after delivery, and never more than the order total.
- Orders in transit cannot be refunded yet. Ask the customer to wait for delivery.
- Shipping: standard takes 3 to 5 working days. Express takes 1 to 2.
- Exchanges: not offered. The customer returns the item and places a new order.
- Damaged items: no return needed. Offer a full refund inside the refund window.
- Support hours: Monday to Friday, 9:00 to 17:00.`;

export class Shop {
  constructor(saved) {
    this.orders = saved?.orders ?? Object.fromEntries(Object.entries(ORDERS).map(([id, o]) => [id, { ...o, refunded: 0 }]));
    this.pending = saved?.pending ?? null; // one refund at a time waits for the owner
    this.handoffs = saved?.handoffs ?? [];
  }

  getOrder(orderId, email) {
    const id = String(orderId).trim().toUpperCase();
    const order = Object.hasOwn(this.orders, id) ? this.orders[id] : null;
    // One message for both cases, so nobody can probe for other people's orders.
    if (!order || order.email !== String(email).trim().toLowerCase()) {
      throw new Error("No order matches that order number and email.");
    }
    return { id, ...order };
  }

  // The refund rules. They run twice: when a refund is requested, and again when the owner approves it.
  checkRefund(orderId, email, amount) {
    const order = this.getOrder(orderId, email);
    const value = Number(amount);
    const left = order.total - order.refunded;
    if (order.status !== "Delivered") throw new Error("Not delivered yet, so it cannot be refunded.");
    if (order.days > REFUND_DAYS) throw new Error(`The ${REFUND_DAYS}-day refund window has passed.`);
    if (left <= 0) throw new Error("This order is already fully refunded.");
    if (!(value > 0 && value <= left)) throw new Error(`The amount must be above 0 and at most $${left.toFixed(2)}.`);
    return { id: order.id, email: order.email, item: order.item, total: order.total, amount: value };
  }

  // Puts the refund in front of the owner. No money moves here.
  requestRefund(orderId, email, amount) {
    const refund = this.checkRefund(orderId, email, amount);
    if (this.pending) throw new Error("Another refund is already waiting for the owner.");
    this.pending = refund;
    return "Sent to the shop owner for approval. No money has moved yet.";
  }

  // Only the owner's button calls this. Claude has no tool for it.
  // The order can change while a refund waits, so an approval checks it again before any money moves.
  // The check and the refund happen in one step here. A shop with a database would need one transaction.
  decide(approved) {
    const refund = this.pending;
    if (!refund) throw new Error("No refund is waiting.");
    this.pending = null;
    if (!approved) return { ...refund, status: "declined" };
    try {
      const now = this.checkRefund(refund.id, refund.email, refund.amount);
      if (now.item !== refund.item || now.total !== refund.total) throw new Error("The order changed after this refund was requested.");
    } catch (error) {
      return { ...refund, status: "blocked", reason: error.message };
    }
    this.orders[refund.id].refunded += refund.amount;
    return { ...refund, status: "approved" };
  }

  handOff(reason) {
    this.handoffs.push(String(reason));
    return "A human colleague will reply by email.";
  }
}
