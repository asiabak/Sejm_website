import json
import os
import re
from collections import defaultdict
from typing import Any, Dict, List, Optional

from Analiza_glosowan import _get_categories
from Wybor_tematow import (
    CATEGORIES,
    MODEL_NAME,
    PROCEDURAL_CATEGORY,
    build_record_text,
    load_records,
    query_llm,
)


def group_descriptions_by_topic(
    records: List[Dict[str, Any]],
    categories: List[str] = CATEGORIES,
    text_fields: Optional[List[str]] = None,
    only_merytoryczne: bool = True,
    exclude_procedural_category: bool = True,
    primary_category_only: bool = False,
    deduplicate: bool = True,
    max_items_per_topic: Optional[int] = 40,
    max_chars_per_item: int = 400,
) -> Dict[str, List[str]]:
    """
    Buduje słownik:
        {
            "Temat 1": ["opis głosowania 1", "opis głosowania 2", ...],
            "Temat 2": ["opis głosowania 1", ...],
        }
    """
    if text_fields is None:
        text_fields = ["temat_projektu", "temat_glosowania", "opis", "typ_dokumentu"]

    valid_cats = {c for c in categories if not (exclude_procedural_category and c == PROCEDURAL_CATEGORY)}
    grouped: Dict[str, List[str]] = defaultdict(list)
    seen_per_topic: Dict[str, set] = defaultdict(set)

    for rec in records:
        if not isinstance(rec, dict):
            continue
        if only_merytoryczne and str(rec.get("istotne", "")).strip() != "1":
            continue

        cats = [c for c in _get_categories(rec, primary_only=primary_category_only) if c in valid_cats]
        if not cats:
            continue

        desc = build_record_text(rec, fields=text_fields, max_chars=max_chars_per_item)
        desc = " | ".join(line.strip() for line in desc.splitlines() if line.strip())
        if not desc:
            continue

        for cat in cats:
            if max_items_per_topic is not None and len(grouped[cat]) >= max_items_per_topic:
                continue
            if deduplicate:
                key = desc.lower()
                if key in seen_per_topic[cat]:
                    continue
                seen_per_topic[cat].add(key)
            grouped[cat].append(desc)

    return {cat: grouped[cat] for cat in sorted(grouped.keys())}


def build_topic_summary_messages(topic: str, descriptions: List[str]) -> List[Dict[str, str]]:
    bullets = "\n".join(f"- {item}" for item in descriptions)
    system_prompt = (
        "Jesteś analitykiem parlamentarnym. Na podstawie przekazanych opisów głosowań "
        "przypisanych do danego tematu napisz krótki, konkretny opis po polsku "
        "(3–4 zdania lub krótkie punkty), o czym jest ten temat i jakich spraw dotyczy. "
        "Opieraj się wyłącznie na podanych głosowaniach."
    )
    user_prompt = (
        f"Temat: „{topic}”\n"
        f"Przykładowe głosowania w tym temacie ({len(descriptions)}):\n{bullets}\n\n"
        "Napisz krótki opis, o czym jest ten temat."
    )
    return [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]


def _clean_llm_output(raw: str) -> str:
    if not raw:
        return ""
    without_think = re.sub(r"<think>.*?</think>", "", raw, flags=re.DOTALL | re.IGNORECASE).strip()
    return without_think


def describe_topics_with_llm(
    topic_descriptions: Dict[str, List[str]],
    model_name: str = MODEL_NAME,
) -> Dict[str, str]:
    summaries: Dict[str, str] = {}
    total_topics = len(topic_descriptions)

    for idx, (topic, descs) in enumerate(topic_descriptions.items(), start=1):
        if not descs:
            continue
        print(f"[{idx}/{total_topics}] Generuję opis tematu: {topic} ({len(descs)} głosowań)...")
        raw = query_llm(build_topic_summary_messages(topic, descs), model_name=model_name)
        summaries[topic] = _clean_llm_output(raw)

    return summaries


def run_topic_descriptions(
    input_json: str = "glosowania_tematy.json",
    export_dict_json: Optional[str] = "tematy_opisy.json",
    export_summaries_json: Optional[str] = "opisy_tematow_llm.json",
    max_items_per_topic: Optional[int] = 40,
    max_chars_per_item: int = 400,
    call_llm: bool = True,
    model_name: str = MODEL_NAME,
) -> Dict[str, Any]:
    records = load_records(input_json)
    topic_descriptions = group_descriptions_by_topic(
        records=records,
        only_merytoryczne=True,
        exclude_procedural_category=True,
        deduplicate=True,
        max_items_per_topic=max_items_per_topic,
        max_chars_per_item=max_chars_per_item,
    )

    if export_dict_json:
        with open(export_dict_json, "w", encoding="utf-8") as f:
            json.dump(topic_descriptions, f, ensure_ascii=False, indent=2)
        print(f"Zapisano słownik {{temat: [opisy]}} do: {export_dict_json}")

    summaries: Dict[str, str] = {}
    if call_llm and os.getenv("PCSS"):
        summaries = describe_topics_with_llm(topic_descriptions, model_name=model_name)
        if export_summaries_json:
            with open(export_summaries_json, "w", encoding="utf-8") as f:
                json.dump(summaries, f, ensure_ascii=False, indent=2)
            print(f"Zapisano opisy tematów z LLM do: {export_summaries_json}")
    elif call_llm:
        print("Pominięto wywołanie LLM — brak klucza PCSS w środowisku.")

    return {
        "topic_descriptions": topic_descriptions,
        "topic_summaries": summaries,
    }


if __name__ == "__main__":
    result = run_topic_descriptions(
        input_json="glosowania_tematy.json",
        export_dict_json="tematy_opisy.json",
        export_summaries_json="opisy_tematow_llm.json",
        max_items_per_topic=40,
        max_chars_per_item=400,
        call_llm=True,
    )
    for topic, summary in result["topic_summaries"].items():
        print(f"\n=== {topic} ===\n{summary}")
