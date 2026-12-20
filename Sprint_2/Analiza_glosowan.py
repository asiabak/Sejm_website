import json
import math
from collections import Counter, defaultdict
from itertools import combinations
from typing import Any, Dict, List, Optional, Tuple

DEFAULT_EXCLUDED_PARTIES = ["niez.", "Demokracja", "Republikanie", "Centrum"]
DEFAULT_COALITION_15_OCT = ["KO", "Lewica", "PSL", "PSL-TD", "Polska2050"]


def _filter_records_parties(
    records: List[Dict[str, Any]],
    exclude_parties: Optional[List[str]] = None,
) -> List[Dict[str, Any]]:
    excluded = {p.strip().lower() for p in (exclude_parties or []) if p and p.strip()}
    if not excluded:
        return [dict(r) for r in records]

    filtered_records: List[Dict[str, Any]] = []
    for rec in records:
        rec_copy = dict(rec)
        wyniki = rec_copy.get("wyniki_ugrupowan")
        if isinstance(wyniki, list):
            cleaned_wyniki = []
            for item in wyniki:
                if not isinstance(item, dict):
                    continue
                ug = str(item.get("ugrupowanie") or "").strip().lower()
                klucz = str(item.get("klucz_opisu") or "").strip().lower()
                if ug in excluded or klucz in excluded:
                    continue
                cleaned_wyniki.append(item)
            rec_copy["wyniki_ugrupowan"] = cleaned_wyniki
        filtered_records.append(rec_copy)

    return filtered_records


def _extract_period(record: Dict[str, Any]) -> Optional[str]:
    val = record.get("data")
    if isinstance(val, str) and len(val) >= 7 and val[:4].isdigit() and val[5:7].isdigit():
        return val[:7]
    if isinstance(val, str) and len(val) >= 4 and val[:4].isdigit():
        return val[:4]
    pos = record.get("posiedzenie")
    if pos is not None and str(pos).strip() != "":
        return f"posiedzenie={pos}"
    return None


def _get_categories(record: Dict[str, Any], primary_only: bool = False) -> List[str]:
    cats = record.get("kategorie")
    if not isinstance(cats, list) or not cats:
        single = record.get("kategoria")
        cats = [single] if single else []
    cleaned = [str(c).strip() for c in cats if c and str(c).strip()]
    uniq = list(dict.fromkeys(cleaned))
    if primary_only and uniq:
        return [uniq[0]]
    return uniq


def _get_voting_title(record: Dict[str, Any]) -> str:
    proj = str(record.get("temat_projektu") or "").strip()
    glos = str(record.get("temat_glosowania") or "").strip()
    opis = str(record.get("opis") or "").strip()
    if proj and glos:
        return f"{proj} — {glos}"
    return proj or glos or opis or str(record.get("id") or "Głosowanie bez tytułu")


def _extract_party_votes(record: Dict[str, Any]) -> Dict[str, Dict[str, int]]:
    out: Dict[str, Dict[str, int]] = {}
    wyniki = record.get("wyniki_ugrupowan")
    if not isinstance(wyniki, list):
        return out

    for item in wyniki:
        if not isinstance(item, dict):
            continue
        p_name = str(item.get("ugrupowanie") or item.get("klucz_opisu") or "").strip()
        if not p_name:
            continue

        out[p_name] = {
            "za": int(item.get("za") or 0),
            "przeciw": int(item.get("przeciw") or 0),
            "wstrzymanie": int(item.get("wstrzymalo_sie") or 0),
            "nieobecni": int(item.get("nie_glosowalo") or 0),
            "liczba_poslow": int(item.get("liczba_poslow") or 0),
        }

    return out


def _cosine_similarity(vec_a: List[float], vec_b: List[float]) -> Optional[float]:
    dot = sum(x * y for x, y in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(x * x for x in vec_a))
    norm_b = math.sqrt(sum(y * y for y in vec_b))
    if norm_a == 0.0 or norm_b == 0.0:
        return None
    sim = dot / (norm_a * norm_b)
    return max(0.0, min(1.0, sim))


def _relation_label(sim: float) -> str:
    if sim >= 0.8:
        return "high"
    if sim >= 0.5:
        return "medium"
    return "low"


def _pct(part: int, whole: int) -> str:
    return f"{(100.0 * part / whole):.1f}%" if whole else "0.0%"


def _build_party_partner_rankings(
    parties: List[str],
    party_total_votes: Dict[str, Dict[str, int]],
    party_cat_votes: Dict[str, Dict[str, Dict[str, int]]],
    categories: List[str],
) -> Dict[str, Any]:
    overall_vectors: Dict[str, List[float]] = {}
    for p in parties:
        tv = party_total_votes[p]
        act = tv["za"] + tv["przeciw"] + tv["wstrzymanie"]
        if act > 0:
            overall_vectors[p] = [tv["za"] / act, tv["przeciw"] / act, tv["wstrzymanie"] / act]

    cat_vectors: Dict[str, Dict[str, List[float]]] = {}
    for cat in categories:
        c_vecs: Dict[str, List[float]] = {}
        for p in parties:
            v = party_cat_votes[p].get(cat)
            if not v:
                continue
            act = v["za"] + v["przeciw"] + v["wstrzymanie"]
            if act > 0:
                c_vecs[p] = [v["za"] / act, v["przeciw"] / act, v["wstrzymanie"] / act]
        cat_vectors[cat] = c_vecs

    def _rank_for_party(party: str, vecs: Dict[str, List[float]]) -> Dict[str, Any]:
        if party not in vecs:
            return {"most_frequent": None, "least_frequent": None, "ranking": []}
        entries: List[Dict[str, Any]] = []
        for other in sorted(vecs.keys()):
            if other == party:
                continue
            sim = _cosine_similarity(vecs[party], vecs[other])
            if sim is None:
                continue
            sim_r = round(sim, 4)
            dist_r = round(1.0 - sim_r, 4)
            entries.append(
                {
                    "other_party": other,
                    "distance": dist_r,
                    "similarity": sim_r,
                }
            )
        entries.sort(key=lambda x: (x["distance"], -x["similarity"], x["other_party"]))
        for idx, item in enumerate(entries, start=1):
            item["rank"] = idx
        return {
            "most_frequent": entries[0] if entries else None,
            "least_frequent": entries[-1] if entries else None,
            "ranking": entries,
        }

    result: Dict[str, Any] = {}
    for p in parties:
        by_cat_map: Dict[str, Any] = {}
        for cat in categories:
            by_cat_map[cat] = _rank_for_party(p, cat_vectors.get(cat, {}))
        result[p] = {
            "overall": _rank_for_party(p, overall_vectors),
            "by_category": by_cat_map,
        }
    return result


def _build_coalition_15_oct_analysis(
    merytoryczne: List[Dict[str, Any]],
    coalition_members: List[str],
    exclude_parties: List[str],
) -> Dict[str, Any]:
    coalition_set = {m.strip().lower() for m in coalition_members if m and m.strip()}
    matched_parties_seen: List[str] = []
    total_coalition = {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0}
    total_non_coalition = {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0}
    member_totals: Dict[str, Dict[str, int]] = defaultdict(
        lambda: {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0}
    )
    member_cat_votes: Dict[str, Dict[str, Dict[str, int]]] = defaultdict(
        lambda: defaultdict(lambda: {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0})
    )
    cat_coalition_votes: Dict[str, Dict[str, int]] = defaultdict(
        lambda: {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0}
    )
    votings_analyzed = 0
    unanimous_za_votings = 0
    majority_za_votings = 0
    split_or_rebel_votings: List[Dict[str, Any]] = []
    cat_rebel_counts: Counter = Counter()
    member_rebel_counts: Counter = Counter()

    for r in merytoryczne:
        p_votes = _extract_party_votes(r)
        if not p_votes:
            continue
        cats = _get_categories(r)
        c_votes: Dict[str, Dict[str, int]] = {}
        nc_votes: Dict[str, Dict[str, int]] = {}
        for p_name, v in p_votes.items():
            if p_name.lower() in coalition_set:
                c_votes[p_name] = v
                if p_name not in matched_parties_seen:
                    matched_parties_seen.append(p_name)
            else:
                nc_votes[p_name] = v
        if not c_votes:
            continue
        votings_analyzed += 1
        v_za = sum(v["za"] for v in c_votes.values())
        v_pr = sum(v["przeciw"] for v in c_votes.values())
        v_ws = sum(v["wstrzymanie"] for v in c_votes.values())
        v_ab = sum(v["nieobecni"] for v in c_votes.values())
        v_act = v_za + v_pr + v_ws
        total_coalition["za"] += v_za
        total_coalition["przeciw"] += v_pr
        total_coalition["wstrzymanie"] += v_ws
        total_coalition["nieobecni"] += v_ab
        for p_name, v in c_votes.items():
            for m in ("za", "przeciw", "wstrzymanie", "nieobecni"):
                member_totals[p_name][m] += v.get(m, 0)
            for cat in cats:
                for m in ("za", "przeciw", "wstrzymanie", "nieobecni"):
                    member_cat_votes[p_name][cat][m] += v.get(m, 0)
        for cat in cats:
            cat_coalition_votes[cat]["za"] += v_za
            cat_coalition_votes[cat]["przeciw"] += v_pr
            cat_coalition_votes[cat]["wstrzymanie"] += v_ws
            cat_coalition_votes[cat]["nieobecni"] += v_ab
        if nc_votes:
            total_non_coalition["za"] += sum(v["za"] for v in nc_votes.values())
            total_non_coalition["przeciw"] += sum(v["przeciw"] for v in nc_votes.values())
            total_non_coalition["wstrzymanie"] += sum(v["wstrzymanie"] for v in nc_votes.values())
            total_non_coalition["nieobecni"] += sum(v["nieobecni"] for v in nc_votes.values())
        if v_act > 0 and (v_za / v_act) > 0.5:
            majority_za_votings += 1
        club_positions: Dict[str, str] = {}
        dissenting_clubs: List[str] = []
        for p_name, v in c_votes.items():
            act_p = v["za"] + v["przeciw"] + v["wstrzymanie"]
            if act_p == 0:
                club_positions[p_name] = "brak_aktywnych"
                continue
            pct_za_p = 100.0 * v["za"] / act_p
            pct_pr_p = 100.0 * v["przeciw"] / act_p
            pct_ws_p = 100.0 * v["wstrzymanie"] / act_p
            if pct_za_p >= 50.0:
                club_positions[p_name] = "za"
            elif pct_pr_p > pct_ws_p:
                club_positions[p_name] = "przeciw"
                dissenting_clubs.append(f"{p_name} (przeciw {pct_pr_p:.1f}%)")
                member_rebel_counts[p_name] += 1
            else:
                club_positions[p_name] = "wstrzymanie"
                dissenting_clubs.append(f"{p_name} (wstrzym. {pct_ws_p:.1f}%)")
                member_rebel_counts[p_name] += 1
        active_clubs = [k for k, pos in club_positions.items() if pos != "brak_aktywnych"]
        if active_clubs and all(club_positions[k] == "za" for k in active_clubs):
            unanimous_za_votings += 1
        elif dissenting_clubs:
            for cat in cats:
                cat_rebel_counts[cat] += 1
            split_or_rebel_votings.append(
                {
                    "id": r.get("id"),
                    "data": r.get("data"),
                    "title": _get_voting_title(r),
                    "categories": cats,
                    "dissenting_clubs": dissenting_clubs,
                    "coalition_pct_za": round(100.0 * v_za / v_act, 1) if v_act else 0.0,
                }
            )

    matched_parties_sorted = sorted(matched_parties_seen)

    def _summarize_votes(d: Dict[str, int]) -> Dict[str, Any]:
        act = d["za"] + d["przeciw"] + d["wstrzymanie"]
        tot = act + d["nieobecni"]
        return {
            "za": d["za"],
            "przeciw": d["przeciw"],
            "wstrzymanie": d["wstrzymanie"],
            "nieobecni": d["nieobecni"],
            "active_votes": act,
            "pct_za": round(100.0 * d["za"] / act, 1) if act else 0.0,
            "pct_przeciw": round(100.0 * d["przeciw"] / act, 1) if act else 0.0,
            "pct_wstrzymanie": round(100.0 * d["wstrzymanie"] / act, 1) if act else 0.0,
            "attendance_pct": round(100.0 * act / tot, 1) if tot else None,
        }

    members_breakdown: Dict[str, Any] = {}
    member_vectors: Dict[str, List[float]] = {}
    for p_name in matched_parties_sorted:
        summ = _summarize_votes(member_totals[p_name])
        summ["rebel_votings_count"] = member_rebel_counts.get(p_name, 0)
        members_breakdown[p_name] = summ
        act = summ["active_votes"]
        if act > 0:
            member_vectors[p_name] = [
                member_totals[p_name]["za"] / act,
                member_totals[p_name]["przeciw"] / act,
                member_totals[p_name]["wstrzymanie"] / act,
            ]

    pairwise_similarity: List[Dict[str, Any]] = []
    for p1, p2 in combinations(sorted(member_vectors.keys()), 2):
        sim = _cosine_similarity(member_vectors[p1], member_vectors[p2])
        if sim is not None:
            sim_r = round(sim, 4)
            pairwise_similarity.append(
                {"pair": [p1, p2], "similarity": sim_r, "distance": round(1.0 - sim_r, 4)}
            )
    pairwise_similarity.sort(key=lambda x: x["distance"])

    by_category: Dict[str, Any] = {}
    for cat in sorted(cat_coalition_votes.keys()):
        c_summ = _summarize_votes(cat_coalition_votes[cat])
        c_summ["rebel_votings_count"] = cat_rebel_counts.get(cat, 0)
        cat_vecs: Dict[str, List[float]] = {}
        for p_name in matched_parties_sorted:
            mv = member_cat_votes[p_name].get(cat)
            if not mv:
                continue
            m_act = mv["za"] + mv["przeciw"] + mv["wstrzymanie"]
            if m_act > 0:
                cat_vecs[p_name] = [mv["za"] / m_act, mv["przeciw"] / m_act, mv["wstrzymanie"] / m_act]
        cat_pairs: List[Dict[str, Any]] = []
        for p1, p2 in combinations(sorted(cat_vecs.keys()), 2):
            sim = _cosine_similarity(cat_vecs[p1], cat_vecs[p2])
            if sim is not None:
                sim_r = round(sim, 4)
                cat_pairs.append(
                    {"pair": [p1, p2], "similarity": sim_r, "distance": round(1.0 - sim_r, 4)}
                )
        cat_pairs.sort(key=lambda x: x["distance"])
        by_category[cat] = {
            **c_summ,
            "closest_coalition_pair": cat_pairs[0] if cat_pairs else None,
            "farthest_coalition_pair": cat_pairs[-1] if cat_pairs else None,
        }

    return {
        "coalition_name": "Koalicja 15 października",
        "configured_members": coalition_members,
        "matched_parties": matched_parties_sorted,
        "excluded_other_parties": exclude_parties,
        "votings_analyzed": votings_analyzed,
        "overall_votes": _summarize_votes(total_coalition),
        "rest_of_sejm_votes": _summarize_votes(total_non_coalition),
        "cohesion": {
            "unanimous_za_votings": unanimous_za_votings,
            "unanimous_za_pct": round(100.0 * unanimous_za_votings / votings_analyzed, 1) if votings_analyzed else 0.0,
            "majority_za_votings": majority_za_votings,
            "majority_za_pct": round(100.0 * majority_za_votings / votings_analyzed, 1) if votings_analyzed else 0.0,
            "split_or_rebel_votings_count": len(split_or_rebel_votings),
            "top_rebel_categories": [{"category": k, "rebel_votings_count": v} for k, v in cat_rebel_counts.most_common(5)],
            "sample_split_or_rebel_votings": split_or_rebel_votings[:10],
        },
        "members_breakdown": members_breakdown,
        "pairwise_similarity": pairwise_similarity,
        "by_category": by_category,
    }


def build_graph_data(
    party_cat_votes: Dict[str, Dict[str, Dict[str, int]]],
    party_total_votes: Dict[str, Dict[str, int]],
    cat_total_votes: Dict[str, Dict[str, int]],
    min_votes_per_party: int = 1,
    coalition_threshold: float = 0.85,
) -> Dict[str, Any]:
    overall_vectors: Dict[str, List[float]] = {}
    overall_nodes: List[Dict[str, Any]] = []
    for party in sorted(party_total_votes.keys()):
        tv = party_total_votes[party]
        act = tv["za"] + tv["przeciw"] + tv["wstrzymanie"]
        if act < min_votes_per_party:
            continue
        shares = {
            "za": round(tv["za"] / act, 4),
            "przeciw": round(tv["przeciw"] / act, 4),
            "wstrzymanie": round(tv["wstrzymanie"] / act, 4),
        }
        overall_vectors[party] = [shares["za"], shares["przeciw"], shares["wstrzymanie"]]
        overall_nodes.append(
            {
                "id": party,
                "label": party,
                "stats": {"za": tv["za"], "przeciw": tv["przeciw"], "wstrzymanie": tv["wstrzymanie"], "nieobecni": tv["nieobecni"]},
                "shares": shares,
                "sampleSize": act,
            }
        )
    baseline_similarity: Dict[Tuple[str, str], float] = {}
    overall_edges: List[Dict[str, Any]] = []
    for p1, p2 in combinations(sorted(overall_vectors.keys()), 2):
        sim = _cosine_similarity(overall_vectors[p1], overall_vectors[p2])
        if sim is None:
            continue
        sim_r = round(sim, 4)
        dist_r = round(1.0 - sim_r, 4)
        baseline_similarity[(p1, p2)] = sim_r
        overall_edges.append(
            {
                "source": p1,
                "target": p2,
                "similarity": sim_r,
                "distance": dist_r,
                "baselineSimilarity": sim_r,
                "similarityDelta": 0.0,
                "distanceDelta": 0.0,
                "relation": _relation_label(sim_r),
                "isUnofficialCoalition": sim_r >= coalition_threshold,
            }
        )
    categories = sorted(cat_total_votes.keys())
    graph_by_category: Dict[str, Dict[str, Any]] = {
        "ALL": {
            "nodes": overall_nodes,
            "edges": overall_edges,
            "distanceMatrix": {
                p1: {
                    p2: (0.0 if p1 == p2 else round(1.0 - baseline_similarity.get(tuple(sorted((p1, p2))), 0.0), 4))
                    for p2 in sorted(overall_vectors.keys())
                }
                for p1 in sorted(overall_vectors.keys())
            },
        }
    }
    for cat in categories:
        nodes: List[Dict[str, Any]] = []
        vectors: Dict[str, List[float]] = {}
        for party in sorted(party_cat_votes.keys()):
            v = party_cat_votes[party].get(cat)
            if not v:
                continue
            active = v["za"] + v["przeciw"] + v["wstrzymanie"]
            if active < min_votes_per_party:
                continue
            shares = {
                "za": round(v["za"] / active, 4),
                "przeciw": round(v["przeciw"] / active, 4),
                "wstrzymanie": round(v["wstrzymanie"] / active, 4),
            }
            nodes.append(
                {
                    "id": party,
                    "label": party,
                    "stats": {"za": v["za"], "przeciw": v["przeciw"], "wstrzymanie": v["wstrzymanie"], "nieobecni": v["nieobecni"]},
                    "shares": shares,
                    "sampleSize": active,
                }
            )
            vectors[party] = [shares["za"], shares["przeciw"], shares["wstrzymanie"]]
        edges: List[Dict[str, Any]] = []
        node_ids = sorted(vectors.keys())
        dist_matrix: Dict[str, Dict[str, Optional[float]]] = {
            p: {q: (0.0 if p == q else None) for q in node_ids} for p in node_ids
        }
        for p1, p2 in combinations(node_ids, 2):
            sim = _cosine_similarity(vectors[p1], vectors[p2])
            if sim is None:
                continue
            sim_r = round(sim, 4)
            dist_r = round(1.0 - sim_r, 4)
            base_sim = baseline_similarity.get((p1, p2))
            sim_delta = round(sim_r - base_sim, 4) if base_sim is not None else None
            dist_delta = round(dist_r - (1.0 - base_sim), 4) if base_sim is not None else None
            dist_matrix[p1][p2] = dist_r
            dist_matrix[p2][p1] = dist_r
            edges.append(
                {
                    "source": p1,
                    "target": p2,
                    "similarity": sim_r,
                    "distance": dist_r,
                    "baselineSimilarity": base_sim,
                    "similarityDelta": sim_delta,
                    "distanceDelta": dist_delta,
                    "relation": _relation_label(sim_r),
                    "isUnofficialCoalition": sim_r >= coalition_threshold,
                }
            )
        graph_by_category[cat] = {"nodes": nodes, "edges": edges, "distanceMatrix": dist_matrix}
    return {
        "coalitionThreshold": coalition_threshold,
        "categories": ["ALL"] + categories,
        "graphByCategory": graph_by_category,
    }


def _build_wrapped_highlights(
    merytoryczne: List[Dict[str, Any]],
    mer_cat_counter: Counter,
    cooc_counter: Counter,
    by_period: Dict[str, Counter],
    party_cat_votes: Dict[str, Dict[str, Dict[str, int]]],
    party_total_votes: Dict[str, Dict[str, int]],
    cat_total_votes: Dict[str, Dict[str, int]],
    graph_payload: Dict[str, Any],
    records_with_party_data: int,
    coalition_15_oct: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    multi_cat_votings = []
    for r in merytoryczne:
        cats = _get_categories(r)
        if len(cats) >= 2:
            multi_cat_votings.append(
                {
                    "id": r.get("id"),
                    "data": r.get("data"),
                    "czy_uchwalono": r.get("czy_uchwalono"),
                    "title": _get_voting_title(r),
                    "categories_count": len(cats),
                    "categories": cats,
                }
            )
    multi_cat_votings.sort(key=lambda x: x["categories_count"], reverse=True)
    busiest_period = None
    if by_period:
        p_best, c_best = max(by_period.items(), key=lambda kv: sum(kv[1].values()))
        busiest_period = {
            "period": p_best,
            "total_category_hits": sum(c_best.values()),
            "top_category": c_best.most_common(1)[0][0] if c_best else None,
        }
    wrapped: Dict[str, Any] = {
        "headline_stat": {
            "merytoryczne_count": len(merytoryczne),
            "top_category": mer_cat_counter.most_common(1)[0][0] if mer_cat_counter else None,
            "top_category_count": mer_cat_counter.most_common(1)[0][1] if mer_cat_counter else 0,
            "top_crossover_pair": list(cooc_counter.most_common(1)[0][0]) if cooc_counter else None,
            "top_crossover_count": cooc_counter.most_common(1)[0][1] if cooc_counter else 0,
            "busiest_period": busiest_period,
        },
        "most_crossover_votings": multi_cat_votings[:5],
    }
    if records_with_party_data == 0:
        wrapped["party_superlatives_available"] = False
        return wrapped
    wrapped["party_superlatives_available"] = True
    parties = sorted(party_total_votes.keys())
    party_profiles: Dict[str, Any] = {}
    for p in parties:
        tv = party_total_votes[p]
        active = tv["za"] + tv["przeciw"] + tv["wstrzymanie"]
        total_with_abs = active + tv["nieobecni"]
        party_profiles[p] = {
            "active_votes": active,
            "pct_za": round(100.0 * tv["za"] / active, 1) if active else 0.0,
            "pct_przeciw": round(100.0 * tv["przeciw"] / active, 1) if active else 0.0,
            "pct_wstrzymanie": round(100.0 * tv["wstrzymanie"] / active, 1) if active else 0.0,
            "attendance_pct": round(100.0 * active / total_with_abs, 1) if total_with_abs > 0 else None,
        }
    most_for_party = max(party_profiles.items(), key=lambda kv: kv[1]["pct_za"], default=None)
    most_against_party = max(party_profiles.items(), key=lambda kv: kv[1]["pct_przeciw"], default=None)
    most_abstain_party = max(party_profiles.items(), key=lambda kv: kv[1]["pct_wstrzymanie"], default=None)
    att_candidates = [(p, prof) for p, prof in party_profiles.items() if prof["attendance_pct"] is not None]
    highest_att_party = max(att_candidates, key=lambda kv: kv[1]["attendance_pct"], default=None)
    biggest_alliances = []
    biggest_clashes = []
    surprise_coalitions = []
    topic_splits = []
    gbc = graph_payload.get("graphByCategory", {})
    for cat, gdata in gbc.items():
        if cat == "ALL":
            continue
        for e in gdata.get("edges", []):
            item = {
                "category": cat,
                "pair": [e["source"], e["target"]],
                "similarity": e["similarity"],
                "distance": e["distance"],
                "baselineSimilarity": e.get("baselineSimilarity"),
                "similarityDelta": e.get("similarityDelta"),
                "distanceDelta": e.get("distanceDelta"),
            }
            biggest_alliances.append(item)
            biggest_clashes.append(item)
            if e.get("similarityDelta") is not None:
                if e["similarityDelta"] > 0:
                    surprise_coalitions.append(item)
                elif e["similarityDelta"] < 0:
                    topic_splits.append(item)
    biggest_alliances.sort(key=lambda x: x["distance"])
    biggest_clashes.sort(key=lambda x: x["distance"], reverse=True)
    surprise_coalitions.sort(key=lambda x: x["similarityDelta"], reverse=True)
    topic_splits.sort(key=lambda x: x["similarityDelta"])
    most_polarizing_categories = []
    for cat in sorted(cat_total_votes.keys()):
        za_rates = []
        for p in parties:
            v = party_cat_votes[p][cat]
            act = v["za"] + v["przeciw"] + v["wstrzymanie"]
            if act > 0:
                za_rates.append(100.0 * v["za"] / act)
        if len(za_rates) >= 2:
            spread = round(max(za_rates) - min(za_rates), 1)
            most_polarizing_categories.append(
                {"category": cat, "pct_za_spread": spread, "max_pct_za": round(max(za_rates), 1), "min_pct_za": round(min(za_rates), 1)}
            )
    most_polarizing_categories.sort(key=lambda x: x["pct_za_spread"], reverse=True)
    wrapped["superlatives"] = {
        "most_for": {"party": most_for_party[0], "pct_za": most_for_party[1]["pct_za"]} if most_for_party else None,
        "most_against": {"party": most_against_party[0], "pct_przeciw": most_against_party[1]["pct_przeciw"]} if most_against_party else None,
        "most_abstaining": {"party": most_abstain_party[0], "pct_wstrzymanie": most_abstain_party[1]["pct_wstrzymanie"]} if most_abstain_party else None,
        "highest_attendance": {"party": highest_att_party[0], "attendance_pct": highest_att_party[1]["attendance_pct"]} if highest_att_party else None,
    }
    wrapped["closest_pairs_by_distance"] = biggest_alliances[:5]
    wrapped["farthest_pairs_by_distance"] = biggest_clashes[:5]
    wrapped["surprise_topic_coalitions"] = surprise_coalitions[:5]
    wrapped["unexpected_topic_splits"] = topic_splits[:5]
    wrapped["most_polarizing_categories"] = most_polarizing_categories[:5]
    if coalition_15_oct:
        ov = coalition_15_oct.get("overall_votes", {})
        coh = coalition_15_oct.get("cohesion", {})
        wrapped["coalition_15_oct_summary"] = {
            "matched_parties": coalition_15_oct.get("matched_parties", []),
            "pct_za": ov.get("pct_za", 0.0),
            "attendance_pct": ov.get("attendance_pct"),
            "unanimous_za_pct": coh.get("unanimous_za_pct", 0.0),
            "split_or_rebel_votings_count": coh.get("split_or_rebel_votings_count", 0),
        }
    return wrapped


def analyze_full(
    json_path: str = "glosowania_tematy.json",
    export_json: Optional[str] = "analiza_pelna.json",
    export_graph_json: Optional[str] = "graph_data.json",
    top_n: int = 10,
    min_votes_per_party: int = 1,
    coalition_threshold: float = 0.85,
    exclude_parties: Optional[List[str]] = None,
    coalition_15_oct_members: Optional[List[str]] = None,
) -> Dict[str, Any]:
    if exclude_parties is None:
        exclude_parties = list(DEFAULT_EXCLUDED_PARTIES)
    if coalition_15_oct_members is None:
        coalition_15_oct_members = list(DEFAULT_COALITION_15_OCT)
    coalition_set = {m.strip().lower() for m in coalition_15_oct_members if m and m.strip()}
    with open(json_path, "r", encoding="utf-8") as f:
        raw_data = json.load(f)
    if isinstance(raw_data, list):
        raw_records = [r for r in raw_data if isinstance(r, dict)]
    elif isinstance(raw_data, dict):
        for k in ("records", "data", "votings", "items"):
            if isinstance(raw_data.get(k), list):
                raw_records = [r for r in raw_data[k] if isinstance(r, dict)]
                break
        else:
            raise ValueError("Nie znaleziono listy rekordów w JSON.")
    else:
        raise ValueError("Nieobsługiwany format JSON.")
    records = _filter_records_parties(raw_records, exclude_parties=exclude_parties)
    total = len(records)
    istotne_1 = [r for r in records if str(r.get("istotne", "")).strip() == "1"]
    istotne_0 = [r for r in records if str(r.get("istotne", "")).strip() == "0"]
    nieokreslone = [r for r in records if str(r.get("istotne", "")).strip() not in {"0", "1"}]
    merytoryczne = istotne_1
    uchwalone_mer = sum(1 for r in merytoryczne if r.get("czy_uchwalono") is True)
    odrzucone_mer = sum(1 for r in merytoryczne if r.get("czy_uchwalono") is False)
    mer_cat_counter: Counter = Counter()
    primary_cat_counter: Counter = Counter()
    cooc_counter: Counter = Counter()
    by_period: Dict[str, Counter] = defaultdict(Counter)
    doc_type_counter: Counter = Counter()
    for r in merytoryczne:
        typ_dok = str(r.get("typ_dokumentu") or "").strip()
        if typ_dok:
            doc_type_counter[typ_dok] += 1
        cats = _get_categories(r)
        if not cats:
            continue
        primary_cat_counter[cats[0]] += 1
        for c in cats:
            mer_cat_counter[c] += 1
        if len(cats) >= 2:
            for pair in combinations(sorted(cats), 2):
                cooc_counter[pair] += 1
        period = _extract_period(r)
        if period:
            for c in cats:
                by_period[period][c] += 1
    party_cat_votes: Dict[str, Dict[str, Dict[str, int]]] = defaultdict(
        lambda: defaultdict(lambda: {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0})
    )
    party_total_votes: Dict[str, Dict[str, int]] = defaultdict(
        lambda: {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0}
    )
    cat_total_votes: Dict[str, Dict[str, int]] = defaultdict(
        lambda: {"za": 0, "przeciw": 0, "wstrzymanie": 0, "nieobecni": 0}
    )
    records_with_party_data = 0
    for r in merytoryczne:
        cats = _get_categories(r)
        p_votes = _extract_party_votes(r)
        if not p_votes:
            continue
        records_with_party_data += 1
        for party, v in p_votes.items():
            for metric in ("za", "przeciw", "wstrzymanie", "nieobecni"):
                party_total_votes[party][metric] += v.get(metric, 0)
            for c in cats:
                for metric in ("za", "przeciw", "wstrzymanie", "nieobecni"):
                    party_cat_votes[party][c][metric] += v.get(metric, 0)
                    cat_total_votes[c][metric] += v.get(metric, 0)
    coalition_15_oct_block: Optional[Dict[str, Any]] = None
    if records_with_party_data > 0:
        coalition_15_oct_block = _build_coalition_15_oct_analysis(
            merytoryczne=merytoryczne,
            coalition_members=coalition_15_oct_members,
            exclude_parties=exclude_parties,
        )
    print("=" * 72)
    print(f"SEJM WRAPPED — ANALIZA GŁOSOWAŃ MERYTORYCZNYCH: {json_path}")
    print("=" * 72)
    print("1) BILANS ISTOTNOŚCI I SKUTECZNOŚCI (odfiltrowano istotne='0'):")
    print(f"   • Wszystkich rekordów:         {total}")
    print(f"   • Istotne (istotne='1'):       {len(istotne_1)} ({_pct(len(istotne_1), total)})")
    print(f"     - w tym uchwalone (true):    {uchwalone_mer} ({_pct(uchwalone_mer, len(istotne_1))})")
    print(f"     - w tym odrzucone (false):   {odrzucone_mer} ({_pct(odrzucone_mer, len(istotne_1))})")
    print(f"   • Proceduralne ('0', filtr): {len(istotne_0)} ({_pct(len(istotne_0), total)})")
    print(f"   • Bez klasyfikacji / inne:     {len(nieokreslone)} ({_pct(len(nieokreslone), total)})")
    if exclude_parties:
        print(f"   • Odfiltrowane ugrupowania:    {exclude_parties}")
    print("\n2) RANKING KATEGORII (głosowania merytoryczne, istotne='1'):")
    print("   [Łącznie w multi-label]")
    for kat, cnt in mer_cat_counter.most_common(top_n):
        print(f"     {cnt:4d}  | {kat}")
    print("   [Kategorie główne — 1. na liście]")
    for kat, cnt in primary_cat_counter.most_common(top_n):
        print(f"     {cnt:4d}  | {kat}")
    print("\n3) NAJCZĘSTSZE PARY WSPÓŁWYSTĘPUJĄCYCH KATEGORII:")
    if cooc_counter:
        for (c1, c2), cnt in cooc_counter.most_common(top_n):
            print(f"     {cnt:4d}  | {c1}  <+>  {c2}")
    else:
        print("   Brak rekordów z >= 2 kategoriami w merytorycznych.")
    print("\n4) PRZEKRÓJ PO CZASIE (YYYY-MM, top 3 kategorie merytoryczne):")
    if by_period:
        for period in sorted(by_period.keys()):
            top3 = ", ".join(f"{k} ({v})" for k, v in by_period[period].most_common(3))
            print(f"   {period}: {top3}")
    else:
        print("   Brak pól daty w rekordach.")
    graph_payload: Dict[str, Any] = {"categories": [], "graphByCategory": {}}
    if records_with_party_data == 0:
        print("\n" + "-" * 72)
        print("UWAGA: Brak niepustej listy `wyniki_ugrupowan` w rekordach.")
        print("-" * 72)
    else:
        print("\n5) KATEGORIE WG UGRUPOWAŃ (udział % ZA / PRZECIW / WSTRZYMANIE):")
        category_party_breakdown: Dict[str, Any] = {}
        for cat in sorted(cat_total_votes.keys()):
            by_p: Dict[str, Any] = {}
            for party in sorted(party_cat_votes.keys()):
                v = party_cat_votes[party][cat]
                active = v["za"] + v["przeciw"] + v["wstrzymanie"]
                if active == 0:
                    continue
                by_p[party] = {
                    "za": v["za"],
                    "przeciw": v["przeciw"],
                    "wstrzymanie": v["wstrzymanie"],
                    "pct_za": round(100.0 * v["za"] / active, 1),
                    "pct_przeciw": round(100.0 * v["przeciw"] / active, 1),
                    "pct_wstrzymanie": round(100.0 * v["wstrzymanie"] / active, 1),
                }
            category_party_breakdown[cat] = by_p
            max_za = max(by_p.items(), key=lambda kv: kv[1]["pct_za"], default=None)
            max_pr = max(by_p.items(), key=lambda kv: kv[1]["pct_przeciw"], default=None)
            max_ws = max(by_p.items(), key=lambda kv: kv[1]["pct_wstrzymanie"], default=None)
            print(f"   • {cat}:")
            if max_za:
                print(f"       najbardziej ZA:          {max_za[0]} ({max_za[1]['pct_za']}%)")
            if max_pr:
                print(f"       najbardziej PRZECIW:     {max_pr[0]} ({max_pr[1]['pct_przeciw']}%)")
            if max_ws:
                print(f"       najbardziej WSTRZYMANIE: {max_ws[0]} ({max_ws[1]['pct_wstrzymanie']}%)")

        print("\n6) ODLEGŁOŚĆ I ZBIEŻNOŚĆ MIĘDZY PARTIAMI WG KATEGORII (TOP 3 NAJBLIŻSZE):")
        parties = sorted(party_cat_votes.keys())
        sorted_cats = sorted(cat_total_votes.keys())
        convergence_by_cat: Dict[str, Any] = {}
        convergence_outside_coalition_by_cat: Dict[str, Any] = {}
        for cat in sorted_cats:
            vectors: Dict[str, List[float]] = {}
            for p in parties:
                v = party_cat_votes[p][cat]
                act = v["za"] + v["przeciw"] + v["wstrzymanie"]
                if act > 0:
                    vectors[p] = [v["za"] / act, v["przeciw"] / act, v["wstrzymanie"] / act]
            pairs_sim: List[Tuple[str, str, float, float]] = []
            outside_coalition_pairs_sim: List[Tuple[str, str, float, float]] = []
            for p1, p2 in combinations(sorted(vectors.keys()), 2):
                sim = _cosine_similarity(vectors[p1], vectors[p2])
                if sim is not None:
                    s_r = round(sim, 3)
                    d_r = round(1.0 - s_r, 3)
                    pairs_sim.append((p1, p2, s_r, d_r))
                    both_in_coalition = (p1.lower() in coalition_set) and (p2.lower() in coalition_set)
                    if not both_in_coalition:
                        outside_coalition_pairs_sim.append((p1, p2, s_r, d_r))
            pairs_sim.sort(key=lambda x: x[3])
            outside_coalition_pairs_sim.sort(key=lambda x: x[3])
            convergence_by_cat[cat] = {
                "closest_pairs": [{"pair": [a, b], "distance": d, "similarity": s} for a, b, s, d in pairs_sim[:3]],
                "farthest_pairs": [{"pair": [a, b], "distance": d, "similarity": s} for a, b, s, d in reversed(pairs_sim[-3:])],
            }
            convergence_outside_coalition_by_cat[cat] = {
                "closest_pairs": [
                    {"pair": [a, b], "distance": d, "similarity": s}
                    for a, b, s, d in outside_coalition_pairs_sim[:3]
                ],
                "farthest_pairs": [
                    {"pair": [a, b], "distance": d, "similarity": s}
                    for a, b, s, d in reversed(outside_coalition_pairs_sim[-3:])
                ],
            }
            if pairs_sim:
                top3_str = " | ".join(
                    f"#{idx} {a}–{b} (dystans={d:.3f}, sim={s:.3f})"
                    for idx, (a, b, s, d) in enumerate(pairs_sim[:3], start=1)
                )
                worst = pairs_sim[-1]
                print(f"   • {cat}:")
                print(f"       najbliżej: {top3_str}")
                print(f"       najdalej:  {worst[0]}–{worst[1]} (dystans={worst[3]:.3f}, sim={worst[2]:.3f})")

        print("\n6b) ODLEGŁOŚĆ I ZBIEŻNOŚĆ POZA OFICJALNĄ KOALICJĄ (TOP 3 NAJBLIŻSZE):")
        for cat in sorted_cats:
            out_pairs = convergence_outside_coalition_by_cat.get(cat, {}).get("closest_pairs", [])
            if out_pairs:
                top3_out_str = " | ".join(
                    f"#{idx} {item['pair'][0]}–{item['pair'][1]} (dystans={item['distance']:.3f}, sim={item['similarity']:.3f})"
                    for idx, item in enumerate(out_pairs, start=1)
                )
                print(f"   • {cat}:")
                print(f"       najbliżej (poza koalicją): {top3_out_str}")
            else:
                print(f"   • {cat}: brak par poza oficjalną koalicją")

        print("\n8) WSTRZYMYWANIE SIĘ PARTII (ogółem oraz rozrzut po kategoriach):")
        abstain_summary: Dict[str, Any] = {}
        for p in parties:
            tot_v = party_total_votes[p]
            tot_act = tot_v["za"] + tot_v["przeciw"] + tot_v["wstrzymanie"]
            overall_abstain_pct = (100.0 * tot_v["wstrzymanie"] / tot_act) if tot_act else 0.0
            cat_abstain_rates: List[Tuple[float, str]] = []
            for cat in cat_total_votes:
                cv = party_cat_votes[p][cat]
                c_act = cv["za"] + cv["przeciw"] + cv["wstrzymanie"]
                if c_act >= 5:
                    cat_abstain_rates.append((100.0 * cv["wstrzymanie"] / c_act, cat))
            min_entry = min(cat_abstain_rates, key=lambda x: x[0]) if cat_abstain_rates else None
            max_entry = max(cat_abstain_rates, key=lambda x: x[0]) if cat_abstain_rates else None
            min_r = round(min_entry[0], 1) if min_entry else None
            min_cat = min_entry[1] if min_entry else None
            max_r = round(max_entry[0], 1) if max_entry else None
            max_cat = max_entry[1] if max_entry else None
            abstain_summary[p] = {
                "overall_pct_wstrzymanie": round(overall_abstain_pct, 1),
                "min_cat_pct": min_r,
                "min_cat_name": min_cat,
                "max_cat_pct": max_r,
                "max_cat_name": max_cat,
            }
            if max_entry and min_entry:
                print(
                    f"   • {p:15s}: ogółem wstrzymań {overall_abstain_pct:5.1f}% "
                    f"(po kategoriach: min={min_r}% [{min_cat}], max={max_r}% [{max_cat}])"
                )
            else:
                print(f"   • {p:15s}: ogółem wstrzymań {overall_abstain_pct:5.1f}% (brak kategorii z >= 5 głosowaniami)")

        print("\n9) FREKWENCJA (udział oddanych głosów względem `nie_glosowalo`):")
        party_attendance: Dict[str, Any] = {}
        for p in parties:
            tv = party_total_votes[p]
            present = tv["za"] + tv["przeciw"] + tv["wstrzymanie"]
            all_members = present + tv["nieobecni"]
            att_pct = (100.0 * present / all_members) if all_members > 0 else None
            party_attendance[p] = {"present": present, "absent": tv["nieobecni"], "attendance_pct": round(att_pct, 1) if att_pct is not None else None}
            att_str = f"{att_pct:.1f}%" if att_pct is not None else "brak danych"
            print(f"   • {p:15s}: frekwencja={att_str} (obecni={present}, nie_glosowalo={tv['nieobecni']})")
        cat_attendance: Dict[str, Any] = {}
        print("   [Frekwencja wg kategorii]")
        for cat in sorted_cats:
            cv = cat_total_votes[cat]
            present = cv["za"] + cv["przeciw"] + cv["wstrzymanie"]
            all_m = present + cv["nieobecni"]
            att_pct = (100.0 * present / all_m) if all_m > 0 else None
            cat_attendance[cat] = {"present": present, "absent": cv["nieobecni"], "attendance_pct": round(att_pct, 1) if att_pct is not None else None}
            att_str = f"{att_pct:.1f}%" if att_pct is not None else "brak danych"
            print(f"     - {cat}: {att_str}")
        if coalition_15_oct_block:
            c_ov = coalition_15_oct_block["overall_votes"]
            c_coh = coalition_15_oct_block["cohesion"]
            print("\n11) ANALIZA KOALICJI 15 PAŹDZIERNIKA (KO, Lewica, PSL / PSL-TD, Polska2050):")
            print(f"   • Uwzględnione kluby w danych: {coalition_15_oct_block['matched_parties']}")
            print(f"   • Przeanalizowane głosowania:  {coalition_15_oct_block['votings_analyzed']}")
            print(f"   • Głosy koalicji ogółem:       ZA {c_ov['pct_za']}% ({c_ov['za']}) | PRZECIW {c_ov['pct_przeciw']}% ({c_ov['przeciw']}) | WSTRZYMANIE {c_ov['pct_wstrzymanie']}% ({c_ov['wstrzymanie']})")
            if c_ov["attendance_pct"] is not None:
                print(f"   • Frekwencja koalicji:         {c_ov['attendance_pct']}%")
            print(f"   • Pełna zgodność 'ZA' klubów:  {c_coh['unanimous_za_votings']} głosowań ({c_coh['unanimous_za_pct']}%)")
            print(f"   • Głosowania z wyłomem/podziałem: {c_coh['split_or_rebel_votings_count']}")
            for p_name, m_stats in coalition_15_oct_block["members_breakdown"].items():
                print(f"     - {p_name:14s}: ZA {m_stats['pct_za']:5.1f}% | PRZECIW {m_stats['pct_przeciw']:5.1f}% | WSTRZYM. {m_stats['pct_wstrzymanie']:5.1f}% | wyłomy: {m_stats['rebel_votings_count']}")
            if coalition_15_oct_block["pairwise_similarity"]:
                best_cp = coalition_15_oct_block["pairwise_similarity"][0]
                worst_cp = coalition_15_oct_block["pairwise_similarity"][-1]
                print(f"   • Najbliżej w koalicji: {best_cp['pair'][0]}–{best_cp['pair'][1]} (dystans={best_cp['distance']}, sim={best_cp['similarity']})")
                print(f"   • Najdalej w koalicji:  {worst_cp['pair'][0]}–{worst_cp['pair'][1]} (dystans={worst_cp['distance']}, sim={worst_cp['similarity']})")

        party_partner_rankings = _build_party_partner_rankings(
            parties=parties,
            party_total_votes=party_total_votes,
            party_cat_votes=party_cat_votes,
            categories=sorted_cats,
        )
        print("\n12) RANKING PARTII: Z KIM NAJCZĘŚCIEJ I NAJRZADZIEJ GŁOSUJE (OGÓLNIE ORAZ WG KATEGORII):")
        for p in parties:
            p_rank = party_partner_rankings[p]
            ov_rank = p_rank["overall"]
            most_ov = ov_rank.get("most_frequent")
            least_ov = ov_rank.get("least_frequent")
            full_ov_str = ", ".join(
                f"{item['rank']}. {item['other_party']} (d={item['distance']:.3f}, s={item['similarity']:.3f})"
                for item in ov_rank.get("ranking", [])
            )
            print(f"   • {p}:")
            if most_ov and least_ov:
                print(
                    f"       [OGÓLNIE] najczęściej: {most_ov['other_party']} (d={most_ov['distance']:.3f}, s={most_ov['similarity']:.3f}) "
                    f"| najrzadziej: {least_ov['other_party']} (d={least_ov['distance']:.3f}, s={least_ov['similarity']:.3f})"
                )
                print(f"                 pełny ranking: {full_ov_str}")
            else:
                print("       [OGÓLNIE] brak danych do rankingu")
            for cat in sorted_cats:
                c_rank = p_rank["by_category"].get(cat, {})
                most_c = c_rank.get("most_frequent")
                least_c = c_rank.get("least_frequent")
                full_c_str = ", ".join(
                    f"{item['rank']}. {item['other_party']} (d={item['distance']:.3f}, s={item['similarity']:.3f})"
                    for item in c_rank.get("ranking", [])
                )
                if most_c and least_c:
                    print(
                        f"       [{cat}] najczęściej: {most_c['other_party']} (d={most_c['distance']:.3f}, s={most_c['similarity']:.3f}) "
                        f"| najrzadziej: {least_c['other_party']} (d={least_c['distance']:.3f}, s={least_c['similarity']:.3f})"
                    )
                    print(f"                 ranking: {full_c_str}")

        graph_payload = build_graph_data(
            party_cat_votes=party_cat_votes,
            party_total_votes=party_total_votes,
            cat_total_votes=cat_total_votes,
            min_votes_per_party=min_votes_per_party,
            coalition_threshold=coalition_threshold,
        )
        graph_payload["sourceFile"] = json_path
    wrapped_highlights = _build_wrapped_highlights(
        merytoryczne=merytoryczne,
        mer_cat_counter=mer_cat_counter,
        cooc_counter=cooc_counter,
        by_period=by_period,
        party_cat_votes=party_cat_votes,
        party_total_votes=party_total_votes,
        cat_total_votes=cat_total_votes,
        graph_payload=graph_payload,
        records_with_party_data=records_with_party_data,
        coalition_15_oct=coalition_15_oct_block,
    )
    print("\n7) WZORCE W DANYCH:")
    patterns: List[str] = []
    mer_share = (100.0 * len(istotne_1) / total) if total else 0.0
    patterns.append(f"Udział głosowań merytorycznych wynosi {mer_share:.1f}% ({len(istotne_1)} z {total}).")
    if mer_cat_counter:
        top_cat, top_cnt = mer_cat_counter.most_common(1)[0]
        patterns.append(f"Najczęściej pojawiającą się kategorią merytoryczną jest '{top_cat}' ({top_cnt} wystąpień).")
    if cooc_counter:
        (p_a, p_b), p_cnt = cooc_counter.most_common(1)[0]
        patterns.append(f"Najczęstsza współwystępująca para kategorii to '{p_a}' oraz '{p_b}' ({p_cnt} głosowań).")
    for pat in patterns:
        print(f"   • {pat}")
    print("\n10) SEJM WRAPPED — KARTY / HIGHLIGHTY:")
    hl = wrapped_highlights["headline_stat"]
    if hl["top_category"]:
        print(f"   • Top temat roku/okresu: '{hl['top_category']}' ({hl['top_category_count']} wystąpień)")
    if hl["top_crossover_pair"]:
        print(f"   • Najczęstszy miks tematów: {hl['top_crossover_pair'][0]} + {hl['top_crossover_pair'][1]} ({hl['top_crossover_count']} razy)")
    if hl["busiest_period"]:
        bp = hl["busiest_period"]
        print(f"   • Najbardziej intensywny okres: {bp['period']} ({bp['total_category_hits']} przypisań kategorii, top: {bp['top_category']})")
    if wrapped_highlights.get("party_superlatives_available"):
        sup = wrapped_highlights["superlatives"]
        if sup.get("most_for"):
            print(f"   • Najbardziej 'ZA': {sup['most_for']['party']} ({sup['most_for']['pct_za']}%)")
        if sup.get("most_against"):
            print(f"   • Najbardziej 'PRZECIW': {sup['most_against']['party']} ({sup['most_against']['pct_przeciw']}%)")
        if sup.get("most_abstaining"):
            print(f"   • Najczęściej wstrzymujący się: {sup['most_abstaining']['party']} ({sup['most_abstaining']['pct_wstrzymanie']}%)")
        if wrapped_highlights.get("surprise_topic_coalitions"):
            sc = wrapped_highlights["surprise_topic_coalitions"][0]
            print(f"   • Największe zbliżenie ponad podziałami: {sc['pair'][0]} + {sc['pair'][1]} w '{sc['category']}' (dystans={sc['distance']}, wzrost zbieżności o +{sc['similarityDelta']})")
    result: Dict[str, Any] = {
        "source_file": json_path,
        "excluded_parties": exclude_parties,
        "summary_counts": {
            "total": total,
            "istotne_1": len(istotne_1),
            "istotne_1_uchwalone": uchwalone_mer,
            "istotne_1_odrzucone": odrzucone_mer,
            "istotne_0": len(istotne_0),
            "unclassified": len(nieokreslone),
            "unclassified_sample_ids": [str(r.get("id", "?")) for r in nieokreslone[:20]],
        },
        "doc_types": dict(doc_type_counter.most_common()),
        "merytoryczne_categories": dict(mer_cat_counter.most_common()),
        "primary_categories": dict(primary_cat_counter.most_common()),
        "top_cooccurrences": [{"categories": [a, b], "count": cnt} for (a, b), cnt in cooc_counter.most_common(30)],
        "by_period": {p: dict(cnt.most_common()) for p, cnt in sorted(by_period.items())},
        "patterns": patterns,
        "wrapped_highlights": wrapped_highlights,
        "has_party_data": records_with_party_data > 0,
        "graph_payload": graph_payload,
    }
    if records_with_party_data > 0:
        result["party_analysis"] = {
            "category_party_breakdown": category_party_breakdown,
            "convergence_by_category": convergence_by_cat,
            "convergence_outside_coalition_by_category": convergence_outside_coalition_by_cat,
            "abstention_summary": abstain_summary,
            "party_attendance": party_attendance,
            "category_attendance": cat_attendance,
            "party_partner_rankings": party_partner_rankings,
        }
        result["coalition_15_oct"] = coalition_15_oct_block
    if export_json:
        with open(export_json, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        print(f"\nZapisano pełny raport do: {export_json}")
    if export_graph_json and records_with_party_data > 0:
        with open(export_graph_json, "w", encoding="utf-8") as f:
            json.dump(graph_payload, f, ensure_ascii=False, indent=2)
        print(f"Zapisano payload grafowy do: {export_graph_json}")
    return result


if __name__ == "__main__":
    analyze_full()