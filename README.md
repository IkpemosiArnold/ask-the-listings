# Ask the listings

A read-only demo on nine public Dubai event pages, read once on 26 Nov 2026. Not made by or for Platinumlist.

- Paste any chatbot's answer about these nine shows. Plain code checks it sentence by sentence and fails closed: any number, price, currency, date or time it cannot match to the event's page is blocked, and so is buying talk for a sold-out show or a name that is not in the nine pages.
- Ask in plain words ("comedy this weekend under 100 dollars"). The page shows how it read the question, fixes small typos and says so, and every answer shows the line it came from, marked "Page text" or "Page description". A name or word it cannot place gets "Nothing in the nine pages matches."
- The same three tools run as a small stdio MCP server (`mcp/server.mjs`, built with Claude): `search_events`, `get_event`, `check_answer`.

No model and no network calls. `events.js` is the whole catalogue. Prices are the "Price from" figures shown to a visitor in Lagos, in USD.

Run: `node test.mjs`. MCP: `cd mcp && npm install && npm run smoke`.

A job-application demo by Arnold Ikpemosi Adeyemi, Lagos (https://ikpemosi.work).
