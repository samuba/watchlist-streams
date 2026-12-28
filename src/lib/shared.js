export const countries =
  "DE AT CH US GB FR IT ES NL BE DK FI NO SE PL PT IE CA AU NZ IN JP KR BR MX TR CZ GR RO HU ZA AR CL CO ID PH TH TW SG HK IL AE UA IS LU".split(
    " ",
  );
export const countryName = new Intl.DisplayNames(["en"], { type: "region" });
export const flag = (c) =>
  String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0)));
export function offers(f, c) {
  const r = f.regions?.[c] || {};
  const order = [
    "Netflix",
    "Disney Plus",
    "Amazon Prime Video",
    "Crunchyroll",
    "HBO Max",
    "MUBI",
    "Amazon Video",
    "Apple TV Store",
  ];
  function sort(a = []) {
    const rank = (n) =>
      order.includes(n) ? order.indexOf(n) : n.includes("Channel") ? 100 : 50;
    return [...new Set(a)]
      .sort((a, b) => rank(a) - rank(b))
      .filter(
        (n) =>
          !(
            n.endsWith(" with Ads") &&
            a.includes(n.replace(/( Standard)? with Ads$/, ""))
          ),
      );
  }
  const stream = sort(r.flatrate),
    free = sort([...(r.free || []), ...(r.ads || [])]),
    rent = sort(r.rent),
    buy = sort(r.buy);
  const included = [...new Set([...stream, ...free])],
    paid = sort([...rent, ...buy]);
  return {
    stream,
    free,
    rent,
    buy,
    included,
    paid,
    primary: included.length ? included : paid,
    link:
      r.link ||
      "https://www.themoviedb.org/movie/" + f.tmdb + "/watch?locale=" + c,
  };
}
