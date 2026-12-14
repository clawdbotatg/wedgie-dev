// wedgie.dev/order: buy wedgies. /order/<id>: one order's status (paid, shipped, tracking). /orders: every order
// this browser made (the header's Orders button, main.ts, shows once there is one). /claim: a free wedgie for CV
// burned on larv.ai (api/_cv.ts), one per wallet.
// The address is sealed in this browser before it's sent (shop/seal.ts): our server, Stripe and the chain
// never see it. Card = Stripe Checkout (payment only). USDC = a transfer on Base (a QR code for any phone
// wallet, or this browser's wallet) for an amount whose last digits (under a cent) name the order; the server
// finds it on chain. A quote holds 10 minutes, with a countdown; then it's expired, and Refresh price
// quotes it again at today's price.
// An order's token (its proof you made it) stays in this browser and in the link we show; the server keeps
// only its hash. api/order.ts is the other side.
import { ITEMS, ITEM_KEYS, FOR_SALE, boxes, noAbroad, overTax, abroadOf, abroadNote, MAX_EACH, MAX_BOXES, SHIPS, STATES, COUNTRIES, PAY_CHAINS, SHOP_ENS, cartLines, cartCents, nameOf, type Cart, type Item, type ShipTo } from "../shop/catalog";
import { addressQr } from "../safe/qr";
import { WHY, STAR, wire } from "../shop/why";
import { seal, SEAL_KEY } from "../shop/seal";
import { askedHere, notJoined } from "../shop/signin";
import { transferData } from "../safe/eth";
import { count, errKey } from "../shop/count";
import { STEPS, sprite } from "../shop/steps";
import { askYes } from "../ui/askyes";
import { address, watch } from "../safe/address";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const usd = (cents: number) => "$" + (cents / 100).toFixed(cents % 100 ? 2 : 0);
const clock = (ms: number) => { const t = Math.ceil(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
const usdc = (u: string) => { const n = BigInt(u); return `${n / 1_000_000n}.${(n % 1_000_000n).toString().padStart(6, "0").replace(/0{1,4}$/, "")}`; };   // 20.00, 60.487806
const place = (c: string) => { try { return new Intl.DisplayNames(undefined, { type: "region" }).of(c) || c; } catch { return c; } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const msgOf = (e: any) => e?.message || String(e);
const eth = () => (window as any).ethereum;

// This browser's orders: id -> token, when it was made, and a USDC payment's transaction hash until it's checked.
const MEM = "wedgie-orders";
type Mem = Record<string, { token: string; at?: number; tx?: string }>;
export const mem = (): Mem => { try { return JSON.parse(localStorage.getItem(MEM) || "{}"); } catch { return {}; } };
const remember = (id: string, v: Partial<Mem[string]>) => { const m = mem(); m[id] = { ...m[id], ...v } as Mem[string]; localStorage.setItem(MEM, JSON.stringify(m)); };

const login = (body: unknown) => api(body, "/api/login");
async function api(body?: unknown, url = "/api/order") {
  const res = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  const r = await res.json().catch(() => ({ error: `The shop didn't answer (${res.status}).` }));
  if (!res.ok) throw new Error(r.error || `The shop didn't answer (${res.status}).`);
  return r;
}

export function order(main: HTMLElement) {
  const path = location.pathname.replace(/\/+$/, "");
  const id = /^\/order\/([0-9a-f]{12})$/.exec(path)?.[1], all = path === "/orders", signin = path === "/signin", cv = path === "/claim";
  main.innerHTML = `
  <section class="test-page safe-page order-page${signin ? " signin-page" : ""}">
    <h1>${signin ? "Sign in" : all ? "Your orders" : id ? "Your order" : cv ? "Claim a wedgie" : "Order"}</h1>
    <div id="o-body" class="order-stack"></div>
    <p class="safe-msg" id="o-msg" hidden></p>
  </section>`;
  const body = main.querySelector<HTMLElement>("#o-body")!;
  const msgEl = main.querySelector<HTMLElement>("#o-msg")!;
  const say = (s: string, bad = false) => { msgEl.hidden = !s; msgEl.innerHTML = bad ? `<b class="bad">${esc(s)}</b>` : esc(s); if (bad && !signin && !all) count(errKey(s)); };
  if (signin) signIn(body, say); else if (all) list(body, say); else if (id) status(id, body, say); else if (cv) claim(body, say); else form(body, say);
}

// ---- signed in (api/login.ts): a session good till `until`, and the last email used here (fills the box in) ----
const SESSION = "wedgie-session", LAST = "wedgie-email";
const ASKED = "wedgie-asked";      // {email, at}: the sign-in link this browser asked for (shop/signin.ts)
const asked = () => { try { return JSON.parse(localStorage.getItem(ASKED) || "null"); } catch { return null; } };
/** ok: this browser's orders may join the signed-in email (it asked for the link, or its person clicked Add). */
export const session = (): { token: string; until: number; ok?: boolean } | null => {
  try { const v = JSON.parse(localStorage.getItem(SESSION) || "null"); return v?.until > Date.now() ? v : null; } catch { return null; }
};
const lastEmail = () => { try { return localStorage.getItem(LAST) || ""; } catch { return ""; } };
type Got = { id: string; token: string; at: number };
const keep = (orders: Got[]) => orders.forEach((o) => remember(o.id, { token: o.token, at: o.at }));

// /signin: your email, then "check your email". The link in it opens /signin#<token> (often another tab): that tab
// signs in, and this one sees the session land in localStorage and follows. Only in the same browser, on purpose:
// a link opened anywhere else can't sign in a tab that someone else is holding open.
function signIn(box: HTMLElement, say: (s: string, bad?: boolean) => void) {
  const link = location.hash.slice(1);
  if (/^[0-9a-f]{32}$/.test(link)) {
    history.replaceState(null, "", "/signin");
    box.innerHTML = `<div class="safe-box recess"><p class="fine">Signing in.</p></div>`;
    login({ link }).then((r) => {
      keep(r.orders);
      localStorage.setItem(LAST, r.email);
      localStorage.setItem(SESSION, JSON.stringify({ token: r.session, until: r.until, ok: askedHere(asked(), r.email, Date.now()) }));
      localStorage.removeItem(ASKED);
      location.replace("/orders");
    }, (e) => { say(msgOf(e), true); ask(); });
    return;
  }
  if (session()) return location.replace("/orders");
  ask();

  function ask() {
    box.innerHTML = `<div class="safe-box recess"><form class="order-fields" id="o-find">
        <label class="wide">Email <input name="email" type="email" autocomplete="email" maxlength="100" required value="${esc(lastEmail())}"></label></form>
      <button class="btn btn-green" id="o-go">Email me a link</button></div>
      <p class="fine signin-note">No password. We email you a link.</p>`;
    const f = box.querySelector<HTMLFormElement>("#o-find")!, go = box.querySelector<HTMLButtonElement>("#o-go")!;
    const email = f.querySelector<HTMLInputElement>("[name=email]")!;
    if (!email.value) email.focus();
    const send = async () => {
      const e = email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return say("Fill in your email.", true);
      go.disabled = true;
      try {
        await login({ email: e });
        localStorage.setItem(LAST, e);
        localStorage.setItem(ASKED, JSON.stringify({ email: e, at: Date.now() }));
        say("");
        sent(e);
      } catch (err) { say(msgOf(err), true); go.disabled = false; }
    };
    go.onclick = send;
    f.onsubmit = (e) => { e.preventDefault(); send(); };
  }
  function sent(e: string) {
    box.innerHTML = `<div class="safe-box recess order-sent"><p class="signin-mail" aria-hidden="true">✉️</p>
      <h2>Check your email</h2><p class="signin-to">${esc(e)}</p>
      <p>Tap the link in it. This page signs in by itself.</p>
      <p class="fine">Nothing there? Check spam.</p></div>
      <p><button class="btn btn-sm" id="o-again">Use a different email</button></p>`;
    box.querySelector<HTMLButtonElement>("#o-again")!.onclick = () => { clearInterval(t); ask(); };
    const t = setInterval(() => { if (session()) { clearInterval(t); location.replace("/orders"); } }, 1000);
    addEventListener("storage", (ev) => { if (ev.key === SESSION && session()) location.replace("/orders"); });
  }
}

// /orders: every order this browser knows, newest first; signed in, every order on your email too, and Sign out.
const STATUS: Record<string, string> = { new: "Not paid", expired: "Time ran out", paid: "Paid", shipped: "Shipped", canceled: "Canceled" };
async function list(box: HTMLElement, say: (s: string, bad?: boolean) => void) {
  const s = session();
  let loose = 0;        // orders here that aren't on the signed-in email, and nobody said they should be
  if (s) {
    // this browser's orders join the email only if it asked for the link, or after a click (a link someone sent
    // you signed you in as them and took your orders: shop/signin.ts)
    const claim = s.ok === true ? Object.entries(mem()).map(([id, o]) => ({ id, token: o.token })) : [];
    try {
      const r = await login({ session: s.token, claim });
      if (s.ok !== true) loose = notJoined(Object.keys(mem()), r.orders).length;
      keep(r.orders); localStorage.setItem(LAST, r.email);
    }
    catch (e) { if (/Signed out/.test(msgOf(e))) { localStorage.removeItem(SESSION); return location.reload(); } say(msgOf(e), true); }
  }
  const yours = Object.entries(mem()).sort((a, b) => (b[1].at || 0) - (a[1].at || 0));
  if (!s && !yours.length) return location.replace("/signin");
  box.innerHTML = (s && lastEmail() ? `<p class="fine orders-who">Signed in as <b>${esc(lastEmail())}</b></p>` : "")
    + (s && loose ? `<div class="safe-box recess" id="o-join"><p>${loose === 1 ? "An order" : `${loose} orders`} on this device ${loose === 1 ? "isn't" : "aren't"} on <b>${esc(lastEmail())}</b>.</p>
      <p><button class="btn btn-green" id="o-add">Add to ${esc(lastEmail())}</button> <button class="btn btn-sm" id="o-notme">Not my email</button></p></div>` : "")
    + (yours.length ? "" : `<div class="safe-box recess"><p>No orders yet.</p><p><a class="btn btn-green" href="/order">Order a wedgie</a></p></div>`)
    + yours.map(([i]) => `<a class="safe-box recess orders-row" href="/order/${esc(i)}" data-id="${esc(i)}">
    <span><b>Order ${esc(i)}</b><br><span class="fine o-what">&nbsp;</span></span><b class="o-st"></b></a>`).join("")
    + (s ? `<p><button class="btn btn-sm btn-red" id="o-out">Sign out</button></p>`
      : `<div class="safe-box recess"><p>Sign in to see orders from other devices.</p><p><a class="btn btn-green" href="/signin">Sign in</a></p></div>`);
  const add = box.querySelector<HTMLButtonElement>("#o-add"), notme = box.querySelector<HTMLButtonElement>("#o-notme");
  if (add) add.onclick = () => { localStorage.setItem(SESSION, JSON.stringify({ ...s!, ok: true })); location.reload(); };
  if (notme) notme.onclick = async () => {        // out of that email; this device keeps its own orders
    notme.disabled = true;
    await login({ signout: s!.token }).catch(() => {});
    localStorage.removeItem(SESSION);
    location.reload();
  };
  const out = box.querySelector<HTMLButtonElement>("#o-out");
  if (out) out.onclick = async () => {
    out.disabled = true;
    await login({ signout: s!.token }).catch(() => {});
    [SESSION, MEM].forEach((k) => localStorage.removeItem(k));     // no session, no order links; the email stays to fill in Sign in
    location.replace("/");
  };
  yours.forEach(([i, o]) => api({ id: i, token: o.token }).then((v: View) => {
    const row = box.querySelector<HTMLElement>(`[data-id="${i}"]`)!;
    const items = v.lines ? v.lines.map((l) => `${l.qty} × ${nameOf(l)}`).join(", ") : "";
    row.querySelector(".o-what")!.textContent = `${items} · ${usd(v.cents)}${o.at ? " · " + new Date(o.at).toLocaleDateString() : ""}`;
    row.querySelector(".o-st")!.textContent = v.delivered_at ? "Delivered" : v.moving_at ? "On the way" : STATUS[v.status] || v.status;
    row.classList.add("st-" + v.status);
  }, (e) => { box.querySelector(`[data-id="${i}"] .o-st`)!.textContent = msgOf(e); }));
}

// ---- the address: sealed in this browser (shop/seal.ts). /order and /claim ----
const shipHtml = (pay = "the card processor and the blockchain") => `
    <div class="safe-box recess" id="o-ship">
      <h2>Ship to</h2>
      <p class="fine">Your address is locked right here in your browser with a key only our shipping computer has.
        Our server, ${pay} never see it, and we delete it once the box is delivered.</p>
      <form class="order-fields" id="o-addr" autocomplete="on">
        <label class="wide">Country <select name="country" autocomplete="shipping country"><option value="US">United States</option>${COUNTRIES.map((c) => [c, place(c)]).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => `<option value="${c}">${esc(n)}</option>`).join("")}</select></label>
        <label class="wide">Name <input name="name" autocomplete="shipping name" maxlength="80"></label>
        <label class="wide">Address <input name="line1" autocomplete="shipping address-line1" maxlength="100"></label>
        <label class="wide">Apt, suite <span class="fine">(optional)</span> <input name="line2" autocomplete="shipping address-line2" maxlength="100"></label>
        <label>City <input name="city" autocomplete="shipping address-level2" maxlength="60"></label>
        <label class="us">State <select name="state" autocomplete="shipping address-level1"><option value=""></option>${STATES.map((s) => `<option>${s}</option>`).join("")}</select></label>
        <label class="us">ZIP <input name="zip" autocomplete="shipping postal-code" inputmode="numeric" maxlength="10"></label>
        <label class="abroad" hidden>State, province <span class="fine">(if any)</span> <input name="region" autocomplete="shipping address-level1" maxlength="60"></label>
        <label class="abroad" hidden>Postal code <input name="postal" autocomplete="shipping postal-code" maxlength="12"></label>
        <label class="wide abroad" hidden>Phone <span class="fine">(for customs and the courier)</span> <input name="phone" type="tel" autocomplete="tel" maxlength="30"></label>
        <label class="wide">Email <span class="fine">${session() ? "(signed in)" : "(for the tracking number; never shared)"}</span> <input name="email" type="email" autocomplete="email" maxlength="100" value="${esc(lastEmail())}"${session() && lastEmail() ? " readonly" : ""}></label>
      </form>
    </div>`;

function shipForm(box: HTMLElement, say: (s: string, bad?: boolean) => void, onWhere: (abroad: Cart["abroad"]) => void) {
  // A real <form> (never submitted) is what makes browsers offer to fill in the saved address.
  const addr = box.querySelector<HTMLFormElement>("#o-addr")!;
  addr.onsubmit = (e) => e.preventDefault();
  addr.addEventListener("input", () => count("form"));
  // Outside the US: province and postal code instead of state and ZIP, and a phone.
  const country = addr.querySelector<HTMLSelectElement>("[name=country]")!;
  const where = () => {
    const abroad = country.value !== "US";
    addr.querySelectorAll<HTMLElement>(".us").forEach((e) => (e.hidden = abroad));
    addr.querySelectorAll<HTMLElement>(".abroad").forEach((e) => (e.hidden = !abroad));
    onWhere(abroadOf(country.value));
  };
  country.addEventListener("change", where);
  where();
  const shipTo = (): ShipTo | null => {
    const v = (n: string) => (addr.querySelector<HTMLInputElement>(`[name=${n}]`)!.value || "").trim();   // addr: the price alert has an email box too
    const c = country.value, us = c === "US";
    const s: ShipTo = { name: v("name"), line1: v("line1"), line2: v("line2"), city: v("city"), state: v(us ? "state" : "region"), zip: v(us ? "zip" : "postal"),
      country: c, phone: us ? "" : v("phone"), email: v("email") };
    const bad = !s.name ? "your name" : !s.line1 ? "your street address" : !s.city ? "your city"
      : us && !STATES.includes(s.state) ? "your state" : us && !/^\d{5}(-\d{4})?$/.test(s.zip) ? "a 5-digit ZIP"
      : !us && !/\d{6,}/.test(s.phone.replace(/\D/g, "")) ? "your phone" : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.email) ? "your email" : "";
    if (bad) { say(`Fill in ${bad}.`, true); return null; }
    return s;
  };
  return { shipTo };
}

// ---- a new order ----
function form(box: HTMLElement, say: (s: string, bad?: boolean) => void) {
  const q = new URLSearchParams(location.search);
  const cart: Cart = { wedgie: 0, kit: 0, atomic: 0, atomickit: 0 };
  const want = q.get("item") as Item;      // /order?item=kit | atomic | atomickit
  cart[FOR_SALE.includes(want) ? want : "wedgie"] = 1;
  count("view");
  box.innerHTML = `
    <div class="safe-box recess" id="o-cart">
      ${FOR_SALE.map((k) => `
        <div class="order-line" data-item="${k}">
          <div><b>${esc(ITEMS[k].name)}</b> <span class="fine price"></span><br><span class="fine">${esc(ITEMS[k].what)}</span><br><b class="fine stock"></b></div>
          <div class="qty"><button class="btn btn-sm" data-d="-1" aria-label="fewer">−</button><b class="n"></b><button class="btn btn-sm" data-d="1" aria-label="more">+</button></div>
        </div>`).join("")}
      <p class="order-total"><b id="o-total"></b> <span class="fine">shipped. ${esc(SHIPS)}</span></p>
      <p class="fine" id="o-abroad"></p>
      <p class="fine" id="o-lines" hidden></p>
      ${WHY}
    </div>
    ${shipHtml()}
    <div class="safe-box recess" id="o-pay">
      <h2>Pay</h2>
      <p class="row"><button class="btn" id="o-card" disabled>Pay by card</button></p>
      <p class="row"><button class="btn btn-green" id="o-usdc" disabled>Pay in USDC</button>
        on <select id="o-chain">${Object.entries(PAY_CHAINS).map(([c, x]) => `<option value="${c}"${c === "8453" ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></p>
      <p class="fine" id="o-open">Checking the shop.</p>
      <p class="fine">Paying means you agree to the <a href="/terms" target="_blank">Terms of Sale</a>. Sold by BuidlGuidl DAO LLC.</p>
    </div>
    <p class="fine"><a href="/signin">Ordered before? Sign in</a></p>`;

  let extra = 0;     // cents over list right now (catalog.ts); the server works it out again at checkout
  let left: Record<Item, number> | null = null;     // in stock, each (api/_shop.ts stockLeft); the server checks again too
  const paint = () => {
    box.querySelectorAll<HTMLElement>(".order-line").forEach((l) => {
      const k = l.dataset.item as Item;
      l.querySelector(".n")!.textContent = String(cart[k]);
      l.querySelector(".stock")!.textContent = left == null ? "" : left[k] ? `${left[k]} in stock` : "Sold out";
      l.querySelector(".price")!.innerHTML = usd(ITEMS[k].cents) + (extra ? ` <span class="surge why-open">+${usd(extra)} surge</span>` : "") + STAR;
    });
    wire(box, extra > 0);
    box.querySelector("#o-total")!.textContent = usd(cartCents(cart, extra));
    const lines = cartLines(cart, extra), el = box.querySelector<HTMLElement>("#o-lines")!;
    box.querySelector("#o-abroad")!.textContent = abroadNote(cart);
    el.hidden = lines.length < 2;
    el.textContent = lines.map((x) => `${x.qty} × ${nameOf(x)} at ${usd(x.cents)}`).join(" + ");
  };
  box.querySelectorAll<HTMLElement>(".order-line").forEach((l) => l.querySelectorAll<HTMLButtonElement>("button").forEach((b) => (b.onclick = () => {
    const k = l.dataset.item as Item, d = Number(b.dataset.d);
    if (d > 0 && left != null && cart[k] >= left[k]) return say(left[k] ? `Only ${left[k]} in stock.` : "Sold out.", true);
    if (d > 0 && boxes(cart) >= MAX_BOXES) return say(`Up to ${MAX_BOXES} per order.`, true);
    cart[k] = Math.max(0, Math.min(MAX_EACH, cart[k] + d));
    count("cart");
    say("");
    paint();
  })));
  paint();

  const { shipTo: addrOf } = shipForm(box, say, (abroad) => { if (abroad) cart.abroad = abroad; else delete cart.abroad; paint(); });
  const card = box.querySelector<HTMLButtonElement>("#o-card")!, crypto = box.querySelector<HTMLButtonElement>("#o-usdc")!;
  const openEl = box.querySelector<HTMLElement>("#o-open")!;
  let shop: { card: boolean; usdc: boolean } = { card: false, usdc: false };
  api().then((r) => {
    const l = left = Object.fromEntries(ITEM_KEYS.map((k) => [k, FOR_SALE.includes(k) ? r.left?.[k] || 0 : 0])) as Record<Item, number>;
    for (const k of ITEM_KEYS) cart[k] = Math.min(cart[k], l[k]);   // sold out: not in the cart
    const first = ITEM_KEYS.find((k) => l[k]);                      // what they came for is gone: the first kind there is
    if (!boxes(cart) && first) cart[first] = 1;
    shop = SEAL_KEY && first ? r : { card: false, usdc: false }; extra = r.extra || 0;
    paint();
    box.querySelectorAll<HTMLOptionElement>("#o-chain option").forEach((o) => { if (!r.chains?.includes(Number(o.value))) o.remove(); });   // only chains the server can read
  }, () => {}).finally(() => {
    card.disabled = !shop.card; crypto.disabled = !shop.usdc;
    openEl.textContent = shop.card || shop.usdc ? "" : left && !boxes(left) ? "Sold out." : "Checkout opens soon.";
    openEl.hidden = !openEl.textContent;
  });

  const shipTo = (): ShipTo | null => {
    const s = addrOf();
    if (s && !cartCents(cart, extra)) { say("Pick at least one.", true); return null; }
    if (s && noAbroad(cart)) { say(noAbroad(cart), true); return null; }
    if (s && overTax(cart, extra)) { say(overTax(cart, extra), true); return null; }
    return s;
  };
  const go = async (pay: "card" | "usdc", b: HTMLButtonElement) => {
    count("tap-" + pay);
    const s = shipTo();
    if (!s) return;
    b.disabled = true;
    try {
      say("Locking your address.");
      const sealed = await seal({ ...s, cart });
      say(pay === "card" ? "Opening checkout." : "Making your order.");
      const r = await api({ cart, sealed, email: s.email, pay, chain: Number(box.querySelector<HTMLSelectElement>("#o-chain")!.value) });
      remember(r.id, { token: r.token, at: Date.now() });
      localStorage.setItem(LAST, s.email);
      count("made-" + pay);
      location.href = r.url || `/order/${r.id}`;
    } catch (e) { say(msgOf(e), true); b.disabled = false; }
  };
  card.onclick = () => go("card", card);
  crypto.onclick = () => go("usdc", crypto);
}

// ---- /claim: burn CV (clawdviction, larv.ai) for one wedgie, one per wallet (api/_cv.ts). The wallet signs larv.ai's
// fixed message; the signature goes only to our /api/order, which burns it there. Any wallet: this browser's, or
// RainbowKit (safe/rainbow.ts: a phone over WalletConnect). Once connected, top right (like /safe's wallet bar): which
// wallet, the address (Scaffold-ETH's: blockie or ENS avatar, ENS name), Disconnect; under it CLAWD, CV, and whether
// that's a wedgie. The connection is remembered (CLAIM_W): a reload comes back connected, Disconnect forgets it.
const CV_MSG = "larv.ai CV Spend";
const CLAIM_W = "wedgie.claim.wallet";     // "injected" | "rk": how this browser last connected here
const CLAWD = "0x9f86dB9fc6f7c9408e8Fda3Ff8ce4e78ac7a6b07", STAKING = "0xC9E377FB98a1aA6Ecf4B553cE1b57940121213bf";   // Base (larv.ai)
const cvn = (n: number) => Math.floor(n).toLocaleString("en-US");
const injectedName = (p: any) => p?.isRabby ? "Rabby" : p?.isCoinbaseWallet ? "Coinbase" : p?.isBraveWallet ? "Brave" : p?.isPhantom ? "Phantom" : p?.isMetaMask ? "MetaMask" : "Browser wallet";
/** CLAWD in the wallet and staked on larv.ai (whole tokens), read on Base through /api/rpc; null: couldn't read. */
async function clawdOf(w: string): Promise<{ held: bigint; staked: bigint } | null> {
  const call = async (to: string, sel: string) => {
    const r = await fetch("/api/rpc?chain=8453", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to, data: sel + w.slice(2).toLowerCase().padStart(64, "0") }, "latest"] }) });
    const j = await r.json();
    if (!j?.result || j.result === "0x") throw new Error("no answer");
    return BigInt(j.result) / 10n ** 18n;
  };
  try { const [held, staked] = await Promise.all([call(CLAWD, "0x70a08231"), call(STAKING, "0x9bfd8d61")]); return { held, staked }; } catch { return null; }
}
function claim(box: HTMLElement, say: (s: string, bad?: boolean) => void) {
  const cart: Cart = { wedgie: 1, kit: 0, atomic: 0, atomickit: 0 };
  box.innerHTML = `
    <div class="safe-ids claim-ids" id="c-ids" hidden>
      <div class="safe-id safe-id-wallet" id="c-wallet"></div>
      <div class="claim-stats" id="c-stats"></div>
    </div>
    <div class="safe-box recess" id="c-who">
      <img class="claim-clawd" src="/img/clawd.jpg" alt="Clawd" width="160" height="160">
      <p class="claim-pitch">Staked CLAWD on <a href="https://larv.ai" target="_blank" rel="noopener">larv.ai</a>? Burn <b id="c-cost">500,000,000</b> CV for a free wedgie, shipped. One per wallet.</p>
      <p class="fine" id="c-left" hidden></p>
      <p><button class="btn btn-green" id="c-connect" disabled>Connect wallet</button></p>
    </div>
    ${shipHtml("larv.ai and the blockchain")}
    <div class="safe-box recess">
      <p><button class="btn btn-green" id="c-go" disabled>Burn CV for a wedgie</button></p>
      <p class="fine">Can't be undone. By claiming you agree to the <a href="/terms" target="_blank">Terms of Sale</a>.</p>
    </div>`;
  const { shipTo } = shipForm(box, say, (abroad) => { if (abroad) cart.abroad = true; else delete cart.abroad; });   // a claim is free: no shipping, no tax line
  const $ = (id: string) => box.querySelector<HTMLElement>("#" + id)!;
  const connectB = $("c-connect") as HTMLButtonElement, go = $("c-go") as HTMLButtonElement, leftEl = $("c-left");
  const ids = $("c-ids"), pill = $("c-wallet"), stats = $("c-stats");
  box.closest("section")?.querySelector("h1")?.before(ids);    // right under the header's buttons, above the title
  watch(ids, `${location.origin}/api/rpc?chain=1`);    // ENS name and avatar on the address
  let p: any = null, wallet = "", how = "", name = "", cost = 0, ready = false, open = false, seq = 0;
  const rainbow = () => import("../safe/rainbow");

  const paintWallet = () => {
    ids.hidden = !wallet;
    connectB.hidden = !!wallet;
    if (!wallet) { pill.innerHTML = stats.innerHTML = ""; go.disabled = true; return; }
    if (pill.dataset.for !== wallet + name) {
      pill.dataset.for = wallet + name;
      pill.innerHTML = `<span class="safe-id-tag">${esc(name || "wallet")}</span>${address(wallet, { chain: 8453 })}<button class="btn btn-sm btn-red" id="c-off" type="button">Disconnect</button>`;
      pill.querySelector<HTMLElement>("#c-off")!.onclick = off;
    }
  };
  const look = async () => {
    const my = ++seq, w = wallet;
    paintWallet();
    if (w) stats.innerHTML = `<p class="fine">Reading your CLAWD and CV…</p>`;
    const [r, cl] = await Promise.all([api(undefined, "/api/order" + (w ? "?wallet=" + w : "")), w ? clawdOf(w) : null]);
    if (my !== seq) return;      // disconnected or switched meanwhile
    const cv = r.cv || {};
    open = !!cv.open;
    if (!open) { leftEl.textContent = "Claims open soon."; leftEl.hidden = false; }
    else {
      cost = cv.cost;
      $("c-cost").textContent = cvn(cost);
      leftEl.textContent = r.left?.wedgie ? "" : "Wedgies are sold out.";
      leftEl.hidden = !leftEl.textContent;
    }
    connectB.disabled = open && !r.left?.wedgie;
    if (!w) return;
    const clawd = cl ? `<b>${cvn(Number(cl.staked))}</b> staked${cl.held ? ` · ${cvn(Number(cl.held))} in wallet` : ""}` : "couldn't read";
    const cvTxt = cv.balance == null ? "none yet" : cv.balance < 0 ? "larv.ai didn't answer" : `<b>${cvn(cv.balance)}</b>`;
    let verdict = "";
    if (!open) verdict = `<span class="fine">Claims open soon.</span>`;
    else if (cv.claimed) verdict = mem()[cv.claimed] ? `<b class="good">Claimed.</b> <a href="/order/${esc(cv.claimed)}">See your order</a>` : `<b>This wallet already claimed its wedgie.</b>`;
    else if (cv.balance == null) verdict = `<b class="bad">Never staked CLAWD.</b> <a href="https://larv.ai/stake" target="_blank" rel="noopener">Stake on larv.ai</a>`;
    else if (cv.balance < 0) verdict = `<span class="fine">Try again soon.</span>`;
    else if (cv.balance < cost) verdict = `<b class="bad">${cvn(cost - cv.balance)} CV to go.</b> <a href="https://larv.ai/stake" target="_blank" rel="noopener">Stake more</a>`;
    else if (!r.left?.wedgie) verdict = `<b class="bad">Wedgies are sold out.</b>`;
    else verdict = `<b class="good">✓ Enough for a wedgie.</b>`;
    stats.innerHTML = `<dl><dt>CLAWD</dt><dd>${clawd}</dd><dt>CV</dt><dd>${cvTxt}</dd></dl><p class="claim-verdict">${verdict}</p>`;
    ready = open && !cv.claimed && cv.balance >= cost && !!r.left?.wedgie;
    go.disabled = !ready;
  };

  // the wallet's side: switching accounts there shows here; disconnecting there disconnects here
  const heard = new WeakSet<object>();
  const hear = (q: any) => {
    if (!q || heard.has(q)) return;
    heard.add(q);
    q.on?.("accountsChanged", (as: string[]) => { if (p !== q) return; if (!as?.length) return off(); wallet = String(as[0]).toLowerCase(); look().catch((e) => say(msgOf(e), true)); });
    q.on?.("disconnect", () => { if (p === q) off(); });
  };
  const use = async (q: any, via: string, accounts?: string[]) => {
    const as: string[] = accounts || await q.request({ method: "eth_accounts" });
    if (!as?.length) return false;
    p = q; how = via; wallet = String(as[0]).toLowerCase();
    name = via === "rk" ? (await rainbow()).walletName() || "wallet" : injectedName(q);
    try { localStorage.setItem(CLAIM_W, via); } catch {}
    hear(q);
    await look();
    return true;
  };
  function off() {
    const q = p, was = how;
    p = null; wallet = how = name = ""; ready = false; seq++;
    try { localStorage.removeItem(CLAIM_W); } catch {}
    delete pill.dataset.for;
    paintWallet();
    connectB.disabled = false;
    say("");
    // the page lets go at once; the wallet hears it after (a WalletConnect wallet may never answer)
    if (was === "injected") q?.request({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => {});
    else if (was === "rk") rainbow().then((r) => r.disconnect()).catch(() => {});
  }

  look().catch((e) => say(msgOf(e), true));
  // came back: reconnect the way it connected last time, without asking (eth_accounts never pops the wallet)
  let last = ""; try { last = localStorage.getItem(CLAIM_W) || ""; } catch {}
  if (last === "injected" && eth()) use(eth(), "injected").then((ok) => { if (!ok) off(); }, () => {});
  else if (last === "rk") rainbow().then((r) => r.start((q) => { if (q && !p) use(q, "rk").catch(() => {}); else if (!q && how === "rk") off(); })).catch(() => {});

  connectB.onclick = async () => {
    connectB.disabled = true;
    try {
      const q = eth() || await (await rainbow()).connect();
      const as = await q.request({ method: "eth_requestAccounts" });
      say("");
      if (!await use(q, eth() === q ? "injected" : "rk", as)) throw new Error("No account connected.");
    } catch (e) { say(msgOf(e), true); connectB.disabled = false; }
  };
  go.onclick = async () => {
    if (!ready || !p) return;
    const s = shipTo();
    if (!s) return;
    go.disabled = true;
    try {
      say("Sign in your wallet.");
      const hex = "0x" + Array.from(new TextEncoder().encode(CV_MSG), (b) => b.toString(16).padStart(2, "0")).join("");
      const signature = await p.request({ method: "personal_sign", params: [hex, wallet] });
      say("Locking your address.");
      const sealed = await seal({ ...s, cart });
      say("Burning CV.");
      const r = await api({ pay: "cv", cart, sealed, email: s.email, wallet, signature });
      remember(r.id, { token: r.token, at: Date.now() });
      localStorage.setItem(LAST, s.email);
      location.href = `/order/${r.id}`;
    } catch (e) { say(msgOf(e), true); go.disabled = false; look().catch(() => {}); }
  };
}

// ---- one order ----
const WHYNOT = [["price", "Price"], ["time", "Ran out of time"], ["pay", "Couldn't pay"], ["looking", "Just looking"]];
type View = { id: string; cart: Cart; lines: { item: Item | "ship"; qty: number; cents: number; tax?: number }[] | null; cents: number; pay: string; status: string; chain: number | null; usdc: string | null; payTo?: string;
  tracking: string | null; url?: string; why?: string; left?: number; got?: string; checking?: boolean;
  created: string; paid_at: string | null; shipped_at: string | null; moving_at?: string | null; delivered_at?: string | null; note?: string };

// Ordered → Paid → Shipped → On the way → Delivered: a sprite and a date each; the newest one bounces till it's delivered.
function steps(v: View) {
  const at = [v.created, v.paid_at, v.shipped_at, v.moving_at, v.delivered_at];
  let now = 0;
  at.forEach((t, i) => { if (t) now = i; });
  return `<ol class="o-steps">${STEPS.map((s, i) => `<li class="${at[i] ? "done" : ""}${i === now && i < 4 ? " now" : ""}">${sprite(s.px)}
    <b>${s.name}</b><span class="fine">${at[i] ? new Date(at[i]!).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "&nbsp;"}</span></li>`).join("")}</ol>`;
}

function status(id: string, box: HTMLElement, say: (s: string, bad?: boolean) => void) {
  const fromLink = location.hash.slice(1);
  if (/^[0-9a-f]{32}$/.test(fromLink)) remember(id, { token: fromLink });
  const token = mem()[id]?.token;
  if (!token) {
    box.innerHTML = `<div class="safe-box recess"><p>This browser doesn't have this order's key. Open the link you saved when you ordered (it ends in #…).</p></div>`;
    return;
  }
  const link = `${location.origin}/order/${id}#${token}`;
  let v = null as View | null, busy = false, shown = "", ends = 0;     // ends: when the quote runs out, this clock
  let asked = false;     // answered "Why not?" (shop/count.ts)

  const paint = () => {
    if (!v) return;
    const now = JSON.stringify([{ ...v, left: 0 }, busy]);
    if (now === shown) return;     // polling: don't wipe a half-pasted transaction hash
    shown = now;
    const c = v.chain ? PAY_CHAINS[v.chain] : null;
    const items = v.lines ? v.lines.map((l) => `${l.qty} × ${esc(nameOf(l))} at ${usd(l.cents)}`).join(", ")
      : (Object.keys(ITEMS) as Item[]).filter((k) => v!.cart[k]).map((k) => `${v!.cart[k]} × ${esc(ITEMS[k].name)}`).join(", ");
    let h = `<div class="safe-box recess"><h2>Order ${esc(v.id)}</h2><p>${items} · <b>${v.pay === "cv" ? "claimed with CV" : usd(v.cents)}</b> shipped</p>`;
    if (v.status === "new" && v.pay === "card") h += `<p>Not paid yet. This price holds for <b class="o-left"></b>.</p>${v.url ? `<p><a class="btn" href="${esc(v.url)}">Pay by card</a></p>` : ""}`;
    // A deposit order (got is set): its own address, any amount counts, short = send the rest. Something sent
    // already holds the price, so it stays payable after the clock runs out. Old orders: the exact amount to the Safe.
    const got = v.got != null ? BigInt(v.got) : null, owe = BigInt(v.usdc || 0) - (got || 0n);
    // checking: a chain didn't answer, so got may be short. No amount, QR or pay button till it's read.
    if (v.pay === "usdc" && c && !v.checking && (v.status === "new" || v.status === "expired" && got)) {
      // EIP-681: a phone wallet that scans it opens a USDC transfer with the amount filled in.
      const named = (v.payTo || "").toLowerCase() === SHOP_ENS.address.toLowerCase();
      h += got ? `<p class="order-pay-now">Got ${usdc(got.toString())}. Send <b>${usdc(owe.toString())} USDC</b> more on ${esc(c.name)}</p>
        <p class="fine">To the same address. <button class="btn btn-sm" data-copy="${usdc(owe.toString())}">Copy amount</button></p>`
        : `<p class="order-pay-now">Send <b>${usdc(v.usdc!)} USDC</b> on ${esc(c.name)} in <b class="o-left"></b></p>
        <p class="fine">${got == null ? "The exact amount: its last digits tell us it's you." : "This address is only for this order, and goes to wedgie.eth. Short? Send the rest. Base, Ethereum, Arbitrum and Optimism all count. Native USDC only: bridged USDC.e or USDbC doesn't count."} <button class="btn btn-sm" data-copy="${usdc(v.usdc!)}">Copy amount</button></p>`;
      h += `
        <div class="order-to"><span class="fine">to</span> ${named ? `<b class="order-ens">${SHOP_ENS.name}</b>` : ""}
          <code class="safe-addr">${esc(v.payTo || "")}</code>
          <p><button class="btn btn-sm" data-copy="${esc(v.payTo || "")}">Copy address</button>
          <a class="btn btn-sm" href="${c.scan}/address/${esc(v.payTo || "")}" target="_blank" rel="noopener">See it on ${esc(c.name)}</a></p></div>
        <div class="order-qr">${addressQr(`ethereum:${c.usdc}@${v.chain}/transfer?address=${v.payTo}&uint256=${owe}`, v.payTo || "", 5)}</div>
        <p class="fine">Or scan with your phone's wallet: it fills everything in. We see the payment on our own.</p>
        <p><button class="btn btn-green" id="o-send"${busy ? " disabled" : ""}>Pay with this browser's wallet</button></p>`
        + (got == null ? `<p class="fine">Stuck? Paste the transaction: <input id="o-tx" placeholder="0x… transaction hash" size="40" spellcheck="false"> <button class="btn btn-sm" id="o-check">Check</button></p>` : "");
    }
    if (v.checking) h += `<p class="fine">Can't reach every chain right now. Checking again…</p>`;
    if (v.status === "expired" && !got && !v.checking) {
      count("expired");
      h += `<p><b>Time ran out.</b> Nothing was charged.</p>
      <p><a class="btn" href="/order">Start over</a> <button class="btn btn-green" id="o-renew"${busy ? " disabled" : ""}>Refresh price</button></p>
      <p class="fine o-why">${asked ? "Thanks." : `Didn't buy? Why: ${WHYNOT.map(([k, t]) => `<button class="btn btn-sm" data-why="${k}">${t}</button>`).join(" ")}`}</p>`;
    }
    if (v.status === "paid" || v.status === "shipped") h += steps(v);
    if (v.status === "paid") h += `<p class="good"><b>Paid, thank you.</b></p><p>${esc(SHIPS)} The tracking number shows up here when it does.</p>`;
    if (v.note) h += `<p class="o-note"><b>A note from us:</b> ${esc(v.note)}</p>`;
    if (v.status === "shipped") h += `<p class="good"><b>${v.delivered_at ? "Delivered.</b> Your address is deleted." : "Shipped.</b> We delete your address once it's delivered."}</p>
      <p>USPS tracking: <a href="https://tools.usps.com/go/TrackConfirmAction?tLabels=${encodeURIComponent(v.tracking || "")}" target="_blank" rel="noopener">${esc(v.tracking)}</a></p>`;
    if (v.status === "canceled") h += `<p>Canceled.</p>`;
    h += `</div><div class="safe-box recess"><h2>Keep this link</h2><p class="fine">It's how you check on this order from anywhere. Anyone with it can see the order's status (never your address).</p>
      <p><code class="safe-addr">${esc(link)}</code> <button class="btn btn-sm" id="o-copy">Copy</button></p></div>
      <div class="safe-box recess"><h2>Public computer?</h2><p class="fine">Remove this order from this browser. You'll need the link to see it again.</p>
      <p><button class="btn btn-sm btn-red" id="o-forget">Remove from this computer</button></p></div>`;
    box.innerHTML = h;
    tick();
    box.querySelectorAll<HTMLButtonElement>("[data-copy]").forEach((b) => (b.onclick = () => navigator.clipboard.writeText(b.dataset.copy!).then(() => say("Copied."))));
    box.querySelector<HTMLButtonElement>("#o-copy")!.onclick = () => navigator.clipboard.writeText(link).then(() => say("Copied."));
    box.querySelector<HTMLButtonElement>("#o-forget")!.onclick = async () => {
      if (!await askYes("Remove this order from this computer? Save the link first.", "Remove")) return;
      const m = mem(); delete m[id]; localStorage.setItem(MEM, JSON.stringify(m));
      location.href = Object.keys(m).length ? "/orders" : "/";
    };
    const send = box.querySelector<HTMLButtonElement>("#o-send");
    if (send) send.onclick = () => payWallet().catch((e) => { busy = false; paint(); say(msgOf(e), true); });
    box.querySelectorAll<HTMLButtonElement>("[data-why]").forEach((b) => (b.onclick = () => {
      count("why-" + b.dataset.why); asked = true;
      box.querySelector(".o-why")!.textContent = "Thanks.";
    }));
    const renew = box.querySelector<HTMLButtonElement>("#o-renew");
    if (renew) renew.onclick = async () => {
      count("renew");
      busy = true; paint();
      try { v = await api({ id, token, renew: true }); if (v!.left != null) ends = Date.now() + v!.left; say(""); watch(); }
      catch (e) { say(msgOf(e), true); }
      busy = false; paint();
    };
    const check = box.querySelector<HTMLButtonElement>("#o-check");
    if (check) check.onclick = () => {
      const tx = box.querySelector<HTMLInputElement>("#o-tx")!.value.trim();
      if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) return say("That isn't a transaction hash.", true);
      remember(id, { tx });
      refresh(true);
    };
  };

  function tick() {
    const left = Math.max(0, ends - Date.now());
    box.querySelectorAll(".o-left").forEach((e) => (e.textContent = clock(left)));
  }
  setInterval(tick, 1000);

  const refresh = async (loud = false) => {
    try {
      const tx = mem()[id]?.tx;
      v = await api({ id, token, tx });
      if (v!.left != null) ends = Date.now() + v!.left;
      if (v!.status !== "new") remember(id, { tx: undefined });
      if (v!.why && (loud || v!.why !== "Not on chain yet." && v!.why !== "Waiting for confirmations.")) say(v!.why, !/^(Not on chain|Waiting)/.test(v!.why));
      else if (tx && v!.status === "new") say("Payment sent. Waiting for the chain to confirm it.");
      else if (v!.status !== "new") say("");
      paint();
    } catch (e) { say(msgOf(e), true); }
  };

  async function payWallet() {
    count("wallet");
    if (!eth()) throw new Error("No wallet in this browser. Send it from any wallet and paste the transaction below.");
    const c = PAY_CHAINS[v!.chain!];
    busy = true; paint();
    say("Approve it in your wallet.");
    const [from] = await eth().request({ method: "eth_requestAccounts" });
    const want = "0x" + v!.chain!.toString(16);
    if ((await eth().request({ method: "eth_chainId" })) !== want) await eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: want }] });
    const owe = BigInt(v!.usdc!) - BigInt(v!.got || 0);
    const tx = await eth().request({ method: "eth_sendTransaction", params: [{ from, to: c.usdc, data: transferData(v!.payTo!, owe) }] });
    remember(id, { tx });
    busy = false;
    say("Payment sent. Waiting for the chain to confirm it.");
    await refresh();
  }

  box.innerHTML = `<div class="safe-box recess"><p class="fine">Looking up your order.</p></div>`;
  // Keep looking while it isn't paid, until the quote runs out: the server searches the chain each time.
  let watching = false;
  async function watch() {
    if (watching) return;
    watching = true;
    const open = () => { const w = v as View | null; return w?.status === "new" || w?.status === "expired" && (!!w.got && w.got !== "0" || !!w.checking); };
    for (let i = 0; i < 500 && open(); i++) {
      await sleep(2000);
      if (v!.pay === "usdc" ? i % 3 === 2 : i < 60 || Date.now() > ends) await refresh();   // usdc: every 6 s (a read is ~12 Alchemy calls)
    }
    watching = false;
  }
  refresh().then(watch);
}
