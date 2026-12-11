import { retrieve, type KnowledgeEntry } from "./retrieve.ts";

type Locale = "ko" | "en";

interface AnswerEvidence {
  id: string;
  title: string;
  facts: string[];
}

interface GeneratedAnswer {
  answer: string;
  sourceIds: string[];
}

export interface PortfolioChatDependencies {
  knowledge: readonly KnowledgeEntry[];
  generateAnswer: (
    input: { question: string; locale: Locale; evidence: AnswerEvidence[] },
    options: { signal: AbortSignal },
  ) => Promise<GeneratedAnswer>;
}

const MAX_REQUEST_BYTES = 16 * 1024;
const MAX_QUESTION_LENGTH = 500;
const MAX_ANSWER_LENGTH = 4000;
const ANSWER_TIMEOUT_MS = 15_000;

function jsonResponse(body: object, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function handlePortfolioChat(
  request: Request,
  dependencies: PortfolioChatDependencies,
): Promise<Response> {
  if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonResponse({ error: "unsupported_media_type" }, 415);
  }

  const contentLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > MAX_REQUEST_BYTES) {
    return jsonResponse({ error: "request_too_large" }, 413);
  }

  const bodyReader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let bodySize = 0;
  if (bodyReader) {
    try {
      while (true) {
        const { done, value } = await bodyReader.read();
        if (done) break;
        bodySize += value.byteLength;
        if (bodySize > MAX_REQUEST_BYTES) {
          await bodyReader.cancel().catch(() => undefined);
          return jsonResponse({ error: "request_too_large" }, 413);
        }
        chunks.push(value);
      }
    } catch {
      return jsonResponse({ error: "invalid_request" }, 400);
    }
  }

  const bodyBytes = new Uint8Array(bodySize);
  let byteOffset = 0;
  for (const chunk of chunks) {
    bodyBytes.set(chunk, byteOffset);
    byteOffset += chunk.byteLength;
  }

  let rawBody: string;
  try {
    rawBody = new TextDecoder("utf-8", { fatal: true }).decode(bodyBytes);
  } catch {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ error: "invalid_request" }, 400);
  }

  if (
    !isRecord(body) ||
    typeof body.question !== "string" ||
    (body.locale !== "ko" && body.locale !== "en")
  ) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const question = body.question.trim();
  if (!question || Array.from(question).length > MAX_QUESTION_LENGTH) {
    return jsonResponse({ error: "invalid_request" }, 400);
  }
  const locale = body.locale as Locale;

  let matches: KnowledgeEntry[];
  try {
    matches = retrieve(question, dependencies.knowledge);
  } catch {
    return jsonResponse({ error: "internal_error" }, 500);
  }
  if (matches.length === 0) return jsonResponse({ status: "no_evidence" });

  let generated: GeneratedAnswer;
  const controller = new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      const error = new DOMException("Answer generation timed out", "TimeoutError");
      controller.abort(error);
      reject(error);
    }, ANSWER_TIMEOUT_MS);
  });
  try {
    // AbortSignal을 무시하는 구현이어도 핸들러 자체는 제한 시간에 종료한다.
    generated = await Promise.race([
      dependencies.generateAnswer(
        {
          question,
          locale,
          evidence: matches.map(({ id, title, facts }) => ({ id, title, facts })),
        },
        { signal: controller.signal },
      ),
      timeout,
    ]);
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      return jsonResponse({ error: "upstream_timeout" }, 504);
    }
    return jsonResponse({ error: "upstream_error" }, 502);
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  if (
    !generated ||
    typeof generated.answer !== "string" ||
    Array.from(generated.answer.trim()).length === 0 ||
    Array.from(generated.answer).length > MAX_ANSWER_LENGTH ||
    !Array.isArray(generated.sourceIds) ||
    !generated.sourceIds.every((id) => typeof id === "string")
  ) {
    return jsonResponse({ error: "upstream_error" }, 502);
  }
  if (generated.sourceIds.length === 0) return jsonResponse({ status: "no_evidence" });

  const sourcesById = new Map(matches.map((entry) => [entry.id, entry.source]));
  if (
    new Set(generated.sourceIds).size !== generated.sourceIds.length ||
    generated.sourceIds.some((id) => !sourcesById.has(id))
  ) {
    return jsonResponse({ error: "upstream_error" }, 502);
  }

  return jsonResponse({
    status: "ok",
    answer: generated.answer.trim(),
    sources: generated.sourceIds.map((id) => {
      const source = sourcesById.get(id)!;
      return { id, title: source.title, url: source.url };
    }),
  });
}
