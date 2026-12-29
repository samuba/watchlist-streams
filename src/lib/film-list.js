export const modes = ["Streaming", "Rent or buy", "All films"];

const numericSorts = {
  "Newest first": (film) => Number(film.year) || -Infinity,
  "Oldest first": (film) => -Number(film.year) || -Infinity,
  "IMDb rating": (film) => Number(film.rating) || -Infinity,
  "Letterboxd rating": (film) => Number(film.lb) || -Infinity,
  "Rotten Tomatoes critics": (film) => film.rt?.critics ?? -Infinity,
  "Rotten Tomatoes audience": (film) => film.rt?.audience ?? -Infinity,
};

export const sorts = ["List order", "Title A–Z", ...Object.keys(numericSorts)];

export function filmList(films, mode, provider, sort) {
  const items = films.filter(({ o }) => {
    if (mode === "All films") return true;
    if (mode === "Rent or buy" && o.included.length) return false;
    const services = mode === "Streaming" ? o.included : o.paid;
    return provider === "All providers"
      ? services.length > 0
      : services.includes(provider);
  });

  if (sort === "Title A–Z")
    return items.sort((a, b) => a.title.localeCompare(b.title));
  const value = numericSorts[sort];
  if (value) items.sort((a, b) => value(b) - value(a));
  return items;
}
