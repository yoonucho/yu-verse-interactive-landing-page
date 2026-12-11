export interface KnowledgeEntry {
  id: string;
  title: string;
  aliases: string[];
  tags: string[];
  facts: string[];
  source: { title: string; url: string; checkedAt: string };
  approved: boolean;
}

function normalize(value: string): string {
  // 한글 조합형과 영문 대소문자 차이를 줄여 같은 검색어로 처리한다.
  return value.normalize("NFKC").toLocaleLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function isNotionUrl(value: string): boolean {
  try {
    const url = new URL(value);
    // 답변 근거가 승인된 공개 Notion 자료 밖으로 향하지 않게 제한한다.
    return url.protocol === "https:" && (url.hostname === "notion.so" || url.hostname.endsWith(".notion.so") || url.hostname.endsWith(".notion.site"));
  } catch {
    return false;
  }
}

export function retrieve(question: string, corpus: readonly KnowledgeEntry[], limit = 3): KnowledgeEntry[] {
  const ids = new Set<string>();
  for (const entry of corpus) {
    if (ids.has(entry.id)) throw new Error(`Duplicate knowledge ID: ${entry.id}`);
    ids.add(entry.id);
    if (!isNotionUrl(entry.source.url)) throw new Error(`Unsupported source URL: ${entry.source.url}`);
  }

  const query = normalize(question);
  if (!query || !Number.isInteger(limit) || limit < 1) return [];
  const terms = query.split(" ").filter((term) => term.length > 1);

  return corpus
    .filter((entry) => entry.approved)
    .map((entry) => {
      const names = [entry.title, ...entry.aliases].map(normalize).filter(Boolean);
      const exactName = names.some((name) => query.includes(name));
      const termMatches = new Set(entry.tags.flatMap((tag) => normalize(tag).split(" ").filter((term) => terms.includes(term))));
      // 흔한 태그 하나만 겹쳐 엉뚱한 자료가 선택되는 일을 줄인다.
      return { entry, score: exactName ? 100 : termMatches.size >= 2 ? 10 + termMatches.size : 0 };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id))
    .slice(0, limit)
    .map(({ entry }) => entry);
}
