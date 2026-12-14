# Julquiz – Vem bor här?

Ett quizsystem där alla är med via mobilen genom att scanna en QR-kod. Ida bygger quizzet i webbläsaren, TV:n visar frågorna och mobilerna fungerar som svarsknappar.

**Sex frågetyper:** Vem bor här? (bilder från ett hem, välj bland fyra namn eller skriv namnet), flerval, sant eller falskt, gissa siffran, rätt ordning och skriv svaret.

**Så går kvällen till:** Alla går med via QR-koden och tar en julselfie med filter (tomte, alv, ren, julgran eller Lucia). Först ställs alla frågor, utan att någon får veta rätt svar eller poäng. Sedan rättar ni tillsammans, en fråga i taget, och mobilerna plingar vid rätt svar och buar vid fel. Sist trycker Ida på **Presentera vinnaren**: trumvirvel, trean, tvåan och vinnaren med sin selfie. Efteråt kan hon visa allas selfies.

Appen består bara av statiska filer, så det finns ingen server att sköta. Svaren skickas via Firebase (gratisnivån), och sidan ligger på GitHub Pages.

---

## Så hänger det ihop

| Sida | Vem | Vad |
|---|---|---|
| `index.html` | Ida | Bygg quizzet, testa det och starta det |
| `host.html` | Ida, på festen | Programledarvy med Nästa-knapp, facit och ställning |
| `screen.html` | TV:n | QR-kod, frågor, rätt svar, ställning och vinnare |
| `play.html` | Alla | Mobilen: välj namn och svara (i mobilläget även bilder, rätt svar och vinnare) |

**Storskärmsläget (standard):** bilderna laddas aldrig upp. De sparas bara i webbläsaren på datorn där quizzet byggs, och storskärmen hämtar dem därifrån. Mobilerna får bara svarsknapparna.

**Mobilläget:** finns det ingen storskärm väljer Ida **📱 Alla ser på mobilen** i programledarvyn. Då skickas bilderna, nedskalade, till Firebase så att varje mobil kan visa dem. Det sker först när hon slår på mobilläget, och de raderas med knappen **Radera selfies och bilder** efter festen.

---

## Steg 1: Firebase (cirka 10 minuter, görs en gång)

1. Gå till https://console.firebase.google.com och skapa ett projekt, till exempel `julquiz`. Google Analytics behövs inte.
2. Välj **Databases & Storage → Realtime Database → Create database**. Välj platsen **Belgium (europe-west1)** och starta i **locked mode**.
3. Öppna fliken **Rules**, ersätt allt med innehållet i `database.rules.json` och tryck **Publish**. Gör om det här steget varje gång `database.rules.json` har ändrats.
4. Gå till **Project settings** (kugghjulet), rulla ner till **Your apps** och klicka på webbikonen `</>`. Registrera appen; Firebase Hosting behövs inte.
5. Kopiera objektet `firebaseConfig` och klistra in det i `config.js` i stället för `null`. Kontrollera att `databaseURL` finns med. Saknas den kopierar du adressen överst på Realtime Database-sidan.

Gratisnivån (Spark) kräver inget betalkort. Den tillåter **100 samtidiga uppkopplingar**, och varje mobil räknas som en. Storskärmen och Idas dator räknas också.

## Steg 2: Lägg upp på GitHub Pages

1. Skapa ett nytt **publikt** repo på GitHub, till exempel `julquiz`.
2. Lägg upp alla filer i den här mappen, antingen med **Add file → Upload files** eller med git.
3. Gå till **Settings → Pages**. Under **Source** väljer du **Deploy from a branch**, sedan `main` och `/ (root)`, och sparar.
4. Efter en minut ligger quizzet på `https://DITT-NAMN.github.io/julquiz/`.

För att uppdatera appen ändrar du filerna i repot. Sidan uppdateras automatiskt.

## Steg 3: Typsnittet Publik

Appen använder Publik automatiskt om det är **installerat på datorn**. Därför ser TV:n och Idas dator rätt ut om de är SVT-datorer med Publik. Mobilerna saknar Publik och får Inter som reserv, som ser snarlik ut.

Publik i mobilerna kräver att typsnittsfilerna läggs i `fonts/`, som `Publik-Regular.woff2` och `Publik-Bold.woff2` (gärna även `Publik-Medium.woff2` och `Publik-Black.woff2`). **Men:** ett publikt repo på GitHub Pages gör filerna nedladdningsbara för vem som helst. Kolla med SVT om licensen tillåter det innan du lägger upp dem.

Kritbokstäverna använder Cabin Sketch, ett fritt typsnitt (OFL-licens) som ligger med i `fonts/`.

---

## Idas guide: bygg quizzet

1. Öppna sidan och tryck **Nytt quiz**.
2. **Deltagare och inställningar:** skriv ett namn per rad. Listan blir både det man väljer sig själv i på mobilen och svarsalternativen i Vem bor här-frågorna.
3. **Lägg till frågor** i vänsterkolumnen:
   - **Vem bor här?** Välj vem som bor där och dra in en till fyra bilder, eller klistra in dem med Ctrl+V. Saknar någon en insidebild? Ta en skärmdump från Google Street View och markera den som **Ute**. Med **Kritpil** skriver du till exempel *OVÄNTAD!* med en handritad pil mot en detalj i bilden. Svarsalternativen fylls i automatiskt med tre andra namn, och du kan byta eller slumpa nya.
   - **Flerval**, **Sant eller falskt**, **Gissa siffran** och **Rätt ordning** kan alla ha en bild.
4. Tryck **Testa** för att köra hela quizzet i webbläsaren. I programledarvyn öppnar du **+ Testmobil** några gånger och **Storskärmen**.
5. Allt sparas automatiskt i webbläsaren. **Exportera quizfil** ger en säkerhetskopia. Importera den på en annan dator om quizzet ska köras där.

> Tips: Testa på samma dator och i samma webbläsare som ska användas på festen. Ett quiz som byggts i Chrome finns inte i Safari.

## På festen (15 december)

### Utan storskärm (mobilläget)

1. Öppna quizzet på Idas dator och tryck **Starta ▶**.
2. Välj **📱 Alla ser på mobilen** överst i programledarvyn. Vänta tills det står **✓ Bilderna finns i mobilerna** (tar någon minut med många bilder).
3. Alla scannar QR-koden direkt från Idas datorskärm, eller får länken i en chatt, och väljer sitt namn.
4. Ida trycker **Nästa** som vanligt. Varje mobil visar hemmets bilder (svep mellan dem), frågan och svarsknapparna. Vid rättningen visas bilderna igen med ”NAMN bor här!”, hur många som hade rätt, och till sist pallen med selfies och vinnaren.
5. Mobilerna sköter ljudet själva. Be alla ha ljudet på.

Knappen kan växlas när som helst, även mitt i quizzet. Mobilerna byter vy direkt.

### Med storskärm

1. Koppla Idas dator till TV:n som **utökad skärm**, alltså inte speglad.
2. Öppna quizzet och tryck **Starta ▶**. Programledarvyn öppnas.
3. Tryck **Öppna storskärmen**, dra fönstret till TV:n och tryck **F** för helskärm.
4. Alla scannar QR-koden och väljer sitt namn.
5. Ida trycker **Nästa** (eller mellanslag) genom kvällen. Programledarvyn visar facit och vilka som har svarat. Poängen är dolda tills hon kryssar i *Visa poäng*.
6. Efter sista frågan kommer **Dags att rätta!** För varje fråga visas först frågan och sedan, när Ida trycker igen, rätt svar. Skrivna svar godkänner Ida i programledarvyn innan hon visar rätt svar. Hon klickar på ett svar för att växla mellan rätt och fel.
7. När allt är rättat trycker hon på **Presentera vinnaren**, och efter det **Visa allas selfies**.
8. När festen är slut trycker hon på **Radera selfies och bilder**.

**Ljud:** Storskärmen spelar trumvirvel och fanfar. Klicka en gång i storskärmsfönstret (eller tryck F för helskärm), så slås ljudet på. Mobilerna plingar och buar vid rättningen. Be alla ha ljudet på.

**Kan skärmen bara speglas?** Öppna i stället länken *storskärmen med tangentbordsstyrning* i programledarvyn och styr med mellanslag direkt på TV-bilden. Facit visas aldrig där innan svaret avslöjas.

**Gör en generalrepetition några dagar innan** med två, tre riktiga mobiler över riktigt nät, gärna i lokalen.

---

## Poäng

- **Vem bor här, flerval och sant eller falskt:** rätt svar ger 500–1 000 poäng. Ju snabbare, desto fler.
- **Gissa siffran:** exakt rätt ger 1 000 poäng. Annars får den som är närmast 1 000, tvåan 750, trean 500 och fyran 250.
- **Rätt ordning:** helt rätt ger 500–1 000 beroende på tid. Delvis rätt ger lite poäng för varje sak på rätt plats.
- **Skriv svaret / skriv namnet:** rätt svar ger 500–1 000 poäng beroende på tid. Små stavfel godkänns automatiskt. I Vem bor här räcker förnamnet, så länge ingen annan på listan har samma förnamn.
- **Den som bor i hemmet** ser exakt samma skärm som alla andra, så ingen kan tjuvkika. Hen kan svara som vanligt, men svaret räknas inte, och hen får varken plus eller minus på den frågan. Det fungerar när personen har valt sitt namn från listan.

## Meme-ljud (ljudbanken)

Under **Deltagare och inställningar → Ljud vid rättningen** kan Ida dra in egna ljudfiler i tre grupper: *Rätt svar*, *Nästan rätt* och *Fel svar*. Filerna ska vara MP3, max 400 kB per ljud. Vid rättningen slumpar varje mobil bland ljuden i gruppen. Tomma grupper får de inbyggda ljuden (pling och sorglig trombon).

Gratis och lagliga versioner av de klassiska meme-ljuden finns på **pixabay.com/sound-effects** och **freesound.org** (filtrera på licensen *CC0*). Sök till exempel på *vine boom*, *bruh*, *airhorn*, *metal pipe*, *sad violin* och *ba dum tss*. Hämta inte klipp ur låtar, filmer eller tv-program, eftersom de är upphovsrättsskyddade.

Ljuden följer med automatiskt när Ida trycker **Starta**. Lägger hon till ljud efteråt måste hon starta ett nytt spel för att de ska komma med.

## Bilderna

Varje bild i Vem bor här kan visas på två sätt. Ändra för en bild i taget i redigeringsläget:
- **Hela bilden** (standard): allt syns, och en suddig kopia av bilden fyller ut kanterna. Bra för stående mobilbilder.
- **Fyll rutan:** bilden täcker hela rutan. Dra i förhandsvisningen för att välja utsnitt, och zooma med reglaget eller scrollhjulet.

I mobilläget visas varje bild för sig, och man sveper mellan dem. Kritpilarna och utsnitten följer med.

## Selfies

Selfien tas med framkameran när man går med. Den går inte att välja från mobilens bilder. Bilderna sparas i Firebase tills Ida trycker på **Radera selfies och bilder** efter festen. Säger någon nej till kameran kan hen hoppa över och få en bokstavsbricka i stället.

## Om något krånglar

- **En mobil dog eller laddades om:** öppna länken igen och välj samma namn. Mobilen frågar ”Är det du?” och personen fortsätter med sina poäng.
- **Någon valde fel namn:** tryck *Fel namn?* i mobilen medan quizzet väntar på start. Ida kan också ta bort en spelare med ✕ i ställningen.
- **Tiden räcker inte:** tryck **+10 s** i programledarvyn (eller `+`).
- **Kameran startar inte:** sidan måste öppnas via https (GitHub Pages) och kameran måste tillåtas. På iPhone gör man det under Inställningar → Safari → Kamera.
- **Ingen plingar:** be alla trycka på **🔊 Slå på ljudet** i mobilen. På iPhone kan tyst läge ibland stänga av ljudet.
- **Allt behöver nollställas:** **Börja om** nollställer poängen men behåller spelarna.
- **”Firebase svarar inte”:** kontrollera `databaseURL` i `config.js` och att reglerna är publicerade.
- **Bilderna syns inte i mobilerna (mobilläget):** kontrollera att det står ✓ Bilderna finns i mobilerna i programledarvyn. Programledarvyn måste vara öppen på datorn där quizzet byggdes, eftersom bilderna skickas därifrån.
- **”Bilden finns inte på den här datorn”:** storskärmen måste köras i samma webbläsare som quizzet byggdes i, eller så importerar du quizfilen först.

## Filer

```
index.html, host.html, screen.html, play.html
config.js               ← Firebase-inställningen
database.rules.json     ← säkerhetsregler att klistra in i Firebase
css/                    ← utseende (base = färger och typsnitt)
js/engine.js            ← spelets logik och poängräkning
js/store.js             ← Firebase + testläge
js/idb.js               ← lokal lagring av quiz och bilder
js/admin.js, host.js, screen.js, play.js
js/visuals.js           ← kritat hus, kritpilar och bildmosaik
js/selfie.js            ← kamera och julfilter
js/sound.js             ← pling, buu, trumvirvel och fanfar
vendor/                 ← Firebase SDK och QR-kodsgenerator
fonts/                  ← Cabin Sketch och Inter (OFL), plus eventuellt Publik
```
