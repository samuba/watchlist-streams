import { filmKey } from "#lib/shared.js";
import { rottenTomatoes } from "./rotten-tomatoes.js";
import { directorLinks, letterboxdCredits } from "./directors.js";
import { page } from "./import.js";
export const key = filmKey;
export async function fetchTMDB(token, path) {
  const u = new URL("https://api.themoviedb.org/3/" + path);
  const headers = {};
  if (token.length === 32) u.searchParams.set("api_key", token);
  else headers.Authorization = "Bearer " + token;
  const r = await fetch(u, { headers, signal: AbortSignal.timeout(9000) });
  if (!r.ok) {
    const error = Error("TMDB returned " + r.status);
    error.status = r.status;
    throw error;
  }
  return r.json();
}
function unmatched(message) {
  const error = Error(message);
  error.unmatched = true;
  return error;
}
function normalizeTitle(title) {
  return String(title || "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
}
function listedTitles(f) {
  return [f.title, f.originalTitle, ...(f.alternativeTitles ?? [])].filter(
    Boolean,
  );
}
function candidateTitles(item, kind) {
  return kind === "tv"
    ? [item.name, item.original_name]
    : [item.title, item.original_title];
}
function candidateYear(item, kind) {
  const date = kind === "tv" ? item.first_air_date : item.release_date;
  return date?.slice(0, 4) || "";
}
function titlesMatch(f, item, kind) {
  const wanted = new Set(listedTitles(f).map(normalizeTitle).filter(Boolean));
  return candidateTitles(item, kind).some((title) =>
    wanted.has(normalizeTitle(title)),
  );
}
function yearMatches(f, item, kind) {
  if (!f.year) return true;
  const year = candidateYear(item, kind);
  return !year || year === String(f.year);
}
function uniqueMatch(results, f, kind) {
  const matches = (results ?? []).filter(
    (item) => titlesMatch(f, item, kind) && yearMatches(f, item, kind),
  );
  return matches.length === 1 ? matches[0] : null;
}
function movieAppend() {
  return "watch/providers,credits,alternative_titles,translations,release_dates,videos";
}
function tvAppend() {
  return "watch/providers,credits,alternative_titles,translations,external_ids,videos";
}
const crewRoles = {
  Producer: "Producer",
  "Executive Producer": "Executive producer",
  Writer: "Writer",
  Screenplay: "Screenplay",
  Story: "Story",
  Novel: "Novel",
  Editor: "Editor",
  "Director of Photography": "Cinematography",
  "Production Design": "Production design",
  "Art Direction": "Art direction",
  "Set Decoration": "Set decoration",
  "Costume Design": "Costumes",
  "Makeup Artist": "Makeup",
  "Original Music Composer": "Composer",
  "Sound Designer": "Sound",
  "Visual Effects Supervisor": "Visual effects",
  "Stunt Coordinator": "Stunts",
};

function creditIds(entries = []) {
  const ids = new Map();
  for (const { name, id } of entries) {
    if (!name || !Number.isSafeInteger(id) || id <= 0) continue;
    ids.set(name, ids.has(name) && ids.get(name) !== id ? null : id);
  }
  return Object.fromEntries(ids);
}

function applyFilmDetails(f, m, directors) {
  if (m.backdrop_path && m.backdrop_path !== m.poster_path)
    f.backdrop = "https://image.tmdb.org/t/p/w1280" + m.backdrop_path;
  f.tagline = m.tagline;
  const trailers = m.videos?.results?.filter(
    ({ type, site, key }) =>
      type === "Trailer" &&
      ((site === "YouTube" && /^[\w-]{11}$/.test(key)) ||
        (site === "Vimeo" && /^\d+$/.test(key))),
  );
  const trailer = trailers?.find((video) => video.official) ?? trailers?.[0];
  if (trailer)
    f.trailer =
      trailer.site === "YouTube"
        ? "https://www.youtube.com/watch?v=" + trailer.key
        : "https://vimeo.com/" + trailer.key;
  f.studios = m.production_companies
    ?.map((company) => company.name)
    .filter(Boolean);
  f.language = m.original_language;
  f.languages = m.spoken_languages
    ?.map((language) => language.english_name)
    .filter(Boolean);
  const crew = m.credits?.crew ?? [];
  f.studioIds = creditIds(m.production_companies);
  f.personIds = creditIds([
    ...(m.credits?.cast ?? []),
    ...directors,
    ...crew.filter(({ job }) => Object.hasOwn(crewRoles, job)),
  ]);
  f.crew = {};
  for (const [job, role] of Object.entries(crewRoles)) {
    const names = crew
      .filter((person) => person.job === job && person.name)
      .map((person) => person.name);
    if (names.length) f.crew[role] = [...new Set(names)];
  }
  const formats = [
    "",
    "Premiere",
    "Limited theatrical",
    "Theatrical",
    "Digital",
    "Physical",
    "TV",
  ];
  f.releases = (m.release_dates?.results ?? [])
    .flatMap(({ iso_3166_1, release_dates }) =>
      release_dates
        .filter((r) => r.release_date && formats[r.type])
        .map((r) => ({
          country: iso_3166_1,
          date: r.release_date.slice(0, 10),
          format: formats[r.type],
          rating: r.certification || undefined,
        })),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}
function applyMovie(f, m) {
  f.kind = "movie";
  f.alternativeTitles = [
    ...new Set(
      [
        m.title,
        m.original_title,
        ...(m.alternative_titles?.titles ?? []).map((item) => item.title),
        ...(m.translations?.translations ?? []).map((item) => item.data?.title),
        ...(f.alternativeTitles ?? []),
      ].filter((title) => title && title !== f.title),
    ),
  ];
  if (m.credits?.cast?.length)
    f.cast = [
      ...new Set(m.credits.cast.map((person) => person.name).filter(Boolean)),
    ];
  f.runtime = m.runtime || f.runtime;
  f.productionCountries =
    m.production_countries
      ?.map((country) => country.iso_3166_1)
      .filter((code) => /^[A-Z]{2}$/.test(code)) ?? f.productionCountries;
  f.genres = m.genres?.map((genre) => genre.name) ?? f.genres;
  const directors =
    m.credits?.crew?.filter(
      (person) => person.job === "Director" && person.name,
    ) ?? [];
  if (directors.length)
    f.directors = [...new Set(directors.map((person) => person.name))];
  f.overview = m.overview || f.overview;
  f.imdb = m.imdb_id || f.imdb;
  f.year = m.release_date?.slice(0, 4) || f.year;
  if (m.poster_path) f.poster = "https://image.tmdb.org/t/p/w500" + m.poster_path;
  return directors;
}
function applyTV(f, m) {
  f.kind = "tv";
  f.alternativeTitles = [
    ...new Set(
      [
        m.name,
        m.original_name,
        ...(m.alternative_titles?.results ?? m.alternative_titles?.titles ?? []).map(
          (item) => item.title,
        ),
        ...(m.translations?.translations ?? []).map(
          (item) => item.data?.name || item.data?.title,
        ),
        ...(f.alternativeTitles ?? []),
      ].filter((title) => title && title !== f.title),
    ),
  ];
  if (m.credits?.cast?.length)
    f.cast = [
      ...new Set(m.credits.cast.map((person) => person.name).filter(Boolean)),
    ];
  f.runtime = m.episode_run_time?.[0] || f.runtime;
  f.productionCountries =
    (m.origin_country ?? m.production_countries?.map((country) => country.iso_3166_1))
      ?.filter((code) => /^[A-Z]{2}$/.test(code)) ?? f.productionCountries;
  f.genres = m.genres?.map((genre) => genre.name) ?? f.genres;
  const creators = (m.created_by ?? []).filter((person) => person.name);
  const directed =
    m.credits?.crew?.filter(
      (person) => person.job === "Director" && person.name,
    ) ?? [];
  const directors = creators.length ? creators : directed;
  if (directors.length)
    f.directors = [...new Set(directors.map((person) => person.name))];
  f.overview = m.overview || f.overview;
  f.imdb = m.external_ids?.imdb_id || m.imdb_id || f.imdb;
  f.year = m.first_air_date?.slice(0, 4) || f.year;
  if (m.poster_path) f.poster = "https://image.tmdb.org/t/p/w500" + m.poster_path;
  return directors;
}
function applyProviders(f, details) {
  const results = details["watch/providers"]?.results;
  if (!results) throw Error("Missing provider response");
  f.regions = Object.fromEntries(
    Object.entries(results).map(([c, r]) => [
      c,
      {
        link: r.link,
        ...Object.fromEntries(
          ["flatrate", "free", "ads", "rent", "buy"]
            .filter((k) => r[k])
            .map((k) => [k, r[k].map((p) => p.provider_name)]),
        ),
      },
    ]),
  );
}
export async function lookup(input, env) {
  // Ranks belong to list entries and must never enter the shared film cache.
  const { rank, ...f } = input;
  let credits = [];
  let directors = [];
  const token = env.TMDB_TOKEN?.trim();
  const tmdb = (path) => fetchTMDB(token, path);
  async function loadDetails(kind, id) {
    try {
      return await tmdb(
        kind +
          "/" +
          id +
          "?append_to_response=" +
          (kind === "tv" ? tvAppend() : movieAppend()),
      );
    } catch (error) {
      if (error.status === 404) return null;
      throw error;
    }
  }
  async function letterboxd(path) {
    const html = await page("https://letterboxd.com/" + path + "/");
    const id = html.match(/data-tmdb-id="(\d+)"/)?.[1];
    if (f.tmdb && id && id !== String(f.tmdb)) return;
    credits = letterboxdCredits(html);
    f.tmdb ||= id;
    f.imdb ||= html.match(/imdb.com\/title\/(tt\d+)/)?.[1];
    f.originalTitle ||= html.match(
      /class="originalname"[\s\S]*?<em[^>]*>([^<]+)<\/em>/,
    )?.[1];
    f.lb = Number(html.match(/"ratingValue":\s*([\d.]+)/)?.[1]) || f.lb;
    f.poster ||= html.match(/"image":"(https:\/\/a.ltrbxd.com\/[^"]+)"/)?.[1];
    f.slug ||= html.match(/letterboxd.com\/film\/([\w-]+)\//)?.[1];
  }
  if (f.slug && !f.tmdb) await letterboxd("film/" + f.slug).catch(() => {});
  if (token) {
    let kind = "movie";
    let details = null;
    let invalidMovieId;
    if (f.tmdb) {
      details = await loadDetails("movie", f.tmdb);
      if (!details) {
        invalidMovieId = f.tmdb;
        f.tmdb = undefined;
      }
    }
    if (!details && f.imdb) {
      const found = await tmdb("find/" + f.imdb + "?external_source=imdb_id");
      if (found.movie_results?.[0]?.id) {
        f.tmdb = found.movie_results[0].id;
        kind = "movie";
      } else if (found.tv_results?.length === 1) {
        f.tmdb = found.tv_results[0].id;
        kind = "tv";
      } else {
        const tv = uniqueMatch(found.tv_results, f, "tv");
        if (tv) {
          f.tmdb = tv.id;
          kind = "tv";
        }
      }
    }
    if (!details && !f.tmdb && !f.imdb && !invalidMovieId)
      f.tmdb = (
        await tmdb(
          "search/movie?query=" +
            encodeURIComponent(f.title) +
            "&year=" +
            encodeURIComponent(f.year || ""),
        )
      ).results?.[0]?.id;
    if (!details && !f.tmdb) {
      for (const title of listedTitles(f)) {
        const movies = await tmdb(
          "search/movie?query=" +
            encodeURIComponent(title) +
            "&year=" +
            encodeURIComponent(f.year || ""),
        );
        const movie = uniqueMatch(movies.results, f, "movie");
        if (movie) {
          f.tmdb = movie.id;
          kind = "movie";
          break;
        }
      }
    }
    if (!details && !f.tmdb && invalidMovieId) {
      const tv = await loadDetails("tv", invalidMovieId);
      if (tv && titlesMatch(f, tv, "tv") && yearMatches(f, tv, "tv")) {
        details = tv;
        f.tmdb = invalidMovieId;
        kind = "tv";
      }
    }
    if (!details && !f.tmdb) {
      for (const title of listedTitles(f)) {
        const shows = await tmdb(
          "search/tv?query=" +
            encodeURIComponent(title) +
            "&first_air_date_year=" +
            encodeURIComponent(f.year || ""),
        );
        const tv = uniqueMatch(shows.results, f, "tv");
        if (tv) {
          f.tmdb = tv.id;
          kind = "tv";
          break;
        }
      }
    }
    if (!details && f.tmdb) details = await loadDetails(kind, f.tmdb);
    if (!details || !f.tmdb)
      throw unmatched(
        kind === "tv" || invalidMovieId
          ? "No matching movie or series"
          : "No matching movie",
      );
    f.kind = kind;
    directors = kind === "tv" ? applyTV(f, details) : applyMovie(f, details);
    applyFilmDetails(f, details, directors);
    applyProviders(f, details);
    delete f.originalTitle;
  }
  const ratings = rottenTomatoes(f).catch(() => f.rt);
  if (f.slug && !f.lb) await letterboxd("film/" + f.slug).catch(() => {});
  else if (f.kind !== "tv" && f.tmdb && !f.lb)
    await letterboxd("tmdb/" + f.tmdb).catch(() => {});
  if (directors.length) {
    const missing = directors.filter(
      (person) => !f.directorLinks?.[person.name],
    );
    if (missing.length)
      f.directorLinks = {
        ...f.directorLinks,
        ...(await directorLinks(missing, credits, tmdb)),
      };
  }
  if (f.imdb)
    try {
      const meta = (
        await (
          await fetch(
            "https://v3-cinemeta.strem.io/meta/" +
              (f.kind === "tv" ? "series" : "movie") +
              "/" +
              f.imdb +
              ".json",
            { signal: AbortSignal.timeout(6000) },
          )
        ).json()
      ).meta;
      f.rating = meta.imdbRating || f.rating;
      f.poster ||= meta.poster;
      if (!f.cast?.length && Array.isArray(meta.cast))
        f.cast = [
          ...new Set(
            meta.cast.filter((name) => typeof name === "string" && name),
          ),
        ];
    } catch {}
  const rt = await ratings;
  if (rt) f.rt = rt;
  return f;
}
