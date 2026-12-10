# Corsa

App per iPhone con il piano di corsa di Vittoria ed Ema: la seduta di oggi, la settimana, quanto si rispetta il piano e il diario.

File statici (HTML, CSS, JavaScript), senza compilazione, pubblicati con GitHub Pages. Si aggiunge alla Home da Safari (Condividi → Aggiungi alla schermata Home) e funziona anche offline con gli ultimi dati scaricati.

## Privacy

Il sito è pubblico, i dati no. `data/dati.enc.json` è cifrato con AES-GCM a 256 bit; la chiave si ricava dalla password con PBKDF2-SHA256 (300.000 iterazioni). La decifratura avviene solo sul telefono. Nel repo non ci sono mai i dati in chiaro né la password.

- Il primo accesso si fa con la password, oppure con il link di configurazione `…/#k=PASSWORD`: la parte dopo `#` non viene mai inviata al server e l'app la cancella subito dalla barra degli indirizzi.
- Sul telefono restano la password, la chiave derivata, l'atleta scelto e le sedute segnate a mano. «Dimentica la password» in fondo a ogni pagina le cancella.

## Aggiornare i dati

I dati in chiaro stanno in `corsa/app/dati.json` sul Drive di Ema, la password in un file locale sul Mac (mai nel repo). Dopo ogni allenamento:

```sh
node tools/cifra.mjs <percorso>/dati.json <percorso>/corsa-app-password
git add data/dati.enc.json && git commit -m "Dati: …" && git push
```

Lo script riusa il sale del file precedente, così sui telefoni la chiave già calcolata resta valida. L'app scarica il file nuovo a ogni apertura.

### Formato di `dati.json`

- `aggiornato`: data dell'ultimo aggiornamento.
- `atleti`: `{ id: { nome, fc_facile } }`; `fc_facile` è la soglia per dire se un facile è stato davvero facile.
- `gara`, `prossima_gara`, `ritmi`, `regole`, `consiglio` (`{ id: testo }`, il consiglio del coach in Oggi).
- `settimane`: `{ n, dal, al, tag }`, settimane da lunedì a domenica.
- `sedute`: il piano, una per giorno: `{ data, tipo, testo, nota?, km? }`. Tipi: `Q` qualità, `F` facile, `L` lungo, `G` gara, `P` Body Pump, `S` Body Step, `R` riposo. Pump e Step valgono solo per Vittoria; per Ema quei giorni sono «Libero».
- `sedute_atleta` (facoltativo): `{ chi: [ { data, tipo, testo, nota? } ] }`, sedute personali che per quell'atleta sostituiscono la seduta comune del giorno (es. il calcio di Ema, `tipo: "C"`, giorno variabile).
- `diario`: gli allenamenti fatti: `{ data, chi, tipo, titolo, seduta?, esito?, rispettato?, km?, durata?, ritmo?, ritmo_lavoro?, fc_media?, fc_max?, dettagli?, commento? }`. `seduta` è la data della seduta del piano a cui corrisponde (serve quando si sposta un allenamento); `esito` è `fatto` o `saltato`; `tipo: "X"` è un'attività extra (es. calcio) che non conta per il piano.

Una seduta conta come fatta se c'è una voce di diario collegata (o nello stesso giorno), oppure se è stata segnata a mano sul telefono.

## Aggiornare l'app

Dopo aver cambiato i file, aumenta `VERSION` in `sw.js` e in `js/app.js`: all'apertura successiva l'app si ricarica da sola.

Carattere: Barlow Condensed (SIL Open Font License).
