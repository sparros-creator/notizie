// Server senza dipendenze: aggrega feed RSS e serve l'interfaccia.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const CACHE_MS = 10 * 60 * 1000; // 10 minuti
const cache = new Map();

const gnews = q => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=it&gl=IT&ceid=IT:it`;
const bing = q => `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&setlang=it&cc=IT`;
const ansa = sez => `https://www.ansa.it/sito/notizie/${sez}/${sez}_rss.xml`;
const gtopic = t => `https://news.google.com/rss/headlines/section/topic/${t}?hl=it&gl=IT&ceid=IT:it`;

// Sezioni "fisse". La sezione locale si costruisce dalla città scelta.
// Ogni sezione usa più fonti: se una è bloccata, le altre bastano.
const SECTIONS = {
  italia:     [gtopic('NATION'), 'https://www.ansa.it/sito/ansait_rss.xml', ansa('cronaca'), ansa('politica'), bing('Italia')],
  mondo:      [gtopic('WORLD'), ansa('mondo'), 'https://feeds.bbci.co.uk/news/world/rss.xml', bing('esteri mondo')],
  economia:   [gtopic('BUSINESS'), ansa('economia'), bing('economia')],
  tecnologia: [gtopic('TECHNOLOGY'), ansa('tecnologia'), bing('tecnologia')],
  scienza:    [gtopic('SCIENCE'), ansa('scienza'), bing('scienza')],
  salute:     [gtopic('HEALTH'), bing('salute medicina')],
  sport:      [gtopic('SPORTS'), ansa('sport'), bing('sport')],
};

function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');
}
const strip = s => decode(decode(s)).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i')); return m ? m[1] : ''; };

function parseFeed(xml, feedUrl) {
  const channelTitle = strip(tag(xml, 'title'));
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.map(b => {
    let link = strip(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? m[1] : ''; }
    // Bing passa da un suo link di reindirizzamento: usa direttamente l'articolo
    if (link.includes('bing.com/news/apiclick')) { try { link = new URL(link).searchParams.get('url') || link; } catch {} }
    let title = strip(tag(b, 'title'));
    let source = strip(tag(b, 'source')) || strip(tag(b, 'News:Source')) || channelTitle.replace(/ - .*$/, '');
    // Google News mette la fonte in coda al titolo: "Titolo - Fonte"
    if (feedUrl.includes('news.google.com')) {
      const i = title.lastIndexOf(' - ');
      if (i > 0) { source = source || title.slice(i + 3); title = title.slice(0, i); }
    }
    // Qualsiasi fonte: togli " - Nome fonte" in coda al titolo
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3));
    const date = new Date(strip(tag(b, 'pubDate')) || strip(tag(b, 'published')) || strip(tag(b, 'updated')) || Date.now());
    let summary = strip(tag(b, 'description') || tag(b, 'summary'));
    if (feedUrl.includes('news.google.com')) summary = ''; // la descrizione di Google è solo un elenco di link
    if (summary.length > 260) summary = summary.slice(0, 257).replace(/\s\S*$/, '') + '…';
    return { title, link, source, summary, date: isNaN(date) ? new Date().toISOString() : date.toISOString() };
  }).filter(a => a.title && /^https?:\/\//.test(a.link));
}

async function download(url) {
  const res = await fetch(url, { headers: {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    'Accept': 'application/rss+xml, application/xml, text/xml, */*',
    'Accept-Language': 'it-IT,it;q=0.9',
    'Cookie': 'CONSENT=YES+',
  }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`errore ${res.status} da ${new URL(url).host}`);
  const items = parseFeed(await res.text(), url);
  if (!items.length) throw new Error(`nessuna notizia nel feed ${new URL(url).host}`);
  cache.set(url, { t: Date.now(), items });
  return items;
}

// Risponde subito con la copia in memoria; se è vecchia la rinnova in background.
async function fetchFeed(url) {
  const hit = cache.get(url);
  if (hit) {
    if (Date.now() - hit.t > CACHE_MS && !hit.refreshing) {
      hit.refreshing = true;
      download(url).catch(() => {}).finally(() => { hit.refreshing = false; });
    }
    return hit.items;
  }
  return download(url);
}

async function collect(urls) {
  const results = await Promise.allSettled(urls.map(fetchFeed));
  const seen = new Set();
  const all = results.flatMap(r => (r.status === 'fulfilled' ? r.value : []))
    .filter(a => { const k = a.title.toLowerCase().replace(/[^a-zà-ù0-9]+/g, '').slice(0, 50); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.date.localeCompare(a.date));
  const errors = results.filter(r => r.status === 'rejected').map(r => String(r.reason && r.reason.message || r.reason));
  errors.forEach(e => console.warn('Fonte non raggiungibile:', e));
  return { items: all.slice(0, 60), failed: errors.length, total: urls.length, errors };
}

const localUrls = city => [gnews(city), gnews(`${city} cronaca`), bing(city), bing(`${city} cronaca`)];
const recentCities = new Set(['roma']);

// Tiene pronte in memoria tutte le sezioni e le città cercate di recente,
// così quando apri l'app le notizie arrivano subito.
async function warmUp() {
  const urls = [...Object.values(SECTIONS).flat(), ...[...recentCities].slice(-10).flatMap(localUrls)];
  await Promise.allSettled(urls.map(u => download(u)));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/news') {
      res.setHeader('Access-Control-Allow-Origin', '*'); // la pagina su GitHub Pages chiede le notizie a questo server
      const section = u.searchParams.get('section') || 'mondo';
      const city = (u.searchParams.get('city') || '').trim().slice(0, 60);
      let urls;
      if (section === 'locale') {
        if (!city) { res.writeHead(400); return res.end('{"error":"città mancante"}'); }
        urls = localUrls(city);
        recentCities.add(city.toLowerCase());
      } else if (section === 'cerca') {
        const q = (u.searchParams.get('q') || '').trim().slice(0, 100);
        urls = q ? [gnews(q), bing(q)] : [];
      } else urls = SECTIONS[section];
      if (!urls) { res.writeHead(404); return res.end('{"error":"sezione sconosciuta"}'); }
      const data = await collect(urls);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=120' });
      return res.end(JSON.stringify(data));
    }
    const file = path.join(__dirname, 'docs', path.normalize(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(path.join(__dirname, 'docs'))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('Non trovato'); }
      const ext = path.extname(file);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' || file.endsWith('sw.js') ? 'no-cache' : 'max-age=86400' });
      res.end(buf);
    });
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
}).listen(PORT, () => {
  console.log(`Notizie su http://localhost:${PORT}`);
  warmUp();
  setInterval(warmUp, CACHE_MS).unref();
});

module.exports = { parseFeed };
