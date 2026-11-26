// Stdio MCP server over the same nine-event snapshot the web page uses.
// Three read-only tools. No model call, no network, nothing written.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { searchEvents, getEvent, checkAnswer, readQuestion, CAPTURED } from "../catalog.js";

const server = new McpServer({ name: "ask-the-listings", version: "0.1.0" });
const asText = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 2) }], structuredContent: obj });

server.registerTool(
  "search_events",
  {
    title: "Search events",
    description: `Searches a fixed snapshot of nine public Dubai event pages (read ${CAPTURED.at}). Give a plain question, or filters, or both; filters win. Each result keeps the exact page words for its date, venue and price, and saidFrom says whether each line is page text or the page description. Sold-out events are left out unless named or includeSoldOut is true, and the reply says which were left out. A question with a name or word it cannot place returns no results and lists the word under unknown.`,
    inputSchema: {
      question: z.string().optional().describe("A plain question, for example 'comedy this weekend under 100 USD'."),
      category: z.enum(["comedy", "concert", "kids", "nightlife", "new year", "classical", "jazz", "theatre"]).optional(),
      from: z.string().optional().describe("YYYY-MM-DD"),
      to: z.string().optional().describe("YYYY-MM-DD"),
      venue: z.string().optional().describe("Exact venue name, for example 'Dubai Opera'."),
      maxPriceUsd: z.number().optional(),
      includeSoldOut: z.boolean().optional(),
      sort: z.enum(["date", "price"]).optional(),
    },
  },
  async ({ question, ...given }) => {
    const read = question ? readQuestion(question) : { filters: {}, why: [] };
    const filters = { ...read.filters, ...Object.fromEntries(Object.entries(given).filter(([, v]) => v !== undefined)) };
    return asText({ reading: read.why, filters, ...searchEvents(filters) });
  }
);

server.registerTool(
  "get_event",
  {
    title: "Get one event",
    description: "Returns one event from the snapshot by its Platinumlist event id, with the page words behind each fact.",
    inputSchema: { id: z.string() },
  },
  async ({ id }) => asText({ event: getEvent(id) })
);

server.registerTool(
  "check_answer",
  {
    title: "Check a drafted answer",
    description: "Checks a drafted reply, sentence by sentence, with plain code, and fails closed: every number, price, currency, date and time must match the stored facts of the event it is about. Blocks any number it cannot match, currencies other than USD, buying talk for a sold-out show, and names that are not in the nine pages. Call it before sending a reply to a customer.",
    inputSchema: { draft: z.string() },
  },
  async ({ draft }) => asText(checkAnswer(draft))
);

await server.connect(new StdioServerTransport());
