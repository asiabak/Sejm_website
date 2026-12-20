import re
import numpy as np
import pandas as pd

PLIK_WEJSCIOWY = "LUDN_2137_CTAB_20261216203421.csv"
PLIK_WYJSCIOWY = "LUDN_CLEAN.csv"
ROK = "2023"

df = pd.read_csv(PLIK_WEJSCIOWY, sep=";", dtype={"Kod": str})

# Ujednolicenie kodu BDL do 7 znaków z zerem wiodącym
df["Kod_7"] = (
    df["Kod"]
    .astype(str)
    .str.strip()
    .str.replace(r"\.0$", "", regex=True)
    .str.zfill(7)
)

# Tylko gminy (bez podjednostek typu 4 i 5)
jest_powiat_lub_gmina = df["Kod_7"].str[2:4] != "00"
jest_gmina = df["Kod_7"].str[4:6] != "00"
typ_gminy = df["Kod_7"].str[6].isin(["1", "2", "3"])

gminy = df[jest_powiat_lub_gmina & jest_gmina & typ_gminy].copy()
gminy["TERYT Gminy"] = gminy["Kod_7"].str[:6]

kol_metadane = {"Kod", "Nazwa", "Kod_7", "TERYT Gminy"}
kol_liczbowe = [c for c in gminy.columns if c not in kol_metadane]

for c in kol_liczbowe:
  s = (
      gminy[c]
      .astype(str)
      .str.strip()
      .str.replace(",", ".", regex=False)
      .str.replace(r"\s+", "", regex=True)
  )
  gminy[c] = pd.to_numeric(s, errors="coerce")


def kol_wieku(plec: str, przedzial: str) -> pd.Series:
  nazwa = f"{przedzial};{plec};{ROK};[osoba]"
  if nazwa not in gminy.columns:
    raise KeyError(f"Brak kolumny: {nazwa}")
  return gminy[nazwa].fillna(0)


def suma_65_plus(plec: str) -> pd.Series:
  """
  Sumuje wyłącznie rozłączne 5-letnie przedziały od 65 lat wzwyż,
  aby uniknąć podwójnego zliczania gotowych agregatów (np. '70+', 'ogółem').
  """
  dopuszczalne_65_plus = [
      "65-69",
      "70-74",
      "75-79",
      "80-84",
      "85 i więcej",
      "85+",
      "85-89",
      "90-94",
      "95-99",
      "100 i więcej",
  ]
  wybrane = [
      f"{p};{plec};{ROK};[osoba]"
      for p in dopuszczalne_65_plus
      if f"{p};{plec};{ROK};[osoba]" in gminy.columns
  ]
  if not wybrane:
    # Fallback regex: tylko 'XX-YY' lub 'XX i więcej' / 'XX+' dla XX >= 65
    wzorzec = re.compile(
        rf"^(6[5-9]|[7-9]\d|100)(-\d+| i więcej|\+);{re.escape(plec)};{ROK};\[osoba\]$"
    )
    wybrane = [c for c in gminy.columns if wzorzec.match(c)]

  if not wybrane:
    raise KeyError(f"Nie znaleziono kolumn 65+ dla płci: {plec}")

  return gminy[wybrane].fillna(0).sum(axis=1)


def licz_kategorie_wieku(plec: str) -> dict[str, pd.Series]:
  kat_18_24 = 0.4 * kol_wieku(plec, "15-19") + kol_wieku(plec, "20-24")
  kat_25_34 = kol_wieku(plec, "25-29") + kol_wieku(plec, "30-34")
  kat_35_44 = kol_wieku(plec, "35-39") + kol_wieku(plec, "40-44")
  kat_45_54 = kol_wieku(plec, "45-49") + kol_wieku(plec, "50-54")
  kat_55_64 = kol_wieku(plec, "55-59") + kol_wieku(plec, "60-64")
  kat_65_plus = suma_65_plus(plec)

  return {
      "18_24": kat_18_24,
      "25_34": kat_25_34,
      "35_44": kat_35_44,
      "45_54": kat_45_54,
      "55_64": kat_55_64,
      "65_plus": kat_65_plus,
  }


ludnosc_ogolem = kol_wieku("ogółem", "ogółem")
kobiety_ogolem = kol_wieku("kobiety", "ogółem")
mianownik = ludnosc_ogolem.replace(0, np.nan)

gminy["ludnosc_ogolem"] = ludnosc_ogolem
gminy["udzial_kobiet_pct"] = ((kobiety_ogolem / mianownik) * 100).fillna(0)

plec_map = {
    "ogółem": "ogol",
    "kobiety": "kobiety",
    "mężczyźni": "mezczyzni",
}

wybrane_kolumny = ["TERYT Gminy", "Nazwa", "ludnosc_ogolem", "udzial_kobiet_pct"]

for plec_bdl, sufiks in plec_map.items():
  kategorie = licz_kategorie_wieku(plec_bdl)
  for kat_nazwa, seria_liczebnosci in kategorie.items():
    nazwa_kol = f"udzial_{kat_nazwa}_{sufiks}_pct"
    gminy[nazwa_kol] = ((seria_liczebnosci / mianownik) * 100).fillna(0)
    wybrane_kolumny.append(nazwa_kol)

czyste_gus = gminy[wybrane_kolumny].copy()
czyste_gus["Nazwa"] = (
    czyste_gus["Nazwa"]
    .astype(str)
    .str.replace(r"\s*\([1-5]\)\s*$", "", regex=True)
    .str.strip()
)

czyste_gus.to_csv(PLIK_WYJSCIOWY, sep=";", index=False)
print(
    f"Zapisano {PLIK_WYJSCIOWY} | gmin: {czyste_gus['TERYT Gminy'].nunique()}"
)