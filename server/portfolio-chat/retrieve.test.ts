import assert from "node:assert/strict";
import test from "node:test";
import { retrieve, type KnowledgeEntry } from "./retrieve.ts";

// 검색 동작만 검증하기 위한 예시 자료이며 운영 지식 데이터가 아니다.
const corpus: KnowledgeEntry[] = [
  {
    id: "dopaminetto",
    title: "Dopaminetto",
    aliases: ["도파민또"],
    tags: ["community", "voice"],
    facts: ["Real-time presence and voice broadcasting."],
    source: {
      title: "Dopaminetto portfolio",
      url: "https://tomorrowcho.notion.site/0bc8d10633b2481c88bb49ea293d193f",
      checkedAt: "2026-12-11",
    },
    approved: true,
  },
  {
    id: "calendar",
    title: "YU Calendar",
    aliases: ["캘린더"],
    tags: ["scheduling", "holidays"],
    facts: ["Public holiday lookup and schedule CRUD."],
    source: {
      title: "YU Calendar portfolio",
      url: "https://tomorrowcho.notion.site/0bc8d10633b2481c88bb49ea293d193f",
      checkedAt: "2026-12-11",
    },
    approved: true,
  },
];

test("영문 프로젝트명과 한국어 별칭이 같은 자료를 찾는다", () => {
  assert.deepEqual(retrieve("Dopaminetto", corpus).map(({ id }) => id), ["dopaminetto"]);
  assert.deepEqual(retrieve("도파민또", corpus).map(({ id }) => id), ["dopaminetto"]);
});

test("무관한 질문이나 일반 태그 한 단어만으로는 자료를 찾지 않는다", () => {
  assert.deepEqual(retrieve("날씨가 어떤가요?", corpus), []);
  assert.deepEqual(retrieve("community", corpus), []);
  // 두 태그가 함께 일치하면 관련 자료로 검색한다.
  assert.deepEqual(retrieve("community voice", corpus).map(({ id }) => id), ["dopaminetto"]);
});

test("중복 ID와 Notion이 아닌 출처 URL을 거부한다", () => {
  assert.throws(() => retrieve("캘린더", [corpus[0], corpus[0]]), /Duplicate knowledge ID/);
  assert.throws(
    () => retrieve("캘린더", [{ ...corpus[0], source: { ...corpus[0].source, url: "https://example.com" } }]),
    /Unsupported source URL/,
  );
});

test("승인되지 않은 자료는 검색 결과에 포함하지 않는다", () => {
  assert.deepEqual(retrieve("도파민또", [{ ...corpus[0], approved: false }]), []);
});
