# Sitewise Palestine

A Spatial Data Analysis class project by students **Shady Sawalha** and **Mohammad Sawalha**.

What business should you open in Nablus, and where?

**Live:** https://sitewise-palestine.onrender.com

Ask in English or Arabic, or tap a place on the 3D map. Sitewise answers with a business, a street, and the reason.

## How it works

1. **Find what repeats.** Draw a 250 m circle around every university in 15 West Bank cities and around 52,625 other businesses, and compare what is inside. Cafés and restaurants are found near universities more often than in places just as busy.
2. **Find where it is missing.** Walk the streets of Nablus near each university and keep those that still have room for a café or a restaurant.
3. **Answer.** The AI model reads the question and looks up these results. It writes the answer, but the businesses, places and reasons come from the analysis.

| Near universities | Have one within 250 m | In places just as busy |
|---|---:|---:|
| Cafés | 19 of 26 (73%) | 44% |
| Restaurants | 25 of 26 (96%) | 62% |

[Methods and sources](public/palestine/methods.md) has the checks, the limits and the result tables, including a file for QGIS.

## Run it

Needs Node 22 or newer.

```bash
npm install
cp .env.example .env   # add your OpenAI key
npm run dev            # http://127.0.0.1:5173
```

It also works without a key, with short ready-made answers.

## Who answers

Choose with the button at the top of the page.

| Choice | Key |
|---|---|
| OpenAI (default) | `OPENAI_API_KEY` in `.env`, on the server only |
| OpenRouter | The visitor's own key. It stays in their tab and goes straight to OpenRouter |
| Ollama or LM Studio | None. The model runs on your computer and needs tool support |
| No AI | None |

To use Ollama, let the page in when you start it:

```bash
OLLAMA_ORIGINS=http://127.0.0.1:5173 ollama serve
```

In LM Studio, start the server and turn on CORS.

## What is where

| Folder | What it holds |
|---|---|
| `src/` | The page, the map, and the lookups every answer goes through |
| `server/` | Serves the page and the AI chat |
| `scripts/` | The analysis (`patterns.py`, `spots.mjs`) and the map files (`places.mjs`, `map3d.py`) |
| `public/palestine/` | Results and methods |
| `public/palestine-map/` | The offline map of Nablus |
| `tests/` | Tests for the analysis results, the chat, the server and the page |

## Test

```bash
npm test
npm run build
npx playwright install chromium                # once
PORT=5431 OPENAI_API_KEY= node server/app.js   # in a second terminal
npm run test:ui
```

## Deploy

The Dockerfile runs anywhere. `render.yaml` sets it up on Render: add `OPENAI_API_KEY` there. On Render the shared key is limited to 20 questions a minute and 150 a day.

## Sources

PCBS 2017 census through PMA · © OpenStreetMap contributors (ODbL) · Overture Maps Foundation (CDLA Permissive 2.0) · WorldPop 2020 (CC BY 4.0) · Buildings: Overture Maps, OpenStreetMap and Microsoft (ODbL) · Copernicus GLO-30 DEM.
