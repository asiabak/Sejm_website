import glob
import os
import pandas as pd

FOLDER_PKW = "wyniki_gl_na_kandydatow_po_gminach_sejm_csv"
PLIK_WYJSCIOWY = "PKW_ALL_okregi.csv"

kolumny_gminy = [
    "TERYT Gminy",
    "Gmina",
    "Powiat",
    "Województwo",
    "Liczba komisji",
    "Liczba uwzględnionych komisji",
]


def wczytaj_csv_pkw(sciezka: str) -> pd.DataFrame:
  for enc in ("utf-8-sig", "utf-8", "cp1250"):
    try:
      return pd.read_csv(
          sciezka, sep=";", dtype={"TERYT Gminy": str}, encoding=enc
      )
    except UnicodeDecodeError:
      continue
  return pd.read_csv(sciezka, sep=";", dtype={"TERYT Gminy": str})


pliki = sorted(glob.glob(os.path.join(FOLDER_PKW, "*.csv")))
if not pliki:
  raise FileNotFoundError(
      f"Nie znaleziono żadnych plików CSV w folderze: {FOLDER_PKW}"
  )

lista_ramek = []

for plik in pliki:
  df = wczytaj_csv_pkw(plik)
  if "TERYT Gminy" not in df.columns:
    raise KeyError(f"Brak kolumny 'TERYT Gminy' w pliku: {plik}")

  teryt = (
      df["TERYT Gminy"]
      .astype(str)
      .str.strip()
      .str.replace(r"\.0$", "", regex=True)
  )
  maska_teryt = teryt.str.fullmatch(r"\d{1,6}")
  df = df[maska_teryt].copy()
  df["TERYT Gminy"] = teryt[maska_teryt].str.zfill(6)
  df["Plik_okreg"] = os.path.basename(plik)

  id_vars = [c for c in kolumny_gminy if c in df.columns] + ["Plik_okreg"]
  value_vars = [c for c in df.columns if c not in id_vars]

  df_long = df.melt(
      id_vars=id_vars,
      value_vars=value_vars,
      var_name="Kandydat_i_Komitet",
      value_name="Glosy",
  )

  podzial = (
      df_long["Kandydat_i_Komitet"]
      .astype(str)
      .str.rsplit(" - ", n=1, expand=True)
  )
  df_long["Kandydat"] = podzial[0].str.strip()
  df_long["Komitet"] = (
      podzial[1].fillna("NIEZNANY_KOMITET").str.strip()
      if 1 in podzial.columns
      else "NIEZNANY_KOMITET"
  )

  df_long["Glosy"] = pd.to_numeric(
      df_long["Glosy"]
      .astype(str)
      .str.replace(r"\s+", "", regex=True)
      .str.replace(",", ".", regex=False),
      errors="coerce",
  ).fillna(0)

  df_long = df_long.drop(columns=["Kandydat_i_Komitet"])
  lista_ramek.append(df_long)

wynik = pd.concat(lista_ramek, ignore_index=True)
wynik.to_csv(PLIK_WYJSCIOWY, sep=";", index=False)
print(
    f"Zapisano {PLIK_WYJSCIOWY} | wierszy: {len(wynik)} | plików: {len(pliki)}"
)