# Shop support agent

An AI customer support agent for a small online shop, in plain JavaScript. It looks up orders and prepares refunds, but only the shop owner can release the money.

The shop, its orders and its customers are made up. Built with help from Claude.

## Two ways it runs

- **Live:** inside a Claude Artifact, Claude writes the replies and chooses the tools. No API key is needed.
- **Scripted demo:** anywhere else, such as GitHub Pages, the replies are pre-written. The tools and refund rules still run for real, and the page says it is a demo.

## How it works

| File | What it does |
| --- | --- |
| `shop.js` | Orders and refund rules. The code refuses late, oversized or wrong-email refunds, whatever Claude asks for |
| `agent.js` | Claude's instructions and its three tools |
| `cases.js` | Sample messages, the scripted demo and six test chats |
| `app.js` | The screen |

Claude can only ask for a refund. The Approve button is the only code path that records one.

## Free tests

With Node.js 20 or newer: `node --test`
