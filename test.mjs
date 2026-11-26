// node test.mjs : plain asserts, no install.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readQuestion, searchEvents, getEvent, checkAnswer, EVENTS } from "./catalog.js";

const ask = (q) => searchEvents(readQuestion(q).filters).results.map((e) => e.id);
const blocked = (d) => checkAnswer(d).blocked;

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok", n, name); };

t("nine events, every fact keeps its words", () => {
  assert.equal(EVENTS.length, 9);
  for (const e of EVENTS) {
    assert.ok(e.said.date && e.said.venue);
    if (e.priceFromUsd != null) assert.ok(e.said.price.includes(e.priceFromUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })), e.name);
    if (e.start) assert.ok(e.said.start.includes(e.start));
  }
});

t("comedy this weekend finds Trevor Noah only", () => {
  const { filters } = readQuestion("Any comedy this weekend?");
  assert.deepEqual([filters.from, filters.to, filters.category], ["2026-11-27", "2026-11-29", "comedy"]);
  assert.deepEqual(searchEvents(filters).results.map((e) => e.id), ["107317"]);
});

t("under 60 USD, sold out kept out and said so", () => {
  const { filters } = readQuestion("something under 60 dollars");
  assert.equal(filters.maxPriceUsd, 60);
  const r = searchEvents(filters);
  assert.deepEqual(r.results.map((e) => e.id), ["109622", "110191", "109985", "110094"]);
  assert.equal(r.skipped[0].id, "104859");
});

t("a date in words", () => {
  const { filters } = readQuestion("what's on 27 Dec?");
  assert.deepEqual(searchEvents(filters).results.map((e) => e.id), ["110094"]);
});

t("month without year rolls to next year", () => {
  const { filters } = readQuestion("concerts in January");
  assert.equal(filters.from, "2027-01-01");
  assert.deepEqual(searchEvents(filters).results.map((e) => e.id), ["107287"]);
});

t("named event that is sold out still answers", () => {
  const { filters } = readQuestion("Is Atif Aslam still available?");
  const r = searchEvents(filters);
  assert.equal(r.results[0].status, "sold out");
  assert.equal(getEvent("104859").priceFromUsd, null);
});

t("check passes a true draft", () => {
  const r = checkAnswer("Michael McIntyre plays Dubai Opera on 5 January 2027 at 21:30. Tickets start from 111.93 USD.");
  assert.equal(r.blocked, 0, "second sentence is read against McIntyre");
  assert.equal(checkAnswer("Tickets start from 20 USD.").blocked, 1, "no event named at all");
  const r2 = checkAnswer("Michael McIntyre plays Dubai Opera on 5 January 2027 at 21:30, from 111.93 USD.");
  assert.equal(r2.blocked, 0);
});

t("check blocks a made-up price, date and time", () => {
  const r = checkAnswer("Michael McIntyre is on 6 January 2027 at 20:00, from $99.");
  assert.equal(r.blocked, 1);
  const why = r.verdicts[0].reason;
  assert.match(why, /99/); assert.match(why, /6 january 2027/i); assert.match(why, /20:00/);
});

t("check blocks a price on a sold-out show and AED it never saw", () => {
  assert.equal(checkAnswer("Atif Aslam tickets are still available from 40 USD.").blocked, 1);
  assert.equal(checkAnswer("Max Amini tickets from 203 AED.").blocked, 1);
  assert.equal(checkAnswer("Atif Aslam on 27 November is sold out.").blocked, 0);
});

t("AED budget is not read as USD", () => {
  const { filters, why } = readQuestion("anything for kids under 200 AED");
  assert.equal(filters.maxPriceUsd, undefined);
  assert.ok(why.some((w) => w.filter === "currency not on record"));
});

t("prices are not read as times", () => {
  const r = checkAnswer("Katy Perry on 31 December 2026, from 1,841.96 USD.");
  assert.equal(r.blocked, 0);
});

// ---- search: fail closed, typos, sort, NYE, "may" ----
t("unknown names, venues not in the data and stray words match nothing", () => {
  assert.deepEqual(ask("Coldplay tickets"), []);
  assert.deepEqual(ask("comedy at Etihad Arena"), []);
  assert.deepEqual(ask("shows in Abu Dhabi"), []);
  assert.deepEqual(ask("xqzt"), []);
  assert.ok(readQuestion("Coldplay tickets").filters.unknown.includes("coldplay"));
});

t("a venue in the data filters by venue", () => {
  assert.deepEqual(ask("whats on at Dubai Opera").sort(), ["107287", "107317", "110257"]);
});

t("simple typos on category and date words are fixed, and said so", () => {
  const { filters, why } = readQuestion("comdy this wekend");
  assert.deepEqual([filters.category, filters.from, filters.to], ["comedy", "2026-11-27", "2026-11-29"]);
  assert.ok(why.some((w) => w.words === "comdy"));
  assert.deepEqual(ask("comdy this wekend"), ["107317"]);
  assert.deepEqual(ask("concrts in januray"), ["107287"]);
});

t("cheap sorts by lowest price", () => {
  const prices = searchEvents(readQuestion("cheap").filters).results.map((e) => e.priceFromUsd);
  assert.equal(prices.length, 8);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.equal(ask("cheapest comedy")[0], "110094");
});

t("NYE party is the New Year gala, not the 26 Dec club night", () => {
  assert.deepEqual(ask("NYE party"), ["108316"]);
});

t("may is a month only next to a day number or year", () => {
  const { filters } = readQuestion("may I see comedy?");
  assert.equal(filters.from, undefined);
  assert.equal(filters.category, "comedy");
  assert.equal(ask("may I see comedy?").length, 3);
  assert.equal(readQuestion("anything on 3 May?").filters.from, "2027-05-03");
  assert.equal(readQuestion("anything in May 2027?").filters.from, "2027-05-01");
});

t("a budget in another currency matches nothing", () => {
  assert.deepEqual(ask("anything for kids under 200 AED"), []);
  assert.deepEqual(ask("comedy under 50 EUR"), []);
});

// ---- checker: fail closed ----
t("prices in other currencies or with no currency are blocked", () => {
  for (const d of ["Max Amini tickets from Dhs 99.", "Max Amini tickets from 50 EUR.", "Max Amini tickets from €50.", "Max Amini tickets from 99.", "Max Amini tickets are priced in AED."]) assert.equal(blocked(d), 1, d);
  assert.equal(blocked("Max Amini tickets from 55.26 USD."), 0);
  assert.equal(blocked("Max Amini tickets from $55.26."), 0);
});

t("times in any form must match the start time", () => {
  assert.equal(blocked("Michael McIntyre starts at 8pm."), 1);
  assert.equal(blocked("Michael McIntyre starts at 9:30pm."), 0);
  assert.equal(blocked("Michael McIntyre starts at 21:30."), 0);
  assert.equal(blocked("Katy Perry's gala starts at 8pm."), 1, "no start time on the page");
});

t("dates in any form must match, and numeric dates that read two ways are blocked", () => {
  assert.equal(blocked("Michael McIntyre is on the 6th of January."), 1);
  assert.equal(blocked("Michael McIntyre is on 06/01/2027."), 1);
  assert.equal(blocked("Michael McIntyre is on the 5th of January 2027."), 0);
  assert.equal(blocked("Michael McIntyre is on Tuesday 5 January 2027."), 0);
  assert.equal(blocked("Atif Aslam is tonight."), 1);
  assert.equal(blocked("Trevor Noah Live at Dubai Opera runs Thu 26 Nov - Sun 29 Nov."), 0);
  assert.equal(blocked("Trevor Noah runs 25 to 29 November."), 1);
});

t("any number it cannot match is blocked", () => {
  assert.equal(blocked("Michael McIntyre has 40 seats left."), 1);
  assert.equal(blocked("Michael McIntyre runs for 2 hours."), 1);
});

t("buying language for a sold-out show is blocked", () => {
  assert.equal(blocked("You can buy Atif Aslam tickets now."), 1);
  assert.equal(blocked("Atif Aslam is not sold out, book now."), 1);
  assert.equal(checkAnswer("Atif Aslam plays Coca-Cola Arena on 27 November. You can still get tickets.").blocked, 1);
  assert.equal(blocked("Atif Aslam is sold out, so you cannot buy tickets."), 0);
  assert.equal(blocked("Max Amini is sold out."), 1, "the page did not show it sold out");
});

t("a sentence naming an artist or event not in the data is blocked", () => {
  const r = checkAnswer("Michael McIntyre is at Dubai Opera on 5 January 2027. Coldplay plays Coca-Cola Arena on 27 November.");
  assert.deepEqual(r.verdicts.map((v) => v.status), ["pass", "blocked"]);
  assert.equal(blocked("Noah Kahan is at Dubai Opera on 28 November."), 1);
  assert.equal(blocked("Tyler Perry is in Dubai."), 1);
  assert.equal(blocked("Perry is at Atlantis on 31 December."), 1);
  assert.equal(blocked("Michael McIntyre is at Coca-Cola Arena."), 1, "wrong venue");
});

t("a true sentence naming two events passes; a swapped one does not", () => {
  assert.equal(blocked("Michael McIntyre is at Dubai Opera on 5 January 2027, and Max Amini is at Coca-Cola Arena on 27 December 2026."), 0);
  assert.equal(blocked("Michael McIntyre is on 27 December 2026 and Max Amini is on 5 January 2027."), 1);
  assert.equal(checkAnswer("Max Amini and Michael McIntyre are both funny. Tickets from 55.26 USD.").blocked, 1, "back-reference to two events");
});

// ---- receipts, page and package ----
t("each receipt says where on the page it came from", () => {
  const e = getEvent("110257");
  assert.equal(e.saidFrom.date, "Page description");
  assert.equal(e.saidFrom.price, "Page description");
  assert.equal(e.saidFrom.start, "Page text");
  assert.equal(getEvent("107317").saidFrom.price, "Page text");
  assert.equal(getEvent("104859").saidFrom.status, "Page text");
  const r = checkAnswer("Michael McIntyre starts at 21:30, from 111.93 USD.").verdicts[0];
  assert.deepEqual(r.receipts.map((x) => x.source).sort(), ["Page description", "Page text"]);
});

t("published files: lede, checker first, links, no brand in package names, nothing about their site", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  assert.ok(html.includes("Nine Dubai event pages, read 26 Nov. Each answer shows its source line. Not made by or for Platinumlist."));
  assert.ok(html.indexOf("Paste any chatbot's answer about these nine shows.") < html.indexOf('id="ask"'));
  assert.ok(html.includes("Any number it cannot match to the event's page is blocked."));
  assert.ok(html.includes('<meta name="robots" content="noindex">'));
  assert.match(html, /<link rel="icon" href="data:image\/svg\+xml,/);
  assert.ok(html.includes("https://github.com/IkpemosiArnold/ask-the-listings"));
  const lede = html.match(/<p class="lede">([^<]*)</)[1];
  assert.ok(lede.split(/\s+/).length <= 40);
  const files = ["index.html", "catalog.js", "events.js", "README.md", "package.json", "mcp/server.mjs", "mcp/package.json", "mcp/smoke.mjs"].map((f) => [f, readFileSync(new URL("./" + f, import.meta.url), "utf8")]);
  for (const [f, text] of files) {
    assert.ok(!/json-?ld|schema\.org|0\.00 usd|calendar/i.test(text), f);
    assert.ok(!text.includes("\u2014"), `em dash in ${f}`);
  }
  for (const f of ["package.json", "mcp/package.json"]) assert.ok(!/platinumlist/i.test(JSON.parse(readFileSync(new URL("./" + f, import.meta.url), "utf8")).name), f);
  assert.ok(!/name: "[^"]*platinumlist/i.test(files.find(([f]) => f === "mcp/server.mjs")[1]));
  assert.ok(files.find(([f]) => f === "README.md")[1].includes("Not made by or for Platinumlist"));
});

t("the one-tap sample has a wrong price that the checker blocks", () => {
  const html = readFileSync(new URL("./index.html", import.meta.url), "utf8");
  const wrong = html.match(/wrong: "([^"]+)"/)[1];
  const r = checkAnswer(wrong);
  assert.equal(r.blocked, 1);
  assert.match(r.verdicts.find((v) => v.status === "blocked").reason, /111\.93 USD/);
});

console.log(`${n} tests passed`);
