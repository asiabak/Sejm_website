import json
from pathlib import Path
import pandas as pd

PLIK_PKW = "PKW_ALL_okregi.csv"
PLIK_GUS = "LUDN_CLEAN.csv"
PLIK_ANALIZA = "ANALIZA_gminy_komitety.csv"
PLIK_MAPA = "mapa_gminy.json"

PARTIE = {
    "SPRAWIEDLIWOŚĆ": "PiS",
    "KOALICJA OBYWATELSKA": "KO",
    "TRZECIA DROGA": "Trzecia Droga",
    "LEWICA": "Lewica",
    "KONFEDERACJA": "Konfederacja",
    "MNIEJSZOŚĆ NIEMIECKA": "Mniejszość Niemiecka",
}
WIEK = ["18_24", "25_34", "35_44", "45_54", "55_64", "65_plus"]
PLEC = ["ogol", "kobiety", "mezczyzni"]
DEMOGRAFIA = ["udzial_kobiet_pct"] + [
    f"udzial_{w}_{p}_pct" for w in WIEK for p in PLEC
]
WYMAGANE = ["Nazwa", "ludnosc_ogolem"] + DEMOGRAFIA


def wczytaj(plik: str) -> pd.DataFrame:
  df = pd.read_csv(plik, sep=";", dtype={"TERYT Gminy": str})
  df["TERYT Gminy"] = (
      df["TERYT Gminy"]
      .astype(str)
      .str.strip()
      .str.replace(r"\.0$", "", regex=True)
      .str.zfill(6)
  )
  return df


def krotka_nazwa(komitet: str) -> str:
  upper = komitet.upper()
  for fragment, nazwa in PARTIE.items():
    if fragment in upper:
      return nazwa
  return komitet


pkw = wczytaj(PLIK_PKW)
gus = wczytaj(PLIK_GUS)
pkw["Komitet"] = pkw["Komitet"].astype(str).str.strip().map(krotka_nazwa)
pkw["Glosy"] = pd.to_numeric(pkw["Glosy"], errors="coerce").fillna(0)

# Dzielnice Warszawy (1465xx) sumujemy do 146501
pkw.loc[pkw["TERYT Gminy"].str.startswith("1465"), "TERYT Gminy"] = "146501"
gus.loc[gus["TERYT Gminy"].str.startswith("1465"), "TERYT Gminy"] = "146501"

glosy = pkw.pivot_table(
    index="TERYT Gminy",
    columns="Komitet",
    values="Glosy",
    aggfunc="sum",
    fill_value=0,
)
glosy = glosy[glosy.sum(axis=1) > 0]
poparcie = glosy.div(glosy.sum(axis=1), axis=0) * 100

demo = gus.drop_duplicates("TERYT Gminy").set_index("TERYT Gminy")
braki = [k for k in WYMAGANE if k not in demo.columns]
if braki:
  raise SystemExit(
      f"Brak kolumn w {PLIK_GUS}: {braki}\nDostępne: {list(demo.columns)}"
  )

wspolne = poparcie.index.intersection(demo.index)
mapa = {}
for teryt in wspolne:
  d = demo.loc[teryt]
  wyniki = poparcie.loc[teryt].sort_values(ascending=False)
  komitety = {
      k: round(float(v), 2)
      for k, v in wyniki.items()
      if v > 0 or k in PARTIE.values()
  }
  mapa[teryt] = {
      "Nazwa": str(d["Nazwa"]),
      "ludnosc_ogolem": int(float(d["ludnosc_ogolem"])),
      **{k: round(float(d[k]), 2) for k in DEMOGRAFIA},
      "zwyciezca": str(wyniki.index[0]),
      "zwyciezca_pct": round(float(wyniki.iloc[0]), 2),
      "komitety": komitety,
  }

Path(PLIK_MAPA).write_text(
    json.dumps(mapa, ensure_ascii=False, allow_nan=False), encoding="utf-8"
)

dlugi = poparcie.stack().rename("poparcie_pct").reset_index()
dlugi = dlugi.merge(
    glosy.stack().rename("Glosy").reset_index(), on=["TERYT Gminy", "Komitet"]
)
dlugi.merge(gus.drop_duplicates("TERYT Gminy"), on="TERYT Gminy").to_csv(
    PLIK_ANALIZA, sep=";", index=False
)

print(f"Gminy w {PLIK_MAPA}: {len(mapa)}")
print("Kody z PKW bez demografii:", sorted(set(poparcie.index) - set(demo.index)))
print("Kody z demografią bez wyników:", len(set(demo.index) - set(poparcie.index)))

suma_wieku = demo.loc[wspolne, [f"udzial_{w}_ogol_pct" for w in WIEK]].sum(
    axis=1
)
zle = int((suma_wieku > 100.01).sum())
if zle:
  print(
      f"UWAGA: w {zle} gminach udziały grup wiekowych dają ponad 100% "
      f"(max: {suma_wieku.max():.2f}%)"
  )
else:
  print(
      f"OK: udziały grup wiekowych mieszczą się w 100% "
      f"(zakres: {suma_wieku.min():.2f}% – {suma_wieku.max():.2f}%)"
  )