import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, mkdir, writeFile, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProgressStore, progressFromReply } from "../src/progress-store.js";

test("collect only successful local matched response metadata with an explicit identity", () => {
  const reply = { usage: { x_magpie_xingchi_progress: { version: 1, rounds: 42, limit: 90, signalSent: false } } };
  const ctx = { success: true, origin: "local", session: "session-a" };
  expect(progressFromReply(reply, ctx).rounds).toBe(42);
  expect(progressFromReply(reply, ctx).siteId).toBe("xingchi");
  expect(progressFromReply({ usage: { x_magpie_xingchi_progress: { ...reply.usage.x_magpie_xingchi_progress, siteId: "omniai" } } }, ctx).siteId).toBe("omniai");
  expect(progressFromReply(reply, { ...ctx, origin: "remote" })).toBeNull();
  expect(progressFromReply(reply, { ...ctx, session: "" })).toBeNull();
  expect(progressFromReply({}, ctx)).toBeNull();
  expect(progressFromReply(reply, { ...ctx, success: false })).toBeNull();
});

test("the same Codex conversation has independent progress per API site", async () => {
  const root = await mkdtemp(join(tmpdir(), "xingchi-panel-sites-"));
  try {
    const codexHome = join(root, "codex");
    const rollout = join(codexHome, "sessions", "rollout-shared-session.jsonl");
    await mkdir(join(codexHome, "sessions"), { recursive: true });
    await writeFile(rollout, "");
    const db = new Database(join(codexHome, "state_5.sqlite"));
    db.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, rollout_path TEXT)");
    db.query("INSERT INTO threads VALUES ('shared-session', 'Shared', ?)").run(rollout);
    db.close();
    const store = createProgressStore({ dataDirectory: join(root, "magpie"), codexHome });
    await store.record({ id: "shared-session", siteId: "xingchi", rounds: 89, limit: 90, updatedAt: 1, observedAt: 1 });
    await store.record({ id: "shared-session", siteId: "omniai", rounds: 50, limit: 90, updatedAt: 2, observedAt: 2 });
    expect((await store.snapshot(true)).sessions.map(row => [row.siteId, row.rounds]).sort())
      .toEqual([["omniai", 50], ["xingchi", 89]]);
    expect(await store.remove("shared-session", "omniai")).toEqual({ removed: 1 });
    const restored = createProgressStore({ dataDirectory: join(root, "magpie"), codexHome });
    expect((await restored.snapshot(true)).sessions.map(row => [row.siteId, row.rounds]))
      .toEqual([["xingchi", 89]]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("distinct sessions, early compaction, deletion and archive stay consistent", async () => {
  const root = await mkdtemp(join(tmpdir(), "xingchi-panel-test-"));
  try {
    const dataDirectory = join(root, "magpie");
    const codexHome = join(root, "codex");
    const sessions = join(codexHome, "sessions");
    await mkdir(sessions, { recursive: true });
    const database = join(codexHome, "state_5.sqlite");
    const db = new Database(database);
    db.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, rollout_path TEXT, archived INTEGER)");
    for (const id of ["session-a", "session-b"]) {
      const path = join(sessions, `rollout-${id}.jsonl`);
      await writeFile(path, "");
      db.query("INSERT INTO threads VALUES (?, ?, ?, 0)").run(id, `Title ${id}`, path);
    }
    const store = createProgressStore({ dataDirectory, codexHome });
    const row = (id, rounds, observedAt) => ({ id, rounds, limit: 90, observedAt, updatedAt: observedAt, signalSent: rounds >= 90 });
    await Promise.all([store.record(row("session-a", 50, 100)), store.record(row("session-b", 45, 100))]);
    expect((await store.snapshot(true)).sessions.map(s => s.rounds).sort()).toEqual([45, 50]);
    await store.record(row("session-a", 1, 200));
    await store.record(row("session-a", 55, 150));
    expect((await store.snapshot(true)).sessions.find(s => s.id === "session-a").rounds).toBe(1);
    // Catalog deletion must remove the row even with an orphan rollout present.
    db.query("DELETE FROM threads WHERE id = ?").run("session-a");
    expect((await store.snapshot(true)).sessions.map(s => s.id)).toEqual(["session-b"]);
    const restored = createProgressStore({ dataDirectory, codexHome });
    expect((await restored.snapshot(true)).sessions.map(s => s.id)).toEqual(["session-b"]);
    db.query("UPDATE threads SET archived = 1 WHERE id = ?").run("session-b");
    expect((await store.snapshot(true)).sessions).toHaveLength(1);
    const trash = join(dataDirectory, "trash", "sessions", "codex", "deleted-b");
    await mkdir(trash, { recursive: true });
    await writeFile(join(trash, "session.json"), JSON.stringify({ agent: "codex", id: "session-b" }));
    expect((await store.snapshot(true)).sessions).toHaveLength(0);
    db.close();
    const state = JSON.parse(await readFile(store.path, "utf8"));
    expect(state.sessions).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("unreadable catalogs preserve prior rows and report a synchronization warning", async () => {
  const root = await mkdtemp(join(tmpdir(), "xingchi-panel-error-"));
  try {
    const codexHome = join(root, "codex");
    await mkdir(codexHome);
    const database = join(codexHome, "state_5.sqlite");
    const db = new Database(database);
    db.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, rollout_path TEXT)");
    db.query("INSERT INTO threads VALUES ('session-a', 'A', '')").run();
    db.close();
    const store = createProgressStore({ dataDirectory: join(root, "data"), codexHome });
    await store.record({ id: "session-a", rounds: 7, limit: 90, updatedAt: 1, observedAt: 1 });
    expect((await store.snapshot(true)).sessions).toHaveLength(1);
    await writeFile(database, "not a sqlite database");
    const snapshot = await store.snapshot(true);
    expect(snapshot.sessions).toHaveLength(1);
    expect(snapshot.warning).not.toBe("");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rollout-only sessions disappear after their file is deleted, unknown identities stay hidden", async () => {
  const root = await mkdtemp(join(tmpdir(), "xingchi-panel-files-"));
  try {
    const codexHome = join(root, "codex");
    const path = join(codexHome, "sessions", "rollout-file-session.jsonl");
    await mkdir(join(codexHome, "sessions"), { recursive: true });
    await writeFile(path, "");
    const store = createProgressStore({ dataDirectory: join(root, "magpie"), codexHome });
    for (const id of ["file-session", "unmatched"]) {
      await store.record({ id, rounds: 12, limit: 90, updatedAt: 1, observedAt: 1 });
    }
    expect((await store.snapshot(true)).sessions.map(s => s.id)).toEqual(["file-session"]);
    expect((await store.snapshot(true)).pending).toBe(1);
    await rm(path);
    expect((await store.snapshot(true)).sessions).toHaveLength(0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("manual cleanup removes unmatched rows but retains active and archived sessions", async () => {
  const root = await mkdtemp(join(tmpdir(), "xingchi-panel-cleanup-"));
  try {
    const dataDirectory = join(root, "magpie");
    const codexHome = join(root, "codex");
    const archived = join(codexHome, "archived_sessions", "rollout-archived-session.jsonl");
    const active = join(codexHome, "sessions", "rollout-active-session.jsonl");
    await mkdir(join(codexHome, "archived_sessions"), { recursive: true });
    await mkdir(join(codexHome, "sessions"), { recursive: true });
    await writeFile(archived, "");
    await writeFile(active, "");
    const database = new Database(join(codexHome, "state_5.sqlite"));
    database.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, rollout_path TEXT)");
    database.query("INSERT INTO threads VALUES (?, ?, ?)").run("active-session", "Active", active);
    const store = createProgressStore({ dataDirectory, codexHome });
    for (const id of ["active-session", "archived-session", "unmatched-session"]) {
      await store.record({ id, rounds: 13, limit: 90, updatedAt: 1, observedAt: 1 });
    }
    await store.snapshot(true);
    expect((await store.cleanupDeleted()).removed).toBe(1);
    expect((await store.snapshot(true)).sessions.map(s => s.id).sort())
      .toEqual(["active-session", "archived-session"]);
    database.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("manual cleanup fails closed and single-row removal can be recreated with current rounds", async () => {
  const root = await mkdtemp(join(tmpdir(), "xingchi-panel-actions-"));
  try {
    const codexHome = join(root, "codex");
    await mkdir(codexHome);
    const database = join(codexHome, "state_5.sqlite");
    const db = new Database(database);
    db.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, rollout_path TEXT)");
    db.query("INSERT INTO threads VALUES ('active-session', 'Active', '')").run();
    db.close();
    const store = createProgressStore({ dataDirectory: join(root, "data"), codexHome });
    await store.record({ id: "active-session", rounds: 22, limit: 90, updatedAt: 1, observedAt: 1 });
    await store.snapshot(true);
    await writeFile(database, "not a sqlite database");
    await expect(store.cleanupDeleted()).rejects.toThrow();
    expect((await store.snapshot(true)).sessions.map(s => [s.id, s.rounds]))
      .toEqual([["active-session", 22]]);
    expect(await store.remove("active-session")).toEqual({ removed: 1 });
    expect((await store.snapshot(true)).sessions).toEqual([]);
    await rm(database);
    const restoredDb = new Database(database);
    restoredDb.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, title TEXT, rollout_path TEXT)");
    restoredDb.query("INSERT INTO threads VALUES ('active-session', 'Active', '')").run();
    restoredDb.close();
    await store.record({ id: "active-session", rounds: 37, limit: 90, updatedAt: 2, observedAt: 2 });
    expect((await store.snapshot(true)).sessions.map(s => [s.id, s.rounds]))
      .toEqual([["active-session", 37]]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
