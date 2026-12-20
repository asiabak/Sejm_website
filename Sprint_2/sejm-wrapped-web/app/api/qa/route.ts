import { NextResponse } from "next/server";
import { buildContext } from "@/lib/qa";

// ---------------------------------------------------------------------------
// Konfiguracja API PCSS (Poznańskie Centrum Superkomputerowo-Sieciowe)
// ---------------------------------------------------------------------------
// Endpoint OpenAI-kompatybilny — ten sam, którego używają skrypty w Sprint_2
// (Wybor_tematow.py, opisy_tematow.py) do wygenerowania danych tej strony,
// więc model odpowiada na tej samej bazie co reszta aplikacji.
const PCSS_API_URL =
  process.env.PCSS_API_URL ??
  process.env.PCSS_BASE_URL ??
  "https://llm.hpc.psnc.pl/v1/chat/completions";

// Klucz API PCSS. Obsługujemy kilka nazw zmiennych używanych w repozytorium.
const PCSS_API_KEY = process.env.PCSS_API_KEY ?? process.env.PCSS ?? "";

// Domyślny model — zgodnie z wymaganiem domyślnie DeepSeek-V4-Flash.
export const DEFAULT_MODEL = process.env.PCSS_MODEL ?? "DeepSeek-V4-Flash";

// Normalizacja adresu do pełnej ścieżki /chat/completions.
function chatCompletionsUrl(base: string): string {
  if (base.includes("/chat/completions")) return base;
  return base.replace(/\/+$/, "") + "/chat/completions";
}

/** Wywołanie OpenAI-kompatybilnego endpointu PCSS. */
async function callPCSS(model: string, messages: Array<{ role: string; content: string }>) {
  if (!PCSS_API_KEY) {
    throw new Error(
      "Brak klucza API PCSS — ustaw zmienną środowiskową PCSS_API_KEY (lub PCSS)."
    );
  }

  const response = await fetch(chatCompletionsUrl(PCSS_API_URL), {
    method: "POST",
    headers: {
      Authorization: `Bearer ${PCSS_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.3,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`PCSS API error: ${response.status} ${err}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("PCSS API zwróciło pustą odpowiedź.");
  }
  return content;
}

/** Główny handler API do Q&A (RAG + LLM z PCSS). */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { question } = body;
    const model =
      typeof body.model === "string" && body.model.trim()
        ? body.model.trim()
        : DEFAULT_MODEL;

    if (!question || typeof question !== "string") {
      return NextResponse.json({ error: "Pytanie jest wymagane" }, { status: 400 });
    }

    const systemPrompt =
      "Jesteś asystentem wiedzy o głosowaniach sejmowych (Sejm Wrapped). " +
      "Odpowiadaj wyłącznie na podstawie dostarczonego kontekstu z danych o głosowaniach, " +
      "tematach i wynikach głosowań poszczególnych ugrupowań. " +
      "Bądź konkretny, opieraj się na faktach z kontekstu (np. ile razy i jak partia " +
      "głosowała za/przeciw, które ugrupowania poparły dany projekt) i nie dodawaj " +
      "informacji spoza kontekstu. " +
      "Jeśli w kontekście jest sekcja \"ZBIORCZA ZGODNOŚĆ GŁOSOWANIA PARTII\" a pytanie " +
      "dotyczy tego, które partie głosują zgodnie/podobnie, odpowiedź oprzyj WYŁĄCZNIE na " +
      "tej sekcji (miarze podobieństwa policzonej na wszystkich głosowaniach), a nie na " +
      "pojedynczych przykładach głosowań z innych sekcji kontekstu.";

    // Retrieval po głosowaniach/partiach/tematach odbywa się na serwerze —
    // w ten sposób duży zbiór danych nie trafia do przeglądarki.
    const { context: contextBlock, sources } = buildContext(question);

    const userPrompt = [
      `Pytanie: ${question}`,
      "",
      "Kontekst (użyj go do weryfikacji faktów, ale nie kopiuj bezpośrednio):",
      contextBlock,
      "",
      "Odpowiedź na podstawie powyższego kontekstu:",
    ].join("\n");

    const messages = [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ];

    const answer = await callPCSS(model, messages);

    return NextResponse.json({ answer, model, sources });
  } catch (error) {
    console.error("QA API error:", error);
    return NextResponse.json(
      { error: (error as Error).message || "Wystąpił nieznany błąd" },
      { status: 500 }
    );
  }
}
