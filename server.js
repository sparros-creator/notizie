// Server senza dipendenze: aggrega feed RSS e serve l'interfaccia.
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const CACHE_MS = 10 * 60 * 1000; // 10 minuti
const cache = new Map();

const gnews = q => `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=it&gl=IT&ceid=IT:it`;
const gtopic = t => `https://news.google.com/rss/headlines/section/topic/${t}?hl=it&gl=IT&ceid=IT:it`;

// Sezioni "fisse". La sezione locale si costruisce dalla città scelta.
const SECTIONS = {
  italia:     [gtopic('NATION'), 'https://www.ansa.it/sito/notizie/cronaca/cronaca_rss.xml'],
  mondo:      [gtopic('WORLD'), 'https://www.ansa.it/sito/notizie/mondo/mondo_rss.xml', 'https://feeds.bbci.co.uk/news/world/rss.xml'],
  economia:   [gtopic('BUSINESS')],
  tecnologia: [gtopic('TECHNOLOGY')],
  scienza:    [gtopic('SCIENCE')],
  salute:     [gtopic('HEALTH')],
  sport:      [gtopic('SPORTS')],
};

function decode(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');
}
const strip = s => decode(s).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`, 'i')); return m ? m[1] : ''; };

function parseFeed(xml, feedUrl) {
  const channelTitle = strip(tag(xml, 'title'));
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>|<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  return blocks.map(b => {
    let link = strip(tag(b, 'link'));
    if (!link) { const m = b.match(/<link[^>]*href="([^"]+)"/i); link = m ? m[1] : ''; }
    let title = strip(tag(b, 'title'));
    let source = strip(tag(b, 'source')) || channelTitle.replace(/ - .*$/, '');
    // Google News mette la fonte in coda al titolo: "Titolo - Fonte"
    if (feedUrl.includes('news.google.com')) {
      const i = title.lastIndexOf(' - ');
      if (i > 0) { source = source || title.slice(i + 3); title = title.slice(0, i); }
    }
    const date = new Date(strip(tag(b, 'pubDate')) || strip(tag(b, 'published')) || strip(tag(b, 'updated')) || Date.now());
    let summary = strip(tag(b, 'description') || tag(b, 'summary'));
    if (feedUrl.includes('news.google.com')) summary = ''; // la descrizione di Google è solo un elenco di link
    if (summary.length > 260) summary = summary.slice(0, 257).replace(/\s\S*$/, '') + '…';
    return { title, link, source, summary, date: isNaN(date) ? new Date().toISOString() : date.toISOString() };
  }).filter(a => a.title && /^https?:\/\//.test(a.link));
}

async function fetchFeed(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < CACHE_MS) return hit.items;
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (NotizieApp RSS reader)' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const items = parseFeed(await res.text(), url);
  cache.set(url, { t: Date.now(), items });
  return items;
}

async function collect(urls) {
  const results = await Promise.allSettled(urls.map(fetchFeed));
  const seen = new Set();
  const all = results.flatMap(r => (r.status === 'fulfilled' ? r.value : []))
    .filter(a => { const k = a.title.toLowerCase().slice(0, 70); if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.date.localeCompare(a.date));
  const failed = results.filter(r => r.status === 'rejected').length;
  return { items: all.slice(0, 60), failed, total: urls.length };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  try {
    if (u.pathname === '/api/news') {
      const section = u.searchParams.get('section') || 'mondo';
      const city = (u.searchParams.get('city') || '').trim().slice(0, 60);
      let urls;
      if (section === 'locale') {
        if (!city) { res.writeHead(400); return res.end('{"error":"città mancante"}'); }
        urls = [gnews(city), gnews(`${city} cronaca`), gnews(`${city} comune`)];
      } else if (section === 'cerca') {
        const q = (u.searchParams.get('q') || '').trim().slice(0, 100);
        urls = q ? [gnews(q)] : [];
      } else urls = SECTIONS[section];
      if (!urls) { res.writeHead(404); return res.end('{"error":"sezione sconosciuta"}'); }
      const data = await collect(urls);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=120' });
      return res.end(JSON.stringify(data));
    }
    const file = path.join(__dirname, 'public', path.normalize(u.pathname === '/' ? '/index.html' : u.pathname));
    if (!file.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end('Non trovato'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
}).listen(PORT, () => console.log(`Notizie su http://localhost:${PORT}`));

module.exports = { parseFeed };
