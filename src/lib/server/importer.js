import { nextMissingFilm, updateFilms } from "./films.js";

const JOBS_KEY = "jobs";
const STEP_DELAY_MS = 150;
const START_DELAY_MS = 100;

export function createImporter({
  storage,
  db,
  env,
  findNext = nextMissingFilm,
  processFilms = updateFilms,
  now = () => Date.now(),
}) {
  async function readJobs() {
    const jobs = await storage.get(JOBS_KEY);
    return Array.isArray(jobs) ? jobs : [];
  }

  async function writeJobs(jobs) {
    if (jobs.length) await storage.put(JOBS_KEY, jobs);
    else await storage.delete(JOBS_KEY);
  }

  async function ensureAlarm(delayMs) {
    if ((await storage.getAlarm()) === null)
      await storage.setAlarm(now() + delayMs);
  }

  async function enqueue(id, { reset = false } = {}) {
    if (!id) return { queued: false };
    const jobs = await readJobs();
    const existing = jobs.find((job) => job.id === id);
    if (existing) {
      if (reset) {
        existing.cursor = 0;
        existing.failed = 0;
      }
    } else {
      jobs.push({ id, cursor: 0, failed: 0 });
    }
    await writeJobs(jobs);
    await ensureAlarm(START_DELAY_MS);
    return { queued: true };
  }

  async function remove(id) {
    const jobs = await readJobs();
    const next = jobs.filter((job) => job.id !== id);
    if (next.length !== jobs.length) await writeJobs(next);
    if (!next.length && (await storage.getAlarm()) !== null)
      await storage.deleteAlarm();
    return { removed: next.length !== jobs.length };
  }

  async function status(id) {
    const jobs = await readJobs();
    const job = jobs.find((entry) => entry.id === id);
    return {
      active: Boolean(job),
      failed: job?.failed ?? 0,
    };
  }

  async function step() {
    const jobs = await readJobs();
    if (!jobs.length) return { done: true };
    const [job] = jobs;
    const next = await findNext(db, job.id, job.cursor);
    if (!next) {
      jobs.shift();
      await writeJobs(jobs);
      if (jobs.length) await storage.setAlarm(now() + START_DELAY_MS);
      return { done: jobs.length === 0, finished: job.id };
    }
    const failed = await processFilms(db, [next.item], env);
    job.cursor = next.idx + 1;
    job.failed += failed;
    await writeJobs(jobs);
    await storage.setAlarm(now() + STEP_DELAY_MS);
    return { done: false, id: job.id, idx: next.idx, failed };
  }

  return { enqueue, remove, status, step };
}

async function callImporter(env, payload) {
  const ns = env?.LIST_IMPORTER;
  if (!ns) return null;
  try {
    const stub = ns.get(ns.idFromName("default"));
    const res = await stub.fetch("https://list-importer.internal/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function enqueueImport(env, id, options = {}) {
  const res = await callImporter(env, {
    action: "enqueue",
    id,
    reset: Boolean(options.reset),
  });
  return Boolean(res?.queued);
}

export async function removeImport(env, id) {
  await callImporter(env, { action: "remove", id });
}

export async function getImportStatus(env, id) {
  const res = await callImporter(env, { action: "status", id });
  return res ?? { active: false, failed: 0 };
}
