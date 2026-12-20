import json
import pandas as pd

PLIK_WEJSCIOWY = "ANALIZA_gminy_komitety.csv"
PLIK_WYJSCIOWY = "mapa_gminy.json"

df = pd.read_csv(PLIK_WEJSCIOWY, sep=";", dtype={"TERYT Gminy": str})
df["TERYT Gminy"] = (
    df["TERYT Gminy"]
    .astype(str)
    .str.strip()
    .str.replace(r"\.0$", "", regex=True)
    .str.zfill(6)
)

df_sorted = df.sort_values(
    ["TERYT Gminy", "Glosy"], ascending=[True, False]
)

zwyciezcy = (
    df_sorted.groupby("TERYT Gminy", as_index=False)
    .first()[["TERYT Gminy", "Komitet", "poparcie_pct"]]
    .rename(
        columns={
            "Komitet": "zwyciezca",
            "poparcie_pct": "zwyciezca_pct",
        }
    )
)

komitety_map: dict[str, dict[str, float]] = {}
if {"Komitet", "poparcie_pct"}.issubset(df.columns):
  for teryt, grp in df.groupby("TERYT Gminy"):
    grp_sorted = grp.sort_values("poparcie_pct", ascending=False)
    komitety_map[str(teryt)] = {
        str(row["Komitet"]): round(float(row["poparcie_pct"]), 2)
        for _, row in grp_sorted.iterrows()
        if pd.notna(row["poparcie_pct"])
    }

kol_demo = [
    "TERYT Gminy",
    "Nazwa",
    "ludnosc_ogolem",
    "udzial_kobiet_pct",
] + [
    c
    for c in df.columns
    if c.startswith("udzial_") and c != "udzial_kobiet_pct"
]

gminy_demo = df[kol_demo].drop_duplicates(subset=["TERYT Gminy"])
mapa_df = pd.merge(gminy_demo, zwyciezcy, on="TERYT Gminy", how="inner")

kol_float = mapa_df.select_dtypes(include="float").columns
mapa_df[kol_float] = mapa_df[kol_float].round(2)

slownik_gmin = mapa_df.set_index("TERYT Gminy").to_dict(orient="index")
for teryt, rekord in slownik_gmin.items():
  if teryt in komitety_map:
    rekord["komitety"] = komitety_map[teryt]

with open(PLIK_WYJSCIOWY, "w", encoding="utf-8") as f:
  json.dump(slownik_gmin, f, ensure_ascii=False, allow_nan=False)

print(f"Zapisano {PLIK_WYJSCIOWY} | liczba gmin:", len(slownik_gmin))