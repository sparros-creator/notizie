// Notizie: le ultime notizie di Roma, d'Italia e dal mondo da Google News. Ogni riga apre l'articolo.
// Idea "Prima pagina": carta calda, inchiostro, orari in rosso come una colonna d'agenzia.
const G = "https://news.google.com/rss", Q = "hl=it&gl=IT&ceid=IT:it";
const SECTIONS = [
  { name: "Roma", url: G + "/search?q=Roma&" + Q },
  { name: "Italia", url: G + "?" + Q },
  { name: "Mondo", url: G + "/topics/CAAqJggKIiBDQkFTRWdvSUwyMHZNRGx1YlY4U0FtbDBHZ0pKVkNnQVAB?" + Q },
];
const PER = 15;
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o });
  return { ground, well, ink, gray, accent, muted, t, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    round: (icon, label, action, args, o = {}) => Button({ action, args }, Icon(icon, { label, font: 17, color: gray, width: 32, height: 32, ...o })),
    box: (o, ...kids) => VStack({ align: "leading", spacing: 6, padding: 12, background: well, cornerRadius: 16, ...o }, kids),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const { ink, accent, well, t, second, round, box, root } = system({
  ground: { light: "#F7F4EE", dark: "#141312" }, well: { light: "#ECE6DB", dark: "#24211E" },
  ink: { light: "#2E2A26", dark: "#E0D9CE" }, gray: { light: "#2E2A26B3", dark: "#E0D9CEB3" },
  accent: { light: "#B3261E", dark: "#FF7A6E" }, muted: { light: "#2E2A269E", dark: "#E0D9CE8C" } });
const LEFT = { textAlign: "leading", maxWidth: "infinity", frameAlign: "leading" };

// RSS: titolo "Titolo - Fonte", link, data
const decode = s => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();
const tag = (x, n) => { const m = x.match(new RegExp("<" + n + "[^>]*>([\\s\\S]*?)</" + n + ">")); return m ? decode(m[1]) : ""; };
const parse = xml => (xml.match(/<item>[\s\S]*?<\/item>/g) || []).map(b => {
  let title = tag(b, "title"), source = tag(b, "source");
  if (source && title.endsWith(" - " + source)) title = title.slice(0, -(source.length + 3));
  return { title, source, url: tag(b, "link"), at: Date.parse(tag(b, "pubDate")) || 0 };
}).filter(a => a.title && /^https:\/\//.test(a.url)).sort((a, b) => b.at - a.at);

const formatOf = (() => { const m = new Map(); return (o) => { const k = JSON.stringify(o); if (!m.has(k)) m.set(k, new Intl.DateTimeFormat("it-IT", o)); return m.get(k); }; })();
// L'orario di uscita, come in un'agenzia: "10:42" oggi, "15 dic" prima
const stamp = (at, ctx) => { if (!at) return "–"; const o = { timeZone: ctx.timeZone }, day = d => formatOf({ ...o, year: "numeric", month: "numeric", day: "numeric" }).format(new Date(d));
  return day(at) === day(ctx.now) ? formatOf({ ...o, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(at)) : formatOf({ ...o, day: "numeric", month: "short" }).format(new Date(at)); };

// Un unico elenco che alterna Roma, Italia e Mondo
const mix = news => { const out = [], seen = new Set();
  for (let i = 0; i < PER; i++) SECTIONS.forEach((sec, k) => { const a = (news[k] || [])[i], key = a && a.title.toLowerCase().slice(0, 50);
    if (a && !seen.has(key)) { seen.add(key); out.push({ ...a, sec: sec.name }); } });
  return out.filter(a => a.title.length <= 90).slice(0, 39); };

widget = {
  layout: 2,
  initialState: { news: [[], [], []], fresh: [0, 0, 0] },
  refreshMinutes: 30,
  async load(ctx) {
    const all = await Promise.all(SECTIONS.map(async s => {
      const r = await fetch(s.url);
      if (!r.ok) throw new Error("HTTP " + r.status + " for " + s.name + ": " + (await r.text()).slice(0, 200));
      return parse(await r.text());
    }));
    if (!all.some(l => l.length)) throw new Error("Nessuna notizia nei feed");
    // Quante notizie ha ogni sezione nelle ultime 6 ore, contate sull'intero feed
    ctx.state.fresh = all.map(l => l.filter(a => ctx.now - a.at < 6 * 3600000).length);
    ctx.state.news = all.map((l, i) => l.length ? l.slice(0, PER) : (ctx.state.news[i] || []));
  },
  leftOut: { small: ["refresh"] },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  lockScreen: {
    circular: ctx => VStack({ spacing: 0 }, Icon("newspaper", { font: 17, label: "Notizie" }), Text(stamp((ctx.state.news[0][0] || {}).at, ctx), { font: 13, weight: "semibold", lineLimit: 1, minScale: 0.6 })),
    rectangular: ctx => { const a = ctx.state.news[0][0], n = (ctx.state.fresh || []).reduce((k, x) => k + x, 0);
      return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, Text("Notizie di Roma", { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 }),
        Text(a ? "Ultima alle " + stamp(a.at, ctx) : "In arrivo", { font: 15, lineLimit: 1, minScale: 0.6 }), Text(n + " in 6 ore", { font: 15, lineLimit: 1, minScale: 0.6, color: "secondary" })); },
    inline: ctx => { const a = ctx.state.news[0][0]; return Text(a ? "Roma, ore " + stamp(a.at, ctx) : "Notizie di Roma", { lineLimit: 1 }); },
  },
  extraWide: ctx => widget.render(ctx),
  render(ctx) {
    const f = ctx.family, W = ctx.width, H = ctx.height, w = W - 40, list = mix(ctx.state.news);
    const base = { ...root, spacing: 0, align: "leading" };
    const again = round("arrow-clockwise", "Aggiorna", "refresh", {}, { frameAlign: "trailing" });
    // La testata con il punto rosso
    const mast = (s, size = 17) => HStack({ spacing: 0, maxWidth: "infinity", frameAlign: "leading" }, t(s, size, "semibold", { minScale: 0.8 }), t(".", size, "bold", { color: accent }));
    if (!list.length) return VStack(base, mast("Notizie"), Spacer(), Icon("newspaper", { font: 28, style: "duotone", color: ink, fill: accent, label: "Giornale", frameAlign: "leading" }),
      t(ctx.loadError ? "Non disponibili" : "In arrivo", 15, "semibold", { padding: { top: 8 }, ...LEFT }), Spacer());
    // Riga: la colonna rossa (sezione e orario) guida il titolo intero
    const rail = a => VStack({ align: "leading", spacing: 4, width: 52, frameAlign: "topLeading" }, t(a.sec, 13, "bold", { color: accent }), t(stamp(a.at, ctx), 13, "regular", { color: accent, monospacedDigit: true }));
    const row = (a, h) => Link(a.url, HStack({ align: "top", spacing: 8, height: h, maxWidth: "infinity", frameAlign: "leading" }, rail(a),
      t(a.title, 13, "semibold", { lineLimit: 3, ...LEFT })));
    const pad = { ...base, padding: { horizontal: 4, bottom: 4 } };
    // Small: quante notizie ci sono e l'ora dell'ultima (i titoli interi non entrano)
    // Small: quante notizie ci sono e l'ora dell'ultima (i titoli interi non entrano)
    if (f === "small") return VStack({ ...base, spacing: 0 }, mast("Notizie"), Spacer(),
      HStack({ align: "baseline", spacing: 6, maxWidth: "infinity", frameAlign: "leading" }, t(String(list.length), 34, "bold", { accentable: true }), second("titoli", 15)),
      t("Ultima alle " + stamp(list[0].at, ctx), 13, "bold", { color: accent, padding: { top: 4 }, ...LEFT }), second(list[0].sec + " · " + (list[0].source || "Google News"), 13, { padding: { top: 4 }, ...LEFT }));
    const block = (rh, items, rowOf = a => row(a, rh)) => ZStack({ align: "topTrailing" }, List({ id: "n-" + f, spacing: 0 }, Header({ height: 32, padding: { trailing: 32 } }, mast("Ultime notizie")), items.map(rowOf)), again);
    if (f === "medium") return VStack(pad, block(H - 68, list));
    if (f === "large") return VStack(pad, block((H - 68) / 4, list));
    // Extra large e iPad: quante notizie ha ogni sezione nelle ultime 6 ore, poi l'elenco
    const colW = f === "extraWide" ? (W - 72) / 2 : w;
    const fresh = SECTIONS.map((s, i) => ({ name: s.name, n: (ctx.state.fresh || [])[i] || 0 }));
    const most = Math.max(1, ...fresh.map(x => x.n)), total = fresh.reduce((n, x) => n + x.n, 0);
    const bars = VStack({ align: "leading", spacing: 6, maxWidth: "infinity", frameAlign: "leading" }, second(total + " notizie nelle 6 ore prima dell'aggiornamento", 13),
      fresh.map(x => HStack({ spacing: 8, height: 16, maxWidth: "infinity", frameAlign: "leading" }, t(x.name, 13, "semibold", { width: 52, frameAlign: "leading" }),
        ZStack({ align: "leading", width: colW - 92, frameAlign: "leading" }, Capsule({ fill: { color: ink, opacity: 0.15 }, height: 10 }), Capsule({ fill: accent, height: 10, width: Math.max(10, (colW - 92) * x.n / most), accentable: true })),
        t(String(x.n), 13, "semibold", { width: 24, textAlign: "trailing", frameAlign: "trailing", monospacedDigit: true }))));
    const rule = VStack({ spacing: 2, padding: { vertical: 6 }, maxWidth: "infinity" }, Rectangle({ fill: ink, height: 2 }), Rectangle({ fill: ink, height: 1 }));
    if (f === "extraWide") return HStack({ ...base, align: "top", spacing: 32, padding: { horizontal: 4, bottom: 4 } }, VStack({ align: "leading", spacing: 0, width: colW, maxHeight: "infinity" }, mast("Ultime notizie", 20), rule, bars, Spacer({ minLength: 0 })),
      VStack({ width: colW, maxHeight: "infinity" }, block((H - 68) / 4, list)));
    return VStack(pad, VStack({ align: "leading", spacing: 0, padding: { top: 4 }, maxWidth: "infinity" }, bars), rule, block((H - 69 - 86 - 17) / 5, list));
  },
};
