# Notizie

Web app di notizie **locali** (scegli la tua città) e **dal mondo**, con sezioni Italia, Mondo,
Economia, Tecnologia, Scienza, Salute, Sport e una ricerca libera.
Le notizie arrivano dai feed RSS di Google News, ANSA e BBC; ogni titolo apre l'articolo sul sito della fonte.

## Avvio
Serve Node.js 18 o più recente. Nessuna dipendenza da installare.

    npm start

Poi apri http://localhost:3000.

Online la pagina è su GitHub Pages (cartella `docs`, sempre pronta) e chiede le notizie al server su Render. La città scelta viene ricordata nel browser.

## Pubblicarla online
Funziona così com'è su qualunque servizio che esegue Node (Render, Railway, Fly.io…):
comando di avvio `npm start`, la porta viene letta da `PORT`.
Dal telefono puoi poi usare "Aggiungi a schermata Home" per averla come un'app.

## Aggiungere fonti
Modifica l'oggetto `SECTIONS` in `server.js`: ogni sezione è un elenco di URL di feed RSS.
