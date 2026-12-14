// What the shop sells. Read by the order page and by the server (api/), so a price lives in one place.
// Prices are US dollars in cents, US shipping included (Ground Advantage is ~$6). Outside the US: a flat ABROAD
// per order (USPS First-Class International is $18-26 for one box, 12-13). The buyer pays any import tax on arrival,
// except where USPS makes us prepay it on the label (TAX_BASE): there it's on the bill.
export const ATOMIC = 1000;   // what the battery, its board and the red base add (Austin, 11-19)
export const ITEMS = {
  wedgie: { name: "wedgie", what: "Assembled: pico, screen, chip, and case, plus a USB cable (USB-C and USB-A). Plug it in and go.", cents: 6700 },
  kit: { name: "wedgie kit", what: "Every part and the case, a USB cable (USB-C and USB-A), and assembly instructions. You need a wire stripper, electrical tape, tweezers, and a stiff wire or pin.", cents: 5700 },
  // The atomic wedgie (wedgie.dev/atomic): a battery inside, the red base, a RESET button. ATOMIC more than the plain one.
  atomic: { name: "atomic wedgie", what: "Assembled, with a battery inside: air-gapped games with no cable (plug in to sign). Red base, RESET button, plus a USB cable (USB-C and USB-A) to charge it. US only for now.", cents: 6700 + ATOMIC },
  atomickit: { name: "atomic wedgie kit", what: "Every part, the battery and the red case, a USB cable (USB-C and USB-A), and assembly instructions. You need a wire stripper, electrical tape, tweezers, and a stiff wire or pin. US only for now.", cents: 5700 + ATOMIC },
} as const;
export type Item = keyof typeof ITEMS;
export const ITEM_KEYS = Object.keys(ITEMS) as Item[];
// The atomic wedgie is hidden (Austin, 11-20: the battery may charge too fast). false: no /atomic page, nothing on the
// front page, not on /order, the server refuses it, no link preview. Orders already made still show. Bring it back:
// set this true and put the docs back (CLAUDE.md, "The atomic wedgie").
export const ATOMIC_ON: boolean = false;
/** What the shop sells right now. ITEM_KEYS stays every kind: old orders and the stock count still need them. */
export const FOR_SALE = ITEM_KEYS.filter((k) => ATOMIC_ON || (k !== "atomic" && k !== "atomickit"));
export const NOT_FOR_SALE = "The atomic wedgie isn't for sale right now.";
/** "wedgies", "kits": for "Only 2 kits left." and the stock line. */
export const MANY: Record<Item, string> = { wedgie: "wedgies", kit: "kits", atomic: "atomic wedgies", atomickit: "atomic wedgie kits" };
/** Boxes in a cart, all kinds together. A cart from before a kind existed has no count for it: 0. */
export const boxes = (c: Partial<Record<Item, number>>) => ITEM_KEYS.reduce((t, k) => t + (c[k] || 0), 0);
// abroad: ships outside the US. true, or the country's TAX_BASE where the import tax is prepaid. Never the country itself.
export type Cart = Record<Item, number> & { abroad?: boolean | number };
export const MAX_EACH = 3, MAX_BOXES = 3;   // per order, every kind together (one person can't hold all the stock)
export const ABROAD = 2500;
// Since 12-2026 USPS refuses a label to these countries (error 160449) unless the import tax, the duty and its own fee
// are paid with it. Measured on the USPS test server, one box, 12-13: the extra is about TAX_PCT of the goods plus this
// much per country, in cents (Germany $28 on a $67 wedgie, the Netherlands $32, Denmark $64, Andorra $8).
// The list is USPS's own (faq.usps.com, "Customs Forms: The Basics", the countries with a red asterisk; 16 on 11-1-2026,
// and it grows). Luxembourg, Malta, Monaco, Portugal, Slovakia and Sweden aren't measured (the test server's quota ran
// out): their base is a measured country's with the same VAT rate. Redo: wedgie-shipping label.py --prepay, test server.
export const TAX_PCT = 23;
export const TAX_BASE: Record<string, number> = { AD: -700, DE: 1300, AT: 1500, FR: 1500, BE: 1700, NL: 1700, ES: 1700, EE: 1800, IT: 1800, FI: 2000, DK: 4900,
  LU: 1300, MT: 1300, MC: 1500, PT: 1800, SK: 1800, SE: 2000 };
// Over 150 euros of goods the EU's simple import scheme ends and the prepaid tax triples (three wedgies to Germany:
// $142). So a prepaid-tax order holds at most TAX_MAX of goods.
export const TAX_MAX = 15000;
export const TAX_MAX_NOTE = "Customs limit: up to $150 of wedgies per order to this country. Make two orders for more.";
/** What a cart to this country carries as `abroad`. */
export const abroadOf = (country: string): Cart["abroad"] => (country === "US" ? undefined : TAX_BASE[country] ?? true);
const taxed = (c: Partial<Cart>): c is { abroad: number } => typeof c.abroad === "number";
export const SHIPS = "Ships within a week.";
// A battery inside can go abroad, but the label must carry hazmat codes the label script doesn't send yet
// (wedgie-shipping label.py; USPS Pub 52, Packaging Instruction 9E), and some countries refuse batteries. Until then: US only.
export const US_ONLY: Item[] = ["atomic", "atomickit"];
export const US_ONLY_NOTE = "Atomic wedgies ship in the US only for now (there's a battery inside).";
/** Why this cart can't go abroad, or "". */
export const noAbroad = (c: Partial<Cart>) => (c.abroad && US_ONLY.some((k) => (c[k] || 0) > 0) ? US_ONLY_NOTE : "");
export const ABROAD_NOTE = "Outside the US: $25 shipping. You pay any import tax when it arrives.";
export const TAXED_NOTE = "$25 shipping, plus the import tax: your country wants it paid up front. Nothing to pay when it arrives.";
/** The line under the total. */
export const abroadNote = (c: Partial<Cart>) => (taxed(c) ? TAXED_NOTE : ABROAD_NOTE);

// The price follows demand: each box sold adds BUMP to the next one (every kind together: an atomic sale raises a plain wedgie too). That extra
// melts away evenly, all of it 24 hours after the last sale, so a quiet day is back at $67. Whole cents,
// rounded down. Open quotes count too (at their making), so six orders cost what one order of six does; a quote
// that runs out unpaid stops counting. `extra` comes from api/.
export const BUMP = 500, MELT = 24 * 3600_000;
export type Sale = { at: number; n: number };   // ms, boxes
export function extraAt(sales: Sale[], now: number) {
  let e = 0, t = 0;
  const melt = (dt: number) => Math.floor(e * Math.max(0, 1 - dt / MELT));
  for (const s of [...sales].sort((a, b) => a.at - b.at)) { e = melt(s.at - t) + BUMP * s.n; t = s.at; }
  return melt(now - t);
}
// The "ship" line: shipping, plus the prepaid import tax (`tax`, part of its cents) where there is one. One line, so
// everything that skips "ship" (the customs form in wedgie-shipping label.py) still sees only the goods.
export type Line = { item: Item | "ship"; qty: number; cents: number; tax?: number };
export const nameOf = (l: Pick<Line, "item" | "tax">) => l.item !== "ship" ? ITEMS[l.item].name : l.tax ? "Shipping and import tax outside the US" : "Shipping outside the US";
export function cartLines(c: Cart, extra: number): Line[] {
  const lines: Line[] = [];
  let x = extra;
  for (const k of ITEM_KEYS) for (let i = 0; i < (c[k] || 0); i++, x += BUMP) {
    const cents = ITEMS[k].cents + x, last = lines[lines.length - 1];
    if (last?.item === k && last.cents === cents) last.qty++; else lines.push({ item: k, qty: 1, cents });
  }
  if (taxed(c)) {
    const goods = lines.reduce((t, l) => t + l.qty * l.cents, 0), tax = Math.max(500, c.abroad + Math.ceil(goods * TAX_PCT / 100));
    lines.push({ item: "ship", qty: 1, cents: ABROAD + tax, tax });
  } else if (c.abroad) lines.push({ item: "ship", qty: 1, cents: ABROAD });
  return lines;
}
/** Why this cart is too much for a prepaid-tax country, or "". */
export const overTax = (c: Cart, extra: number) =>
  (taxed(c) && cartLines(c, extra).reduce((t, l) => t + (l.item === "ship" ? 0 : l.qty * l.cents), 0) > TAX_MAX ? TAX_MAX_NOTE : "");
export const cartCents = (c: Cart, extra: number) => cartLines(c, extra).reduce((t, l) => t + l.qty * l.cents, 0);
export function cartOk(c: unknown): c is Cart {
  const o = c as Record<string, unknown>;
  if (!o || typeof o !== "object") return false;
  const ns = ITEM_KEYS.map((k) => o[k] ?? 0);   // a page loaded before a kind existed doesn't send it
  if (o.abroad !== undefined && typeof o.abroad !== "boolean" && !Object.values(TAX_BASE).includes(o.abroad as number)) return false;
  return ns.every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= MAX_EACH) && ns.some((n) => (n as number) > 0)
    && ns.reduce((t: number, n) => t + (n as number), 0) <= MAX_BOXES;
}

// USDC (Circle's own, 6 decimals) on each chain the shop takes, all paid to the shop's Safe (the same address
// on every one: a chain goes here only once the Safe is deployed there). The server reads each chain through
// SHOP_RPC_<chainId>. secs: block time, to find a payment's blocks; confirm: blocks to wait (1 on the L2s: they
// don't reorg in practice, and a buyer watching the page shouldn't wait).
// A quote holds for QUOTE, USDC or card (a Stripe checkout lasts 30 minutes at least: the server ends it sooner).
// The shop's Safe goes by its ENS name on the pay page.
export const SHOP_ENS = { name: "wedgie.eth", address: "0xf5d3C7F2fACeAAc12A75d66e3BE4365A21d0d43C" };
export const QUOTE = 10 * 60_000;
export const PAY_CHAINS: Record<number, { name: string; usdc: string; scan: string; confirm: number; secs: number }> = {
  8453: { name: "Base", usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", scan: "https://basescan.org", confirm: 1, secs: 2 },
  1: { name: "Ethereum", usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48", scan: "https://etherscan.io", confirm: 2, secs: 12 },
  42161: { name: "Arbitrum", usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831", scan: "https://arbiscan.io", confirm: 1, secs: 0.25 },
  10: { name: "Optimism", usdc: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85", scan: "https://optimistic.etherscan.io", confirm: 1, secs: 2 },
};

// What the buyer types, sealed in their browser (seal.ts) before it leaves it.
// country: ISO code; outside the US, state and zip are whatever the buyer types (province, postal code), plus a phone.
export type ShipTo = { name: string; line1: string; line2: string; city: string; state: string; zip: string; country: string; phone: string; email: string };
export const STATES = "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR VI GU AS MP AA AE AP".split(" ");

// Where we ship outside the US (ISO codes; the page shows each in the buyer's language). Left out: US embargoes and
// export bans on electronics (Cuba, Iran, North Korea, Syria, Russia, Belarus) and places USPS doesn't take mail.
export const COUNTRIES = ("AD AE AG AI AL AM AO AR AT AU AW AZ BA BB BD BE BF BG BH BJ BM BN BO BR BS BT BW BZ CA CH CI CL CM CN CO CR CV CW CY CZ "
  + "DE DJ DK DM DO DZ EC EE EG ES ET FI FJ FO FR GA GB GD GE GH GI GL GM GN GR GT GY HK HN HR HU ID IE IL IN IS IT JM JO JP KE KG KH KN KR KW KY KZ "
  + "LA LB LC LI LK LS LT LU LV MA MC MD ME MG MK MN MO MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NZ OM PA PE PF PG PH PK PL PT PY QA RO RS RW "
  + "SA SC SE SG SI SK SL SM SN SR SV SZ TC TG TH TJ TN TO TR TT TW TZ UA UG UY UZ VC VG VN WS ZA ZM").split(" ");
