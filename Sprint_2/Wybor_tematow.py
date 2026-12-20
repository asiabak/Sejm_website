import json
import os
import re
import time
from typing import Any, Dict, List

import requests
from dotenv import load_dotenv

load_dotenv(dotenv_path="../Secrets/.env")
API_KEY = os.getenv("PCSS")

MODEL_NAME = "Qwen3.5-397B-A17B"
PROCEDURAL_CATEGORY = "Procedury i sprawy techniczne"

CATEGORIES: List[str] = [
    "Podatki i finanse publiczne",
    "Gospodarka i rynek pracy",
    "Polityka społeczna i rodzina",
    "Ochrona zdrowia",
    "Edukacja",
    "Nauka i szkolnictwo wyzsze",
    "Ustrój i funkcjonowanie państwa",
    "Samorząd terytorialny",
    "Bezpieczeństwo i obronność",
    "Energia, klimat i środowisko",
    "Rolnictwo i wieś",
    "Infrastruktura i transport",
    "Cyfryzacja i media",
    "Polityka zagraniczna",
    "Migracje",
    "Unia Europejska",
    "Kultura",
    "Prawa obywatelskie",
    "Turystyka",
    PROCEDURAL_CATEGORY,
]


def build_messages(
    record_text: str,
    categories: List[str] = CATEGORIES,
    max_categories: int = 3,
    domain_hint: str = "sprawy publiczne, prawne, gospodarcze i społeczne",
) -> List[Dict[str, str]]:
    cats_formatted = "\n".join(f'- "{c}"' for c in categories)
    system_prompt = (
        f"Jesteś precyzyjnym analitykiem klasyfikującym głosowania parlamentarne ({domain_hint}).\n"
        f"Oceń, czy głosowanie dotyczy istotnej sprawy merytorycznej, czy to czysta "
        f"procedura/administracja, i przypisz od 1 do {max_categories} pasujących kategorii "
        "(od najważniejszej).\n"
        "ZASADY:\n"
        '1. Zwróć WYŁĄCZNIE poprawny JSON: {"istotne": "1" lub "0", "kategorie": ["..."]}.\n'
        '2. "istotne" = "1": sprawy merytoryczne o realnym wpływie na społeczeństwo, '
        "gospodarkę, prawo, instytucje lub bezpieczeństwo.\n"
        '3. "istotne" = "0": czysta administracja, porządek obrad, przerwa, wybór '
        "lub zmiana składu, sprawy techniczne, redakcyjne lub drobne zmiany "
        "formalne bez realnego wpływu merytorycznego.\n"
        f'4. Każdy element tablicy "kategorie" musi być dokładnie jednym z napisów:\n{cats_formatted}\n'
        f'5. Podaj od 1 do {max_categories} kategorii (bez duplikatów), ustawionych '
        "od najlepiej dopasowanej / głównej do pobocznych.\n"
        f'6. Gdy "istotne" = "0", zwróć ["{PROCEDURAL_CATEGORY}"], chyba że '
        "rekord wprost dotyczy konkretnego obszaru z listy."
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": record_text},
    ]


def query_llm(
    messages: List[Dict[str, str]],
    model_name: str = MODEL_NAME,
    retries: int = 3,
    timeout: int = 120,
) -> str:
    if not API_KEY:
        raise ValueError("Brak klucza PCSS w środowisku.")

    url = "https://llm.hpc.psnc.pl/v1/chat/completions"
    headers = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}
    payload = {"model": model_name, "messages": messages, "temperature": 0.1}

    for attempt in range(1, retries + 1):
        try:
            resp = requests.post(url, headers=headers, json=payload, timeout=timeout)
            if resp.status_code == 200:
                choices = resp.json().get("choices") or []
                return choices[0].get("message", {}).get("content", "") if choices else ""
            print(f"[{model_name} | Próba {attempt}/{retries}] Błąd {resp.status_code}: {resp.text}")
        except requests.exceptions.RequestException as exc:
            print(f"[{model_name} | Próba {attempt}/{retries}] Błąd połączenia/timeout: {exc}")

        if attempt < retries:
            time.sleep(2.0 * attempt)

    return ""


def parse_reply(
    raw_text: str,
    categories: List[str] = CATEGORIES,
    max_categories: int = 3,
) -> Dict[str, Any]:
    if not raw_text:
        return {"istotne": "", "kategorie": []}

    without_think = re.sub(r"<think>.*?</think>", "", raw_text, flags=re.DOTALL | re.IGNORECASE).strip()
    cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", without_think, flags=re.MULTILINE).strip()
    match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
    try:
        data = json.loads(match.group(0) if match else cleaned)
    except json.JSONDecodeError:
        return {"istotne": "", "kategorie": []}

    if not isinstance(data, dict):
        return {"istotne": "", "kategorie": []}

    cat_map = {c.lower(): c for c in categories}
    raw_cats = data.get("kategorie")
    if isinstance(raw_cats, list):
        candidates = raw_cats
    elif isinstance(raw_cats, str) and raw_cats.strip():
        candidates = [part.strip() for part in raw_cats.split(",")]
    elif data.get("kategoria"):
        candidates = [data.get("kategoria")]
    else:
        candidates = []

    kategorie: List[str] = []
    seen = set()
    for item in candidates:
        mapped = cat_map.get(str(item).strip().lower(), "")
        if mapped and mapped not in seen:
            seen.add(mapped)
            kategorie.append(mapped)
            if len(kategorie) >= max_categories:
                break

    raw_ist = str(data.get("istotne", "")).strip().lower()
    if raw_ist in {"1", "true", "tak", "yes"}:
        istotne = "1"
    elif raw_ist in {"0", "false", "nie", "no"}:
        istotne = "0"
    else:
        istotne = ""

    if not kategorie and istotne == "0":
        kategorie = [PROCEDURAL_CATEGORY]

    if kategorie == [PROCEDURAL_CATEGORY]:
        istotne = "0"
    elif kategorie and not istotne:
        istotne = "1"

    return {"istotne": istotne, "kategorie": kategorie}


def is_valid_result(parsed: Dict[str, Any], categories: List[str] = CATEGORIES) -> bool:
    ist = parsed.get("istotne")
    kats = parsed.get("kategorie")
    return (
        ist in {"0", "1"}
        and isinstance(kats, list)
        and len(kats) > 0
        and all(c in categories for c in kats)
    )


def build_record_text(record: Dict[str, Any], fields: List[str], max_chars: int = 1500) -> str:
    lines: List[str] = []
    for field in fields:
        val = record.get(field)
        if val is None:
            continue
        text_val = str(val).strip()
        if text_val:
            lines.append(f"{field}: {text_val}")
    return "\n".join(lines)[:max_chars]


def load_records(input_json: str) -> List[Dict[str, Any]]:
    with open(input_json, "r", encoding="utf-8") as f:
        data = json.load(f)

    if isinstance(data, list):
        return [item for item in data if isinstance(item, dict)]
    if isinstance(data, dict):
        for key in ("records", "data", "votings", "items"):
            if isinstance(data.get(key), list):
                return [item for item in data[key] if isinstance(item, dict)]
    raise ValueError("Nieobsługiwana struktura JSON — oczekiwano listy obiektów głosowań.")


def classify_topics_json(
    input_json: str,
    output_json: str,
    id_field: str = "id",
    text_fields: List[str] = None,
    categories: List[str] = CATEGORIES,
    max_categories: int = 3,
    save_every: int = 10,
    sleep_sec: float = 0.15,
) -> List[Dict[str, Any]]:
    if text_fields is None:
        text_fields = ["temat_projektu", "temat_glosowania", "opis", "typ_dokumentu"]

    records = load_records(input_json)
    progress_path = os.path.splitext(output_json)[0] + "_progress.json"

    saved_map: Dict[str, Dict[str, Any]] = {}
    if os.path.exists(progress_path):
        with open(progress_path, "r", encoding="utf-8") as f:
            prev_data = json.load(f)
            if isinstance(prev_data, dict):
                for rec_id, info in prev_data.items():
                    if isinstance(info, dict):
                        raw_k = info.get("kategorie")
                        if not isinstance(raw_k, list):
                            raw_k = [info.get("kategoria")] if info.get("kategoria") else []
                        clean_k = [c for c in raw_k if c in categories][:max_categories]
                        cand = {
                            "istotne": str(info.get("istotne", "")),
                            "kategorie": clean_k,
                        }
                        if is_valid_result(cand, categories):
                            saved_map[str(rec_id)] = cand

    unique_records: List[Dict[str, Any]] = []
    seen_ids = set()
    for rec in records:
        rec_id = str(rec.get(id_field, "")).strip()
        if rec_id and rec_id not in seen_ids:
            seen_ids.add(rec_id)
            unique_records.append(rec)

    text_cache: Dict[str, Dict[str, Any]] = {}
    for rec in unique_records:
        rec_id = str(rec.get(id_field, "")).strip()
        if rec_id in saved_map:
            t = build_record_text(rec, text_fields)
            if t:
                text_cache[t] = saved_map[rec_id]

    total = len(unique_records)
    processed_new = 0

    for i, rec in enumerate(unique_records):
        rec_id = str(rec.get(id_field, "")).strip()
        if rec_id in saved_map:
            continue

        record_text = build_record_text(rec, text_fields)
        if not record_text:
            saved_map[rec_id] = {"istotne": "0", "kategorie": [PROCEDURAL_CATEGORY]}
            continue

        if record_text in text_cache:
            parsed = text_cache[record_text]
            saved_map[rec_id] = parsed
            print(
                f"[{i + 1}/{total}] {rec_id} (z cache) -> istotne={parsed['istotne']!r}, kategorie={parsed['kategorie']!r}"
            )
            continue

        raw = query_llm(build_messages(record_text, categories, max_categories=max_categories))
        parsed = parse_reply(raw, categories, max_categories=max_categories)

        if is_valid_result(parsed, categories):
            saved_map[rec_id] = parsed
            text_cache[record_text] = parsed
            processed_new += 1
        else:
            print(f"[UWAGA] Nie sparsowano JSON-a dla {rec_id}. Surowa odpowiedź: {raw!r}")

        print(
            f"[{i + 1}/{total}] {rec_id} -> istotne={parsed['istotne']!r}, kategorie={parsed['kategorie']!r}"
        )

        if processed_new > 0 and (processed_new % save_every == 0 or (i + 1) == total):
            with open(progress_path, "w", encoding="utf-8") as f:
                json.dump(saved_map, f, ensure_ascii=False, indent=2)
            print(f"--- Zapisano postęp ({i + 1}/{total}) ---", flush=True)

        time.sleep(sleep_sec)

    with open(progress_path, "w", encoding="utf-8") as f:
        json.dump(saved_map, f, ensure_ascii=False, indent=2)

    out_records: List[Dict[str, Any]] = []
    for rec in records:
        rec_copy = dict(rec)
        rec_id = str(rec.get(id_field, "")).strip()
        info = saved_map.get(rec_id, {"istotne": "", "kategorie": []})
        rec_copy["istotne"] = info["istotne"]
        rec_copy["kategorie"] = info["kategorie"]
        out_records.append(rec_copy)

    with open(output_json, "w", encoding="utf-8") as f:
        json.dump(out_records, f, ensure_ascii=False, indent=2)

    return out_records


if __name__ == "__main__":
    start_ts = time.perf_counter()
    out_data = classify_topics_json(
        input_json="glosowania_koncowe.json",
        output_json="glosowania_tematy.json",
        id_field="id",
        text_fields=["temat_projektu", "temat_glosowania", "opis", "typ_dokumentu"],
        max_categories=3,
    )
    elapsed = time.perf_counter() - start_ts
    ciekawe = [r for r in out_data if r.get("istotne") == "1"]
    print(f"Gotowe w {elapsed:.2f} s | Rekordy razem: {len(out_data)}, ciekawe: {len(ciekawe)}")

    counts: Dict[str, int] = {}
    for r in ciekawe:
        for kat in r.get("kategorie") or ["BRAK"]:
            counts[kat] = counts.get(kat, 0) + 1
    print("Rozkład kategorii (istotne == '1', multi-label):", counts)