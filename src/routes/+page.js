import { error } from "@sveltejs/kit";
import { fetchFilms } from "#lib/pages.js";

// Large lists must never be rendered or serialized in a single Worker invocation.
export const ssr = false;

export async function load({ data, fetch }) {
  const { selected, country } = data;
  if (!selected) return { ...data, films: [] };
  const films = await fetchFilms(async (offset) => {
    const params = new URLSearchParams({
      id: selected.id,
      country,
      offset: String(offset),
    });
    const response = await fetch("/api/films?" + params);
    if (!response.ok)
      error(
        response.status,
        "Could not load this list. Please reload to try again.",
      );
    return response.json();
  }, selected.count);
  return { ...data, films };
}
