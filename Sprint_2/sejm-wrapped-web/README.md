npm# Sejm Wrapped — web (Next.js)

Interaktywny dashboard analizy głosowań sejmowych w stylu „Spotify Wrapped”.
Przepisany z wersji desktopowej (Tkinter/`sejm_wrapped_gui.py`) na **Next.js + React + SVG**,
z naciskiem na nowoczesny wygląd i czytelny graf odległości partii.

## Uruchomienie

```bash
npm install
# skopiuj i uzupełnij klucz PCSS (zakładka Q&A):
cp .env.example .env   # potem edytuj .env i wpisz PCSS_API_KEY
npm run dev        # http://localhost:3000
# lub wersja produkcyjna:
npm run build && npm start
```

## Zakładki

1. **Twój Wrapped** — hot take'y z analizy głosowań w siatce kart (najczęściej ZA/PRZECIW,
   niespodziewane zbliżenia lewica–prawica, tematy dzielące izbę, najbliższe sojusze /
   najdalsze rozjazdy, dyscyplina klubów).
2. **Graf odległości** — interaktywny graf partii (SVG) z **symulacją siłową**, która unika
   nachodzenia węzłów i etykiet. Wybór kategorii, tryb „Całość / Bez koalicjantów”, klikalne
   węzły, panel szczegółów (profil ideowy, % ZA, najbliższe/dalsze relacje).
3. **Tematy** — każdy temat jako karta w tym samym formacie co zakładka 1 (podsumowanie LLM,
   liczba głosowań, najbliżej/najdalej, polaryzacja). Klik otwiera szczegóły + listę głosowań.
4. **Q&A** — zadawaj pytania o głosowania; odpowiedzi generuje LLM z API **PCSS** na bazie
   tych samych danych (tematy + głosowania końcowe nad ustawami) co pozostałe zakładki.
   RAG odpowie m.in. na pytania typu „jak zazwyczaj głosuje Lewica?” (zagregowany profil
   partii) albo „które partie głosowały za projektem X?” (wyniki każdego głosowania w
   rozbiciu na ugrupowania). Domyślny model: **DeepSeek-V4-Flash** (nadpisz przez
   `PCSS_MODEL` w `.env`).

## Dane

Pliki w `lib/data/` (skopiowane z katalogu Sprint_2):
- `analiza_pelna.json` — wnioski, koalicja, frekwencja, wstrzymania
- `graph_data.json` — graf odległości partii (20 kategorii)
- `opisy_partii_clean.json` — opisy partii (klasyfikacja profilu ideowego)
- `opisy_tematow_llm.json` — podsumowania LLM tematów
- `tematy_opisy.json` — głosowania przypisane do tematów

Logika wniosków (`lib/data.ts`) oraz silnik grafu (`lib/graph.ts`) są przepisane 1:1
z `sejm_wrapped_gui.py`. Aby podmienić dane, nadpisz pliki w `lib/data/` i przebuduj.

## Dane RAG (Q&A) — wyniki głosowań partii

Retrieval w zakładce Q&A opiera się o `lib/data/glosowania_koncowe.json` — te same
305 końcowych głosowań nad ustawami, na których oparta jest reszta strony, wzbogacone o
rozbicie głosów na wszystkie partie (`wyniki_ugrupowan`) i podsumowania zagregowanego
profilu głosowania każdej partii. Retrieval i budowa kontekstu przebiegają **po stronie
serwera** w `lib/qa.ts` (używanym przez `app/api/qa/route.ts`), dzięki czemu duży zbiór
danych nie jest pobierany przez przeglądarkę.

Pytania o **zgodność / podobieństwo partii** (np. „które partie głosują najbardziej
zgodnie?”) nie są rozwiązywane na wyrywkowych przykładach — do kontekstu dołączana jest
wtedy **pełna macierz podobieństwa wszystkich par partii** (z `graph_data.json`, miara
policzona na wszystkich 305 głosowaniach), a model odpowiada na jej podstawie.

## API Q&A (PCSS)

Endpoint PCSS to OpenAI-kompatybilny serwis `https://llm.hpc.psnc.pl/v1/chat/completions`
— ten sam, którego używają skrypty `Sprint_2` do wygenerowania danych strony. Konfiguracja
w `.env` (zob. `.env.example`): `PCSS_API_KEY` (klucz), `PCSS_API_URL` (adres),
`PCSS_MODEL` (model; domyślnie `DeepSeek-V4-Flash`). Aplikacja łączy się wyłącznie z PCSS —
bez OpenRouter czy innych dostawców.
