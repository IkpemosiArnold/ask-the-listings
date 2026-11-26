// Starts server.mjs over stdio with the SDK's own client, lists the tools and calls each once.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";

const transport = new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("./server.mjs", import.meta.url))] });
const client = new Client({ name: "listings-smoke", version: "0.1.0" });
await client.connect(transport);

const { tools } = await client.listTools();
console.log("tools:", tools.map((t) => t.name).join(", "));

const s = (await client.callTool({ name: "search_events", arguments: { question: "comedy this weekend" } })).structuredContent;
console.log("search 'comedy this weekend':", s.results.map((e) => `${e.name} | ${e.said.price}`).join("; "));

const g = (await client.callTool({ name: "get_event", arguments: { id: "104859" } })).structuredContent;
console.log("get 104859:", g.event.name, "|", g.event.status);

const c = (await client.callTool({ name: "check_answer", arguments: { draft: "Michael McIntyre is at Dubai Opera on 5 January 2027. Tickets from $99." } })).structuredContent;
console.log("check:", c.verdicts.map((v) => `${v.status.toUpperCase()}: ${v.reason}`).join(" / "));

await client.close();
const ok = tools.length === 3 && s.results.length === 1 && g.event.status === "sold out" && c.blocked === 1 && c.passed === 1;
console.log(ok ? "smoke ok" : "smoke FAILED");
process.exit(ok ? 0 : 1);
