import assert from "node:assert/strict";
import test from "node:test";
import { isM4sSource, isNativeQueueSource } from "../apps/ui/src/utils/url";
import { resolvePageImportPlan } from "../apps/ui/src/utils/page-import";

const source =
  "https://cdn.example.test/video/track.m4s?deadline=123&upsig=fixture-only&orderid=0,3";
const task = {
  url: source,
  type: "direct",
  name: "",
  headers: "",
  folder: "",
} as any;
const unavailable = async (): Promise<never> => {
  throw new TypeError("fetch failed");
};

for (const ext of [
  "mp4",
  "m4s",
  "m3u8",
  "mpd",
  "mp3",
  "m4a",
  "aac",
  "wav",
  "flac",
  "webm",
  "mkv",
]) {
  test(`native queue accepts ${ext} by pathname`, () => {
    assert.equal(
      isNativeQueueSource(
        `https://cdn.example.test/a.${ext.toUpperCase()}?fixture=1`,
        "direct",
      ),
      true,
    );
  });
}

test("M4S detection is path based and does not label other URLs", () => {
  assert.equal(isM4sSource(source), true);
  assert.equal(isM4sSource("https://cdn.example.test/a.M4S#fragment"), true);
  for (const value of [
    "invalid",
    "https://example.test/watch?url=a.m4s",
    "ftp://example.test/a.m4s",
    "https://example.test/a.mp4",
  ]) {
    assert.equal(isM4sSource(value), false);
  }
});

test("query and spoofed hosts cannot authorize native page fallback", () => {
  for (const value of [
    "https://example.test/watch?media=a.mp4",
    "https://example.test/watch#a.mp4",
    "https://evil-bilibili.com/watch",
    "https://bilibili.com.example.test/watch",
  ]) {
    assert.equal(isNativeQueueSource(value, "bilibili"), false);
  }
  assert.equal(
    isNativeQueueSource("https://example.test/?next=youtube.com", "youtube"),
    false,
  );
});

test("native platform pages and valid magnets retain the offline path", () => {
  assert.equal(
    isNativeQueueSource(
      "https://www.bilibili.com/video/BV-fixture",
      "bilibili",
    ),
    true,
  );
  assert.equal(
    isNativeQueueSource("https://youtu.be/fixture", "youtube"),
    true,
  );
  assert.equal(
    isNativeQueueSource(`magnet:?xt=urn:btih:${"a".repeat(40)}`, "torrent"),
    true,
  );
  assert.equal(
    isNativeQueueSource("magnet:?dn=missing-topic", "torrent"),
    false,
  );
});

test("offline M4S keeps the exact URL and direct type", async () => {
  const plan = await resolvePageImportPlan(
    unavailable,
    async () => [task],
    new AbortController().signal,
  );
  assert.equal(plan.payload?.tasks?.[0].url, source);
  assert.equal(plan.payload?.tasks?.[0].type, "direct");
});

test("successful empty plan is not misreported as offline or bypassed", async () => {
  await assert.rejects(
    resolvePageImportPlan(
      async () => ({ payload: { tasks: [] } }),
      async () => {
        throw new Error("must not use fallback");
      },
      new AbortController().signal,
    ),
    /VDO 已连接，但没有可提交任务/,
  );
});

test("mixed unknown webpage and M4S stays atomic when offline", async () => {
  await assert.rejects(
    resolvePageImportPlan(
      unavailable,
      async () => [task, { ...task, url: "https://example.test/watch" }],
      new AbortController().signal,
    ),
    /未能连接 VDO 或读取下载计划/,
  );
});

test("cancelled plan cannot fall back or submit", async () => {
  const controller = new AbortController();
  await assert.rejects(
    resolvePageImportPlan(
      async () => {
        controller.abort();
        return { payload: { tasks: [task] } };
      },
      unavailable,
      controller.signal,
    ),
    { name: "AbortError" },
  );
});
