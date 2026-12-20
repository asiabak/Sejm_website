import geopandas as gpd

gdf = gpd.read_file("granice/A03_Granice_gmin.shp")

gdf["TERYT"] = (
    gdf["JPT_KOD_JE"]
    .astype(str)
    .str.strip()
    .str.replace(r"\.0$", "", regex=True)
    .str[:6]
    .str.zfill(6)
)

# Agregacja dzielnic Warszawy
gdf["TERYT"] = gdf["TERYT"].str.replace(r"^1465\d{2}$", "146501", regex=True)
gdf = gdf.dissolve(by="TERYT", as_index=False)
gdf.loc[gdf["TERYT"] == "146501", "JPT_NAZWA_"] = "Warszawa"

# Układ WGS84 + uproszczenie geometrii pod Leaflet
gdf = gdf.to_crs(epsg=4326)
gdf["geometry"] = gdf["geometry"].simplify(
    tolerance=0.001, preserve_topology=True
)

gdf = gdf[["TERYT", "JPT_NAZWA_", "geometry"]].rename(
    columns={"JPT_NAZWA_": "Nazwa"}
)
gdf = gdf[gdf["geometry"].notna() & ~gdf["geometry"].is_empty]

gdf.to_file("gminy_geo.json", driver="GeoJSON")
print("Gotowe! Liczba poligonów gmin:", len(gdf))