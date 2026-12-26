# Sitewise Palestine: methods and sources

Sitewise measures which businesses are found near which places across West Bank cities, with a 250 m circle around each one. It then finds streets in Nablus near a university that still have room for a café or a restaurant.

## 1. Sources

| Data | Date | Source | Used for | Licence |
|---|---|---|---|---|
| Business census | 2017 | PCBS 2017 Establishments Census, through the [PMA map service](https://maps.pma.ps/mapserver/rest/services/Statistics2017/PCBS_Establishments_2017/MapServer/0). [PCBS report](https://www.pcbs.gov.ps/media/lfsby0c5/book2384-2017.pdf). | Every business at its own point: 52,625 in the 15 cities, 10,849 of them in Nablus. | Attribution kept. PCBS and PMA do not state redistribution terms, so no single record is included here, only totals. |
| Businesses with a start year | 2017 | [PCBS_POI](https://maps.pma.ps/mapserver/rest/services/Statistics2017/PCBS_POI/MapServer/0), through the PMA map service. | Only to know which city a census point is in. | Same as above. Nothing from it is included. |
| Shops, landmarks and streets today | Dec 2026 | © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), through [Geofabrik](https://download.geofabrik.de/asia/israel-and-palestine.html) and [OpenFreeMap](https://openfreemap.org/). | Shops, landmarks, street names and the map. | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |
| Business pages today | Dec 2026 | [Overture Maps places](https://docs.overturemaps.org/guides/places/), release `2026-12-16.0`. | Shops missing from OpenStreetMap. | CDLA Permissive 2.0 |
| Building outlines | Dec 2026 | [Overture Maps buildings](https://docs.overturemaps.org/guides/buildings/), from OpenStreetMap and Microsoft. | The 3D map only. 544 of 27,874 have a recorded height; the rest take the median of the seven nearest. | ODbL 1.0 |
| Population | 2020 | [WorldPop](https://data.worldpop.org/GIS/Population/Global_2000_2020_Constrained/2020/BSGM/PSE/pse_ppp_2020_constrained.tif), 100 m. | People living within 500 m. | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Terrain | 30 m | [Copernicus GLO-30 DEM](https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N32_00_E035_00_DEM/Copernicus_DSM_COG_10_N32_00_E035_00_DEM.tif). | The hills on the 3D map. | Copernicus licence |

## 2. Why circles

Counting businesses per district or per map square has a known weakness, the **modifiable areal unit problem**: the answer depends on where the lines are drawn and how big the areas are.

Here every business is measured from its own point, with its own circle, so there are no lines to move. A circle still has a size, which is a choice. That is why a pattern must also show at 150, 200 and 300 m.

## 3. The question

Draw 250 m around each A. How often is there a B inside, compared with 250 m around other businesses of the same city that are just as busy?

- **A** is a university, mall, bank or money changer, hospital or clinic, pharmacy, petrol station, or law or engineering office. Buildings and campuses are measured from their edge.
- **B** is a café, restaurant, clothing shop, shoe shop or gym.
- **Just as busy** means the same step of businesses within 250 m in the 2017 census. Each step is about 40% more than the one before.
- **On the map today** asks whether B is there in December 2026. **New since 2017** asks the same only where the census had no B in the circle.

Busy places are compared with busy places because businesses gather. In Nablus a business has 660 others within 250 m on average. If they were spread evenly over the built area it would be 74 (Ripley's K at 250 m).

## 4. What counts as a pattern

12 pairs of a business and a kind of place were tested, each with both questions. A pattern must have all of these:

- at least 10 circles with both, in at least 5 cities, out of at least 15;
- `times` of at least 1.25, where `times` is the share near A over the usual share;
- q below 0.05 (Benjamini–Hochberg over every combination that could be tested);
- p below 0.05 again when places are also matched on how many other listings today's maps have there, so a well-mapped street does not look like a pattern;
- p below 0.05 with circles of 150, 200 and 300 m;
- `times` of at least 1.15 after removing any single city.

**Overlap.** Two circles that overlap say partly the same thing. They are treated as related by the share of the circle they have in common, which widens the uncertainty. The test was also tried 2,000 times on random places, spread out or clumped, where there is nothing to find. It raised a false alarm 1.4% to 6.4% of the time, close to the 5% it should stay under.

| Business | Near | Question | Circles | Share | Usual share | Times | q | Second check p | Result |
|---|---|---|---:|---:|---:|---:|---:|---:|---|
| Cafés | Mall | On the map today | 18 / 19 | 95% | 82% | 1.15 | 0.22 | 0.61 | No: weak, could be chance, second check, other circle sizes |
| Cafés | Mall | New since 2017 | 1 / 2 | 50% | 59% | 0.84 | – | – | Too few to test |
| Cafés | University | On the map today | 19 / 26 | 73% | 44% | 1.67 | 0.012 | 0.033 | **Kept** |
| Cafés | University | New since 2017 | 4 / 7 | 57% | 34% | 1.65 | – | – | Too few to test |
| Cafés | Law or engineering office | On the map today | 1613 / 1756 | 92% | 84% | 1.09 | 0.022 | 0.31 | No: weak, second check |
| Cafés | Law or engineering office | New since 2017 | 96 / 163 | 59% | 35% | 1.67 | 0.0015 | 0.36 | No: second check |
| Restaurants | University | On the map today | 25 / 26 | 96% | 62% | 1.55 | 0.0059 | 0.00026 | **Kept** |
| Restaurants | University | New since 2017 | 0 / 0 | – | – | – | – | – | Too few to test |
| Restaurants | Petrol station | On the map today | 62 / 94 | 66% | 61% | 1.08 | 0.28 | 0.52 | No: weak, could be chance, second check, other circle sizes |
| Restaurants | Petrol station | New since 2017 | 10 / 26 | 38% | 27% | 1.4 | – | – | Too few to test |
| Restaurants | Law or engineering office | On the map today | 1653 / 1756 | 94% | 90% | 1.04 | 0.093 | 0.26 | No: weak, could be chance, second check, other circle sizes |
| Restaurants | Law or engineering office | New since 2017 | 26 / 44 | 59% | 42% | 1.41 | 0.043 | 0.13 | No: second check, other circle sizes |
| Restaurants | Pharmacy | On the map today | 277 / 317 | 87% | 83% | 1.05 | 0.088 | 0.13 | No: weak, could be chance, second check, other circle sizes |
| Restaurants | Pharmacy | New since 2017 | 8 / 14 | 57% | 37% | 1.56 | – | – | Too few to test |
| Clothing | Pharmacy | On the map today | 235 / 317 | 74% | 69% | 1.07 | 0.088 | 0.43 | No: weak, could be chance, second check, other circle sizes |
| Clothing | Pharmacy | New since 2017 | 4 / 26 | 15% | 16% | 0.93 | – | – | Too few to test |
| Clothing | Hospital or clinic | On the map today | 70 / 93 | 75% | 60% | 1.25 | 0.067 | 0.21 | No: could be chance, second check, other circle sizes |
| Clothing | Hospital or clinic | New since 2017 | 5 / 18 | 28% | 19% | 1.46 | – | – | Too few to test |
| Clothing | Bank or money changer | On the map today | 173 / 216 | 80% | 79% | 1.02 | 0.44 | 0.88 | No: weak, could be chance, second check, other circle sizes |
| Clothing | Bank or money changer | New since 2017 | 6 / 20 | 30% | 18% | 1.7 | – | – | Too few to test |
| Shoes | Pharmacy | On the map today | 145 / 317 | 46% | 45% | 1.01 | 0.5 | 0.86 | No: weak, could be chance, second check, other circle sizes |
| Shoes | Pharmacy | New since 2017 | 10 / 104 | 10% | 12% | 0.83 | 0.75 | 0.92 | No: weak, could be chance, second check, other circle sizes |
| Gyms | Bank or money changer | On the map today | 88 / 216 | 41% | 37% | 1.09 | 0.33 | 0.34 | No: weak, could be chance, second check, other circle sizes |
| Gyms | Bank or money changer | New since 2017 | 17 / 84 | 20% | 17% | 1.16 | 0.44 | 0.51 | No: weak, could be chance, second check, other circle sizes |

Two patterns stay. "Too few to test" is not proof that a pattern is false. Most circles around banks and pharmacies already had a clothing shop in 2017, for example, so little is left to compare.

**Cafés near universities** pass everything. Leaving out any one city, they are still at least 1.52 times as common (p at most 0.017).

**Restaurants near universities** are weaker in one way. They lean on Hebron, which has 12 of the 26 campuses. Without it, 13 of 14 campuses have a restaurant within 250 m against a usual 78%, which is 1.19 times (p = 0.12). The limit of 1.15 without any single city was set so that this pattern stays.

The 12 pairs were picked from a wider search of much of the same data, over nine business types and thirteen kinds of place. So this is a stricter check of likely patterns and not a fresh discovery. Corrected for that whole search, the two would have q of 0.13 and 0.07 and would not pass 0.05.

The landmark list was checked by hand. A nameless pin in Nablus and a yeshiva tagged as a university were removed, and branches of Al-Quds Open University tagged as colleges were added. Campuses mapped as several buildings count as several circles, and the overlap rule above keeps them from counting as separate evidence.

A pattern says what is found near what, not why.

## 5. Openings in Nablus

Every named street in Nablus is checked every 10 m. A point fits a café or a restaurant when:

- it is within 250 m of a university, measured to the edge of the campus;
- none of that business is on today's maps within 125 m, and at most 3 are within 300 m. Where a campus has no such street, its quietest stretch is used instead. Only the new campus of An-Najah needs that: 4 cafés and 5 or 6 restaurants within 300 m;
- the 2017 census had none within 125 m;
- the street is busy enough: at least 30 businesses within 250 m in the 2017 census, or 12 places on today's maps.

Neighbouring points with the same reasons form a stretch of 40 to 150 m. There are 15: 10 for cafés and 5 for restaurants, near both campuses of An-Najah and near Al-Quds Open University. Right beside the new campus there are already many of both, so the page says so and gives the quieter street.

Places are ordered by how often businesses that busy have one within 250 m today, multiplied by `times`, and every campus is shown before one is repeated. That orders places. It is not a probability of success.

The census appears on the page only as totals around points 50 m apart, near the three campuses: how many businesses were within 250 m, and whether a café or restaurant was within 125 m.

## 6. Cleaning

- 2017: every record of the PCBS census with a point in one of the 15 cities. A city needs 200 records with a start year. Business types come from the ISIC code.
- 2026: OpenStreetMap through Geofabrik (ODbL) and Overture Maps places release `2026-12-16.0` (CDLA Permissive 2.0). Overture entries need a confidence of 0.5. Pages pinned with seven or more others to one point have no real address and are dropped. Entries of one type within 150 m are merged when their names match, also when one is in Arabic and the other in English. Contact details are never downloaded.
- Landmarks come from OpenStreetMap. Entries whose own name says they are something else are left out, and Nablus names are corrected by hand in the script.

## 7. Files

| File | What it holds |
|---|---|
| [patterns.csv](patterns.csv) | All 12 pairs with both questions and every check |
| [opportunities.csv](opportunities.csv) | The 15 streets, for a spreadsheet |
| [opportunities.geojson](opportunities.geojson) | The same streets as lines, for QGIS |
| patterns.json, spots.json | The same results, as the page reads them |
| study.json | Small areas of Nablus with their neighbourhood name, residents, slope and distance to a main road. It marks where Nablus ends, describes a place, and sorts streets when someone asks for more residents. No pattern depends on it |

## 8. Rebuild

The data in `public/` is ready to use. To rebuild it you need Python with NumPy and pyproj, plus curl, GDAL, DuckDB and Node.

1. `npm run patterns -- <folder>` downloads the sources, checks the patterns and finds the openings. Keep the folder out of the repository: it holds single census records.
2. The same command with `--false-alarms` at the end tries the test on random places.
3. `npm run map` rebuilds the street map and street names, and `npm run map:3d -- <folder>` the 3D buildings and terrain.

`study.json` is not rebuilt by these scripts.
