# Ár-figyelő (ajándéktervező)

- `lista.enc` – az „Ötlet” állapotú idei ajándékok listája (GitHub Action írja 4 óránként).
- `arak.enc` – a talált legjobb árak dátummal és időponttal (Claude ütemezett feladata írja).

Mindkét fájl AES-256-GCM-mel titkosított (`ARF_KULCS`), a nyilvános repóban olvashatatlan.
Az Action a találatokat a titkosított adatbázisba olvasztja (`autoPrice`, `autoShop`, `autoUrl`, `autoAt`);
a rögzített árat és linket nem módosítja.
