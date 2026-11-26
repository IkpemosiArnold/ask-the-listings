// Plain code, no model. The web page and the MCP server both import this file,
// so a person and an agent get the same answer from the same rules.
import { EVENTS, CAPTURED, sourceOf } from "./events.js";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON3 = MONTHS.map((m) => m.slice(0, 3));
const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MON_RE = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const ORD = "(?:st|nd|rd|th)?";
const YEAR = "(?:,?\\s+(\\d{4}))?";

// Checked in this order: the first category a question names wins ("NYE party" is New Year, not nightlife).
const CATEGORY_WORDS = {
  "new year": ["new year's eve", "new years eve", "new year", "nye"],
  kids: ["kids", "kid", "children", "child", "family", "families"],
  comedy: ["comedy", "comedian", "stand-up", "standup", "funny", "laugh"],
  classical: ["classical", "piano", "orchestra"],
  jazz: ["jazz", "soul"],
  theatre: ["theatre", "theater", "musical"],
  concert: ["concert", "live music", "music", "gig", "singer"],
  nightlife: ["nightlife", "club", "clubbing", "dj", "party", "dance", "dancing"],
};

// Words that carry no filter and name nothing. Any other word in a question, or any other
// capitalised word in a reply, is read as a name the nine pages do not have.
const COMMON = new Set(`a an the and or but so if then than that this these those there here it its it's is are was were be been being am
do does did done has have had having will would can could should may might must shall i i'm i'd i'll me my mine we we're our us you you're
you'll your yours he she him her his they they're them their who whom whose what what's whats which where when why how all any anything
something some each every both either one two three four five six seven eight nine ten first last next other another more most less many
much very really just only also too even still yet not no yes yeah ok okay sure please thanks thank hi hello hey dear sorry unfortunately
great good nice best better fun lovely perfect amazing excellent wonderful fantastic happy glad note news of in on at to for from with
without by about around near into over under up down out off as like via per until till before after during between within across through
don't can't isn't aren't won't doesn't didn't let's here's there's that's
show shows event events ticket tickets seat seats price prices pricing cost costs start starts starting begins begin doors entry admission
night nights evening evenings tonight today tomorrow weekend weekends week weeks month months year years date dates time times day days
performance performances perform performs performing play plays playing gig gigs concert concerts live comedy comedian comedians stand-up
standup funny laugh music musical musicals jazz soul classical piano orchestra kids kid children child family families theatre theater
nightlife club clubs clubbing dj party parties dance dancing new nye eve gala dinner dinners featuring tribute stars children's venue venues
dubai uae platinumlist platinumlist.net usd dollar dollars us see go going come coming get getting buy buying book booking grab order
purchase reserve secure available sold sale selling sells sell fast top seller left remaining find look looking check want need recommend
suggest try catch watch enjoy host hosts held runs run takes happening happens on-sale whatever plan plans options friends people adults
cheap cheapest cheaper budget affordable inexpensive free below less max maximum lowest highest am pm noon midnight midday o'clock
january february march april june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec
monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun
now soon currently right anyone someone everyone place places thing things kind lot lots lineup line-up tell know show's event's`.split(/\s+/));

// Sentence openers that point back to the event named in the sentence before.
const BACK_REF = /^(it|it's|its|they|their|he|she|his|her|the (show|event|gig|concert|night|performance|dinner|gala)|this (show|event)|that (show|event)|tickets?|prices?|doors|entry|admission|seats|showtime|start|starts|the start|the price|the tickets)\b/i;

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (isoDate, n) => {
  const d = new Date(isoDate + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};
const weekday = (isoDate) => new Date(isoDate + "T00:00:00Z").getUTCDay(); // 0 Sun
const pad = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const validDay = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
const monthOf = (s) => MON3.indexOf(s.toLowerCase().slice(0, 3)) + 1;
const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const norm = (s) => s.replace(/[‘’]/g, "'");

// Damerau (adjacent swap) edit distance, for typos like "comdy" and "wekend".
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

// ---------- a small text scanner ----------
// Each finder records what it matched and blanks it out, so a number used by one fact
// is not read again by the next, and whatever is left over can be checked too.
function scanner(text) {
  const orig = norm(text);
  return { orig, low: orig.toLowerCase(), cuts: [] };
}
function masked(st, which = "low") {
  let s = st[which];
  for (const [a, b] of st.cuts) s = s.slice(0, a) + " ".repeat(b - a) + s.slice(b);
  return s;
}
function take(st, re, fn = () => ({})) {
  const src = masked(st);
  const r = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  const found = [];
  let m;
  while ((m = r.exec(src))) {
    if (!m[0]) { r.lastIndex++; continue; }
    const item = fn(m);
    if (item == null) continue;
    found.push({ ...item, text: st.orig.slice(m.index, m.index + m[0].length).trim(), index: m.index, end: m.index + m[0].length });
  }
  for (const f of found) st.cuts.push([f.index, f.end]);
  return found;
}

// ---------- dates ----------
function nextYearFor(today, m, d) {
  const ty = Number(today.slice(0, 4));
  return ymd(ty, m, d) >= today ? ty : ty + 1;
}
function weekendOf(today) {
  let d = today;
  while (weekday(d) !== 5) d = addDays(d, 1);
  return [d, addDays(d, 2)];
}

// Every date-like claim in the text. mode "exact": the event must cover every day of it.
// "overlap": a loose span (a month, a weekend) that must touch the event. "weekday": the event
// must fall on that weekday. "ambiguous": a numeric date that reads two ways, never accepted.
function takeDates(st, today) {
  const out = [];
  const day = (y, m, d) => (validDay(y, m, d) ? ymd(y, m, d) : null);
  const push = (arr) => out.push(...arr);

  push(take(st, new RegExp(`\\b(\\d{1,2})${ORD}\\s*(?:-|–|to|until)\\s*(\\d{1,2})${ORD}\\s+(?:of\\s+)?(${MON_RE})\\b\\.?${YEAR}`), (m) => {
    const mo = monthOf(m[3]); const y = Number(m[4]) || nextYearFor(today, mo, Number(m[1]));
    const a = day(y, mo, Number(m[1])), b = day(y, mo, Number(m[2]));
    return a && b ? { from: a, to: b, mode: "exact" } : { mode: "invalid" };
  }));
  push(take(st, new RegExp(`\\b(\\d{1,2})${ORD}\\s+(?:of\\s+)?(${MON_RE})\\b\\.?${YEAR}`), (m) => {
    const mo = monthOf(m[2]); const d = Number(m[1]); const y = Number(m[3]) || nextYearFor(today, mo, d);
    const a = day(y, mo, d);
    return a ? { from: a, to: a, mode: "exact" } : { mode: "invalid" };
  }));
  push(take(st, new RegExp(`\\b(${MON_RE})\\.?\\s+(\\d{1,2})${ORD}\\b(?!\\s*(?::|\\.\\d|am\\b|pm\\b|a\\.m|p\\.m))${YEAR}`), (m) => {
    const mo = monthOf(m[1]); const d = Number(m[2]); const y = Number(m[3]) || nextYearFor(today, mo, d);
    const a = day(y, mo, d);
    return a ? { from: a, to: a, mode: "exact" } : { mode: "invalid" };
  }));
  push(take(st, /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/, (m) => {
    const a = Number(m[1]), b = Number(m[2]); const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const dayFirst = day(y, b, a), monthFirst = day(y, a, b);
    if (dayFirst && monthFirst && dayFirst !== monthFirst) return { mode: "ambiguous" };
    const one = dayFirst || monthFirst;
    return one ? { from: one, to: one, mode: "exact" } : { mode: "invalid" };
  }));
  // A month on its own. "may" counts only next to a year, so "may I see comedy?" is not May.
  push(take(st, /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b(?:\s+(\d{4}))?/, (m) => {
    if (m[1] === "may" && !m[2]) return null;
    const mi = MONTHS.indexOf(m[1]);
    const ty = Number(today.slice(0, 4));
    const y = Number(m[2]) || (mi + 1 >= Number(today.slice(5, 7)) ? ty : ty + 1);
    return { from: ymd(y, mi + 1, 1), to: iso(new Date(Date.UTC(y, mi + 1, 0))), mode: "overlap" };
  }));
  push(take(st, /\b(20\d{2})\b/, (m) => ({ from: `${m[1]}-01-01`, to: `${m[1]}-12-31`, mode: "overlap" })));
  push(take(st, /\b(tonight|today|this evening)\b/, () => ({ from: today, to: today, mode: "exact" })));
  push(take(st, /\btomorrow\b/, () => ({ from: addDays(today, 1), to: addDays(today, 1), mode: "exact" })));
  push(take(st, /\b(?:this\s+)?weekend\b/, () => { const [a, b] = weekendOf(today); return { from: a, to: b, mode: "overlap", label: "Fri to Sun" }; }));
  push(take(st, /\bnext week\b/, () => {
    let d = addDays(today, 1);
    while (weekday(d) !== 1) d = addDays(d, 1);
    return { from: d, to: addDays(d, 6), mode: "overlap" };
  }));
  push(take(st, /\b(?:this\s+|next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/, (m) => {
    const wd = WEEKDAYS.indexOf(m[1]);
    let d = today;
    while (weekday(d) !== wd) d = addDays(d, 1);
    return { from: d, to: d, mode: "weekday", weekday: wd };
  }));
  for (const d of out) d.text = d.text.replace(/(\p{L}{4,})\.$/u, "$1");
  return out.sort((a, b) => a.index - b.index);
}

function dateFits(claim, e) {
  if (claim.mode === "exact") return claim.from >= e.from && claim.to <= e.to;
  if (claim.mode === "overlap") return claim.from <= e.to && claim.to >= e.from;
  if (claim.mode === "weekday") {
    for (let d = e.from; d <= e.to; d = addDays(d, 1)) if (weekday(d) === claim.weekday) return true;
    return false;
  }
  return false;
}

// ---------- names ----------
function takeEvents(st, { loose = false } = {}) {
  const found = [];
  for (const e of EVENTS) {
    const names = [e.name, ...e.aliases, ...(loose ? e.looseAliases || [] : [])].map((n) => norm(n).toLowerCase()).sort((a, b) => b.length - a.length);
    for (const n of names) found.push(...take(st, new RegExp(`(?<![\\p{L}\\d])${escRe(n)}(?![\\p{L}\\d])`, "u"), () => ({ event: e })));
  }
  return found.sort((a, b) => a.index - b.index);
}

const VENUES = [...new Set(EVENTS.map((e) => e.venue))];
const VENUE_NAMES = {
  "Dubai Opera": ["dubai opera", "opera"],
  "Coca-Cola Arena": ["coca-cola arena", "coca cola arena", "coca-cola", "coca cola"],
  "Atlantis, The Palm": ["atlantis, the palm", "atlantis the palm", "atlantis"],
  "Dubai Performing Arts Academy": ["dubai performing arts academy", "performing arts academy"],
  "Ushuaïa Dubai Harbour Experience": ["ushuaïa dubai harbour experience", "ushuaia dubai harbour experience", "ushuaïa", "ushuaia"],
  "Theatre of Digital Art (ToDA)": ["theatre of digital art (toda)", "theatre of digital art", "toda"],
};
function takeVenues(st) {
  const found = [];
  for (const v of VENUES) {
    for (const n of (VENUE_NAMES[v] || [v.toLowerCase()]).sort((a, b) => b.length - a.length)) {
      found.push(...take(st, new RegExp(`(?<![\\p{L}\\d])${escRe(n)}(?![\\p{L}\\d])`, "u"), () => ({ venue: v })));
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

// Every word of every name in the data, so a typo fixer never "corrects" a name.
const DATA_WORDS = new Set(EVENTS.flatMap((e) => [e.name, e.venue, ...e.aliases, ...(e.looseAliases || [])]).join(" ").toLowerCase().split(/[^\p{L}']+/u).filter(Boolean));

// ---------- prices ----------
const CUR = "us\\$|usd|\\$|dollars?|bucks|aed|dhs?\\.?|dirhams?|eur|euros?|€|£|gbp|pounds?|ngn|naira|₦|sar|riyals?|inr|rupees?|₹|qar";
const NUM = "\\d[\\d,]*(?:\\.\\d+)?";
const PRICE_RE = new RegExp(`(?<![\\p{L}])(${CUR})\\s?(${NUM})|(${NUM})\\s?(${CUR})(?![\\p{L}])`, "u");
const isUsd = (cur) => /^(us\$|usd|\$|dollars?|bucks)$/i.test(cur);
const OTHER_CUR_RE = /(?<![\p{L}])(aed|dhs?|dirhams?|eur|euros?|gbp|pounds?|ngn|naira|sar|riyals?|inr|rupees?|qar)(?![\p{L}])|[€£₦₹]/u;

function takePrices(st) {
  return take(st, PRICE_RE, (m) => {
    const cur = m[1] || m[4];
    return { value: Number((m[2] || m[3]).replace(/,/g, "")), usd: isUsd(cur), currency: cur };
  });
}

// ---------- times ----------
function takeTimes(st) {
  const out = [];
  out.push(...take(st, /\b(1[0-2]|0?\d)(?:[:.]([0-5]\d))?\s?(am|pm|a\.m\.?|p\.m\.?)(?![\p{L}])/u, (m) => {
    let h = Number(m[1]) % 12;
    if (m[3].startsWith("p")) h += 12;
    return { values: [`${pad(h)}:${m[2] || "00"}`] };
  }));
  out.push(...take(st, /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/, (m) => ({ values: [`${pad(Number(m[1]))}:${m[2]}`] })));
  out.push(...take(st, /\b(1[0-2]|0?\d)\s?o'?clock\b/, (m) => ({ values: [`${pad(Number(m[1]))}:00`, `${pad(Number(m[1]) + 12)}:00`] })));
  out.push(...take(st, /\b(midnight|noon|midday)\b/, (m) => ({ values: [m[1] === "midnight" ? "00:00" : "12:00"] })));
  return out;
}

// ---------- reading a question ----------
// Returns the filters and, for each one, the words that set it, so the page can show its reading.
// Words it cannot place go in filters.unknown, and then nothing matches: it never guesses.
export function readQuestion(question, today = CAPTURED.today) {
  const filters = {};
  const why = [];

  // Fix small typos in words it knows ("comdy" -> "comedy"), never in names.
  const KEYWORDS = [...new Set([...Object.values(CATEGORY_WORDS).flat().filter((w) => !/\s/.test(w)), "weekend", "tonight", "tomorrow", "today", "cheap", "cheapest",
    "january", "february", "september", "october", "november", "december", ...WEEKDAYS])];
  const fixed = norm(question).replace(/[\p{L}']+/gu, (w) => {
    const low = w.toLowerCase();
    if (low.length < 4 || COMMON.has(low) || COMMON.has(low.replace(/s$/, "")) || DATA_WORDS.has(low) || KEYWORDS.includes(low) || KEYWORDS.includes(low.replace(/s$/, ""))) return w;
    let best = null;
    for (const k of KEYWORDS) {
      const allowed = k.length >= 7 ? 2 : k.length >= 5 ? 1 : 0;
      const dist = Math.min(editDistance(low, k), editDistance(low, k + "s"));
      if (dist <= allowed && (!best || dist < best.dist)) best = { k, dist };
    }
    if (!best) return w;
    why.push({ filter: `typo, read as "${best.k}"`, words: low });
    return best.k;
  });

  const st = scanner(` ${fixed} `);

  const budget = take(st, new RegExp(`\\b(?:under|below|less than|max(?:imum)?|up to|cheaper than|budget(?: of)?)\\s*(?:(${CUR})\\s?)?(${NUM})\\s?(?:(${CUR})(?![\\p{L}]))?`, "u"), (m) => {
    const cur = m[1] || m[3] || "usd";
    return { value: Number(m[2].replace(/,/g, "")), usd: isUsd(cur) };
  });
  for (const b of budget) {
    if (b.usd) {
      filters.maxPriceUsd = b.value;
      why.push({ filter: `price from at most ${b.value} USD`, words: b.text });
    } else {
      (filters.unknown ||= []).push(b.text);
      why.push({ filter: "currency not on record", words: b.text, note: "These pages showed USD to a visitor in Lagos. Other currencies are not in the catalogue." });
    }
  }
  if (take(st, /\bfree\b/).length) { filters.maxPriceUsd = 0; why.push({ filter: "price from at most 0 USD", words: "free" }); }
  const otherCur = take(st, OTHER_CUR_RE);
  if (otherCur.length) {
    (filters.unknown ||= []).push(...otherCur.map((c) => c.text));
    if (!why.some((w) => w.note)) why.push({ filter: "currency not on record", words: otherCur[0].text, note: "These pages showed USD to a visitor in Lagos. Other currencies are not in the catalogue." });
  }

  const cheap = take(st, /\b(cheap(?:est|er)?|affordable|inexpensive|lowest price|budget)\b/);
  if (cheap.length) { filters.sort = "price"; why.push({ filter: "lowest price first", words: cheap[0].text }); }

  const dates = takeDates(st, today).filter((d) => d.from);
  const firm = dates.filter((d) => d.mode !== "weekday");
  const use = firm.length ? firm : dates;
  if (use.length) {
    filters.from = use.map((d) => d.from).sort()[0];
    filters.to = use.map((d) => d.to).sort().at(-1);
    const span = filters.from === filters.to ? `on ${filters.from}` : `${filters.from} to ${filters.to}`;
    why.push({ filter: use[0].label ? `${span} (${use[0].label})` : span, words: use.map((d) => d.text).join(", ") });
  }

  const venues = takeVenues(st);
  if (venues.length) { filters.venue = venues[0].venue; why.push({ filter: `venue: ${venues[0].venue}`, words: venues[0].text }); }

  const named = takeEvents(st, { loose: true });
  if (named.length) {
    filters.eventId = named[0].event.id;
    why.push({ filter: `event: ${named[0].event.name}`, words: named[0].text });
  }

  for (const [cat, words] of Object.entries(CATEGORY_WORDS)) {
    const hits = words.flatMap((w) => take(st, new RegExp(`(?<![\\p{L}])${escRe(w)}(?:s|es)?(?![\\p{L}])`, "u")));
    if (hits.length && !filters.category) {
      filters.category = cat;
      why.push({ filter: `category: ${cat}`, words: hits[0].text });
    }
  }

  if (/sold out|available|still on|tickets left/.test(st.low)) filters.includeSoldOut = true;
  if (filters.eventId) filters.includeSoldOut = true;

  const rest = (masked(st).match(/[\p{L}\d][\p{L}\d'.-]*/gu) || []).map((w) => w.replace(/[.'-]+$/, "")).filter((w) => w && !COMMON.has(w) && !COMMON.has(w.replace(/'s$/, "")));
  if (rest.length) {
    (filters.unknown ||= []).push(...rest);
    why.push({ filter: "not in the nine pages", words: rest.join(" ") });
  }

  return { filters, why };
}

// ---------- searching ----------
export function searchEvents({ eventId, category, venue, from, to, maxPriceUsd, includeSoldOut = false, sort = "date", unknown = [] } = {}) {
  if (unknown && unknown.length) return { results: [], skipped: [], unknown, captured: CAPTURED };
  const skipped = [];
  const results = EVENTS.filter((e) => {
    if (eventId && e.id !== eventId) return false;
    if (category && !e.category.includes(category)) return false;
    if (venue && e.venue !== venue) return false;
    if (from && e.to < from) return false;
    if (to && e.from > to) return false;
    if (e.status === "sold out" && !includeSoldOut) {
      skipped.push({ id: e.id, name: e.name, reason: "Sold out on its page" });
      return false;
    }
    if (maxPriceUsd != null) {
      if (e.priceFromUsd == null) return false;
      if (e.priceFromUsd > maxPriceUsd) return false;
    }
    return true;
  }).sort((a, b) => {
    if (sort === "price") {
      const pa = a.priceFromUsd ?? Infinity, pb = b.priceFromUsd ?? Infinity;
      if (pa !== pb) return pa - pb;
    }
    return a.from < b.from ? -1 : a.from > b.from ? 1 : 0;
  });
  return { results: results.map(publicView), skipped, captured: CAPTURED };
}

export function getEvent(id) {
  const e = EVENTS.find((x) => x.id === String(id));
  return e ? publicView(e) : null;
}

function publicView(e) {
  const saidFrom = Object.fromEntries(Object.entries(e.said).filter(([, v]) => v).map(([k, v]) => [k, sourceOf(v)]));
  return {
    id: e.id, name: e.name, url: e.url, venue: e.venue, from: e.from, to: e.to, start: e.start,
    priceFromUsd: e.priceFromUsd, status: e.status, labels: e.labels, category: e.category, said: e.said, saidFrom,
  };
}

// ---------- checking a drafted answer ----------
// Fails closed. In each sentence, every number, price, currency, date and time must match the
// stored facts of the event it is about. Anything it cannot match is blocked, and so is a name
// that is not in the nine pages, or buying talk for a sold-out show.
export function checkAnswer(draft, today = CAPTURED.today) {
  const sentences = norm(draft).split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  let previous = [];
  const verdicts = sentences.map((s) => {
    const v = checkSentence(s, today, previous);
    if (v.about.length) previous = v.about;
    return v;
  });
  const out = verdicts.map(({ about, ...v }) => v);
  const blocked = out.filter((v) => v.status === "blocked").length;
  return { total: out.length, passed: out.length - blocked, blocked, verdicts: out };
}

const receipt = (text) => ({ source: sourceOf(text), text });

function checkSentence(sentence, today, previous) {
  const st = scanner(sentence);
  const mentions = takeEvents(st);
  const venues = takeVenues(st);
  const prices = takePrices(st);
  const dates = takeDates(st, today);
  const times = takeTimes(st);
  const currencies = take(st, OTHER_CUR_RE);
  const notSoldOut = take(st, /\b(?:not|isn't|is not|no longer|never)\s+(?:yet\s+)?sold[\s-]out\b/);
  const soldOut = take(st, /\bsold[\s-]out\b/);
  const buying = take(st, /\b(buy|buying|book|booking|purchase|grab|reserve|secure|order|on sale|available|tickets? (?:left|remaining)|seats? (?:left|remaining)|still (?:has|have|got) tickets|get (?:your |the |some )?tickets?)\b/);
  const rest = masked(st);
  const restOrig = masked(st, "orig");

  const problems = [];
  const receipts = [];

  // Capitalised words that are not ordinary words and not a name in the data.
  const unknownNames = [];
  let run = [];
  for (const m of restOrig.matchAll(/[\p{L}][\p{L}'.-]*|[^\s\p{L}]+/gu)) {
    const w = m[0].replace(/[.'-]+$/, "");
    const word = /\p{L}/u.test(w);
    const unknown = word && /^\p{Lu}/u.test(w) && !COMMON.has(w.toLowerCase()) && !COMMON.has(w.toLowerCase().replace(/'s$/, ""));
    if (unknown) run.push(w.replace(/'s$/, ""));
    else if (run.length) { unknownNames.push(run.join(" ")); run = []; }
  }
  if (run.length) unknownNames.push(run.join(" "));
  for (const n of unknownNames) problems.push(`Names "${n}", which is not in the nine pages.`);

  for (const m of rest.matchAll(/\d[\d,.:/]*/g)) problems.push(`${sentence.slice(m.index, m.index + m[0].length).replace(/[.,:]+$/, "")}: a number it cannot match to the event's page.`);
  for (const c of currencies) problems.push(`${c.text}: the pages showed USD only.`);

  // Clauses, so "A is on X, and B is on Y" checks each fact against its own event.
  const cuts = [0, ...[...rest.matchAll(/,\s|;\s|\s(?:and|but|while|whereas|plus|then)\s|\s[-–]\s/g)].map((m) => m.index), Infinity];
  const clauseOf = (i) => cuts.findIndex((c, k) => i >= c && i < cuts[k + 1]);
  const backRef = !mentions.length && previous.length ? BACK_REF.test(sentence) : false;
  const resolve = (pos) => {
    const c = clauseOf(pos);
    const same = mentions.filter((x) => clauseOf(x.index) === c);
    if (same.length) return [same.reduce((a, b) => (Math.abs(b.index - pos) < Math.abs(a.index - pos) ? b : a)).event];
    const earlier = mentions.filter((x) => clauseOf(x.index) < c);
    if (earlier.length) return [earlier.at(-1).event];
    if (mentions.length) return [mentions[0].event];
    if (backRef) return previous;
    return [];
  };
  const about = new Set(mentions.map((m) => m.event));

  const forEvent = (item, check) => {
    const evs = resolve(item.index);
    if (!evs.length) { problems.push(`${item.text}: names no event in the nine pages, so there is nothing to check it against.`); return; }
    if (evs.length > 1) { problems.push(`${item.text}: could be about more than one event.`); return; }
    about.add(evs[0]);
    check(evs[0]);
  };

  for (const p of prices) forEvent(p, (e) => {
    if (!p.usd) problems.push(`${p.text}: the page showed USD, not ${p.currency.toUpperCase()}.`);
    else if (e.priceFromUsd == null) problems.push(`${p.text}: the page shows "${e.said.status}", with no price.`);
    else if (Math.abs(p.value - e.priceFromUsd) > 0.004) problems.push(`${p.text}: the page says ${e.priceFromUsd.toFixed(2)} USD.`);
    else receipts.push(receipt(e.said.price));
  });
  for (const d of dates) forEvent(d, (e) => {
    if (d.mode === "ambiguous") problems.push(`${d.text}: reads as two different dates. Write the month in words.`);
    else if (d.mode === "invalid") problems.push(`${d.text}: not a real date.`);
    else if (!dateFits(d, e)) problems.push(`${d.text}: the page says "${e.said.date}".`);
    else receipts.push(receipt(e.said.date));
  });
  for (const t of times) forEvent(t, (e) => {
    if (!e.start) problems.push(`${t.text}: the page gives no start time.`);
    else if (!t.values.includes(e.start)) problems.push(`${t.text}: the page says "${e.said.start}".`);
    else receipts.push(receipt(e.said.start));
  });
  for (const v of venues) {
    const evs = resolve(v.index);
    if (evs.length !== 1) continue; // a venue on its own claims nothing
    if (evs[0].venue !== v.venue) problems.push(`${v.text}: the page says "${evs[0].said.venue}".`);
    else receipts.push(receipt(evs[0].said.venue));
  }

  // Status. Buying talk with no event named is read against the event just before it.
  const statusEvents = (item) => {
    const evs = resolve(item.index);
    return evs.length ? evs : previous;
  };
  const affirmsSoldOut = soldOut.length > 0 && notSoldOut.length === 0;
  for (const b of buying) for (const e of statusEvents(b)) {
    if (e.status === "sold out" && !affirmsSoldOut) { problems.push(`"${b.text}": the page says "${e.said.status}".`); about.add(e); }
  }
  for (const n of notSoldOut) for (const e of statusEvents(n)) {
    if (e.status === "sold out") problems.push(`"${n.text}": the page says "${e.said.status}".`);
  }
  for (const s of soldOut) for (const e of resolve(s.index)) {
    if (e.status === "sold out") receipts.push(receipt(e.said.status));
    else problems.push(`"${s.text}": the page did not show it as sold out on 26 Nov.`);
  }

  const facts = prices.length + dates.length + times.length + venues.length;
  const result = { sentence, about: [...about] };
  const ids = [...about].map((e) => e.id);
  if (problems.length) return { ...result, status: "blocked", event: ids[0], events: ids, reason: problems.join(" "), receipts: [] };
  const uniq = [...new Map(receipts.map((r) => [r.text, r])).values()];
  return {
    ...result, status: "pass", event: ids[0], events: ids, receipts: uniq,
    reason: facts ? "Every number, date and time matches the page." : ids.length ? "Names an event; nothing else to check." : "No event, number or date to check.",
  };
}

export { EVENTS, CAPTURED };
