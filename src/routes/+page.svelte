<script>
  import "../style.css";
  import { resolve } from "$app/paths";
  import { goto, refreshAll } from "$app/navigation";
  import {
    ChevronDown,
    Search,
    Plus,
    ArrowDownWideNarrow,
    LayoutGrid,
    List,
    X,
    Check,
    ArrowUpRight,
    Trash2,
    UserRound,
    SlidersHorizontal,
    Clapperboard,
    Globe,
    Lock,
    ChevronRight,
    LogOut,
  } from "@lucide/svelte";
  import { countries, countryName, flag, offers } from "#lib/shared.js";
  import icons from "#lib/icons.json";
  let { data } = $props();
  let query = $state(""),
    mode = $state("All films"),
    provider = $state("All providers"),
    sort = $state("List order"),
    rows = $state(false);
  let menu = $state(""),
    dialog,
    modal = $state(""),
    film = $state(null),
    message = $state(""),
    busy = $state(false);
  let adding = false;
  let email = $state(""),
    otp = $state(""),
    site = $state("Letterboxd"),
    value = $state(""),
    choices = $state([]),
    csv = $state(""),
    filename = $state(""),
    share = $state(true);
  const modes = ["All films", "Streaming", "Rent or buy"],
    sorts = [
      "List order",
      "Title A–Z",
      "Newest first",
      "IMDb rating",
      "Letterboxd rating",
    ];
  let films = $derived(
    data.films.map((f, i) => ({ ...f, i, o: offers(f, data.country) })),
  );
  let providers = $derived([
    "All providers",
    ...Array.from(
      new Set(films.flatMap((f) => [...f.o.included, ...f.o.paid])),
    ).sort(),
  ]);
  let results = $derived.by(() => {
    let items = films.filter(
      (f) =>
        f.title.toLowerCase().includes(query.trim().toLowerCase()) &&
        (mode === "All films" ||
          (mode === "Streaming"
            ? f.o.included.length
            : !f.o.included.length && f.o.paid.length)) &&
        (provider === "All providers" ||
          (mode === "Streaming"
            ? f.o.included
            : mode === "Rent or buy"
              ? f.o.paid
              : [...f.o.included, ...f.o.paid]
          ).includes(provider)),
    );
    if (sort === "Title A–Z")
      items.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort !== "List order") {
      const k =
        sort === "Newest first"
          ? "year"
          : sort === "IMDb rating"
            ? "rating"
            : "lb";
      items.sort((a, b) => (Number(b[k]) || 0) - (Number(a[k]) || 0));
    }
    return items;
  });
  function reset() {
    query = "";
    mode = modes[0];
    provider = "All providers";
    sort = sorts[0];
    menu = "";
  }
  function toggle(m) {
    menu = menu === m ? "" : m;
  }
  function show(m) {
    menu = "";
    message = "";
    modal = m;
    dialog.showModal();
  }
  function close() {
    dialog.close();
    message = "";
    modal = "";
  }
  function add() {
    adding = true;
    value = "";
    csv = "";
    choices = [];
    share = true;
    site = "Letterboxd";
    show(data.email ? "Add list" : "Sign in");
  }
  async function post(body, path = "/api/library") {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok)
      throw Error(out.message || "Something went wrong. Please try again.");
    return out;
  }
  async function run(task) {
    if (busy) return;
    busy = true;
    message = "";
    try {
      await task();
    } catch (e) {
      message = e.message;
    } finally {
      busy = false;
    }
  }
  function choose(id) {
    reset();
    return goto(resolve("/?list=" + id), { refreshAll: true });
  }
  function region(c) {
    menu = "";
    run(async () => {
      await post({ action: "country", country: c });
      reset();
      await refreshAll();
    });
  }
  function signin() {
    run(async () => {
      if (modal === "Sign in") {
        await post(
          { email, type: "sign-in" },
          "/api/auth/email-otp/send-verification-otp",
        );
        otp = "";
        show("Enter your code");
      } else {
        await post({ email, otp }, "/api/auth/sign-in/email-otp");
        await refreshAll();
        close();
        if (adding) add();
      }
    });
  }
  let progress = $state("");
  async function fill(id, count) {
    try {
      for (let offset = 4; offset < count; offset += 5) {
        progress = "Checking availability · " + offset + " of " + count;
        await post({ action: "fill", id, offset });
        if (data.selected.id === id) await refreshAll();
      }
    } catch {
      message = "Remaining films will be checked on the next daily refresh.";
    } finally {
      progress = "";
    }
  }
  function save(url) {
    run(async () => {
      const out = await post({ value: url, csv, name: filename, share });
      close();
      await choose(out.id);
      void fill(out.id, out.count);
    });
  }
  function find() {
    run(async () => {
      const out = await post({ action: "discover", value, site });
      choices = out.choices;
      message = out.warning || "";
    });
  }
  function accountAction(action) {
    run(async () => {
      if (action === "sign-out") await post({}, "/api/auth/sign-out");
      else await post({ action, id: data.selected.id });
      close();
      reset();
      await goto(resolve("/" + (action === "share" ? location.search : "")), {
        refreshAll: true,
      });
    });
  }
</script>

<svelte:head>
  <title>Watchlist Streams</title><meta
    name="description"
    content="Browse movie lists and find where to stream, rent or buy each film in your country."
  />
</svelte:head>
<svelte:window
  onclick={(e) => {
    if (!e.target.closest(".drop")) menu = "";
  }}
  onkeydown={(e) => {
    if (e.key === "Escape") menu = "";
  }}
/>
{#snippet option(name, active, action)}
  <button class="option" onclick={action}>
    <span>{name}</span>{#if active}<Check size={16} />{/if}
  </button>
{/snippet}
{#snippet icon(n)}
  {#if icons[n]}<img
      class="provider"
      src={"/providers/" + icons[n] + ".jpg"}
      alt={n}
      title={n}
    />
  {:else}<span class="provider generic" title={n}>{n.slice(0, 2)}</span>{/if}
{/snippet}
{#snippet ratings(f)}
  <div class="ratings">
    <span class="dots" title="Letterboxd"><i></i><i></i><i></i></span>{f.lb
      ? Number(f.lb).toFixed(1)
      : "–"}<span class="imdb">IMDb</span>{f.rating
      ? Number(f.rating).toFixed(1)
      : "–"}
  </div>
{/snippet}
<header>
  <div class="wrap flex items-center justify-between gap-5">
    <a href={resolve("/")} class="brand flex items-center">
      <img src="/mark.svg" alt="" />Watchlist<span>Streams</span>
    </a>
    <div class="tools flex items-center gap-6">
      <label class="search">
        <Search size={18} /><input
          aria-label="Search films"
          placeholder="Search films..."
          bind:value={query}
        />{#if query}<button
            aria-label="Clear search"
            onclick={() => (query = "")}
          >
            <X size={15} />
          </button>{/if}
      </label>
      <div class="drop">
        <button
          class="flex items-center gap-2"
          aria-label="Change country"
          onclick={() => toggle("country")}
        >
          <span class="flag">{flag(data.country)}</span><span class="wide">
            {countryName.of(data.country)}
          </span><ChevronDown size={15} />
        </button>
        {#if menu === "country"}<div class="menu right-0">
            {#each countries as c (c)}{@render option(
                flag(c) + "  " + countryName.of(c),
                c === data.country,
                () => region(c),
              )}{/each}
          </div>{/if}
      </div>
      <button
        class="auth"
        onclick={() => {
          adding = false;
          show(data.email ? "Account" : "Sign in");
        }}
      >
        {#if data.email}<UserRound size={17} />Account{:else}Sign in{/if}
      </button>
    </div>
  </div>
</header>
<main class="wrap">
  <div class="flex items-center justify-between gap-3">
    <div class="drop min-w-0">
      <button class="heading" onclick={() => toggle("lists")}>
        <h1>{data.selected.name}</h1>
        <ChevronDown size={25} /><span class="count">{films.length} films</span>
      </button>
      {#if menu === "lists"}<div class="menu lists">
          <small>
            Watchlists
          </small>{#each data.lists as l (l.id)}{@render option(
              l.name + (l.public ? "" : " · Private"),
              data.selected.id === l.id,
              () => choose(l.id),
            )}{/each}
        </div>{/if}
    </div>
    <button class="primary" onclick={add}><Plus size={19} /> Add list</button>
  </div>
  {#if data.selected.mine}<button
      class="manage"
      onclick={() => show("Manage list")}
    >
      {#if data.selected.public}<Globe size={14} />Public{:else}<Lock
          size={14}
        />Private{/if} · Manage list
    </button>{/if}
  <div class="toolbar">
    <div class="flex items-center gap-2">
      {#each modes as m (m)}<button
          class={["pill", { active: mode === m }]}
          onclick={() => (mode = m)}
        >
          {m}
        </button>{/each}
      <div class="drop">
        <button
          class={["pill filter", { active: provider !== "All providers" }]}
          aria-label="Filter by provider"
          onclick={() => toggle("provider")}
        >
          <SlidersHorizontal size={15} /><span>
            {provider === "All providers" ? "Providers" : provider}
          </span><ChevronDown size={14} />
        </button>
        {#if menu === "provider"}<div class="menu">
            {#each providers as p (p)}{@render option(p, p === provider, () => {
                provider = p;
                menu = "";
              })}{/each}
          </div>{/if}
      </div>
    </div>
    <div class="right-tools flex items-center">
      <div class="drop">
        <button
          class="sort"
          aria-label="Sort films"
          onclick={() => toggle("sort")}
        >
          <ArrowDownWideNarrow size={18} /><span>{sort}</span><ChevronDown
            size={14}
          />
        </button>
        {#if menu === "sort"}<div class="menu right-0">
            {#each sorts as s (s)}{@render option(s, s === sort, () => {
                sort = s;
                menu = "";
              })}{/each}
          </div>{/if}
      </div>
      <div class="views">
        <button
          class={{ chosen: !rows }}
          aria-label="Grid view"
          onclick={() => (rows = false)}
        >
          <LayoutGrid size={18} />
        </button><button
          class={{ chosen: rows }}
          aria-label="List view"
          onclick={() => (rows = true)}
        >
          <List size={20} />
        </button>
      </div>
    </div>
  </div>
  {#if progress}<p class="mb-4 text-sm text-emerald-300">{progress}</p>{/if}
  {#if data.selected.warning || (!modal && message)}<p class="notice">
      {data.selected.warning || message}
    </p>{/if}
  <section class={["movies", { rows }]}>
    {#each results as f (f.i)}
      <button
        class="movie group"
        onclick={() => {
          film = f;
          show(f.title);
        }}
      >
        <div class="poster">
          {#if f.poster}<img
              loading={f.i < 12 ? "eager" : "lazy"}
              src={f.poster}
              alt={f.title}
              class="art group-hover:scale-[1.035]"
            />{:else}<Clapperboard size={36} />{/if}
          <div class="badges">
            {#if f.o.included.length}
              {#each f.o.included
                .filter((p) => icons[p])
                .slice(0, 3) as p (p)}{@render icon(p)}{/each}
              {#if !f.o.included.some((p) => icons[p])}<span class="rental">
                  {f.o.included[0]}
                </span>{/if}
            {:else if f.o.paid.length}<span class="rental">
                {#if f.o.paid.includes("Amazon Video")}{@render icon(
                    "Amazon Video",
                  )}{/if}{f.o.rent.length ? "Rent" : "Buy"}{f.o.buy.length &&
                f.o.rent.length
                  ? " or buy"
                  : ""}
              </span>{/if}
          </div>
        </div>
        <div class="info">
          <div class="title">
            <strong title={f.title}>{f.title}</strong><span>
              {f.year || ""}
            </span>
          </div>
          {@render ratings(f)}
        </div>
        {#if rows}<span class="row-label">
            {f.o.included.slice(0, 3).join(" · ") ||
              (f.o.paid.length ? "Rent or buy" : "See details")}
          </span><ChevronRight size={18} />{/if}
      </button>
    {:else}<div class="empty">
        <p>No films match your filters.</p>
        <button class="primary" onclick={reset}>Clear filters</button>
      </div>{/each}
  </section>
  <footer>
    Availability by <a
      href="https://www.justwatch.com/"
      target="_blank"
      rel="noreferrer"
    >
      JustWatch
    </a>
    via <a href="https://www.themoviedb.org/">TMDB</a>. This product uses the
    TMDB API but is not endorsed or certified by TMDB.
  </footer>
</main>
<dialog bind:this={dialog} onclose={() => (modal = "")} aria-label={modal}>
  <div class="flex items-center justify-between gap-4 mb-5">
    <h2>{modal}</h2>
    <button aria-label="Close" onclick={close}><X size={21} /></button>
  </div>
  {#if modal === "Sign in" || modal === "Enter your code"}
    <form
      onsubmit={(e) => {
        e.preventDefault();
        signin();
      }}
    >
      {#if modal === "Sign in"}<p>
          Enter your email to sign in or create an account.
        </p>
        <input
          type="email"
          placeholder="Email address"
          aria-label="Email"
          bind:value={email}
          required
          autocomplete="email"
        />
      {:else}<p>Enter the six-digit code sent to {email}.</p>
        <input
          placeholder="6-digit code"
          aria-label="Code"
          bind:value={otp}
          pattern="[0-9]{6}"
          required
          autocomplete="one-time-code"
          inputmode="numeric"
        />
        <button type="button" class="manage" onclick={() => show("Sign in")}>
          Change email or request a new code
        </button>{/if}
      <button disabled={busy} class="primary">
        {busy ? "Please wait…" : modal === "Sign in" ? "Send code" : "Sign in"}
      </button>
    </form>
  {:else if modal === "Account"}<p>{data.email}</p>
    <button class="option" onclick={() => accountAction("sign-out")}>
      <LogOut size={17} /> Sign out
    </button>
  {:else if modal === "Manage list"}
    <p>{data.selected.name}</p>
    <button class="option" onclick={() => accountAction("share")}>
      {data.selected.public ? "Make private" : "Publish to everyone"}<Globe
        size={17}
      />
    </button>
    <button class="option text-red-300" onclick={() => show("Remove list?")}>
      Remove list<Trash2 size={17} />
    </button>
  {:else if modal === "Remove list?"}<p>
      This removes the list from Watchlist Streams only.
    </p>
    <button class="primary" onclick={() => accountAction("remove")}>
      Confirm removal
    </button>
  {:else if modal === "Add list"}
    <div class="flex gap-2 mb-4">
      {#each ["Letterboxd", "IMDb", "CSV"] as s (s)}<button
          class={["pill", { active: site === s }]}
          onclick={() => {
            site = s;
            choices = [];
            message = "";
            value = "";
            share = s !== "CSV";
            csv = "";
          }}
        >
          {s}
        </button>{/each}
    </div>
    <form
      onsubmit={(e) => {
        e.preventDefault();
        site === "CSV" ? save("") : find();
      }}
    >
      {#if site === "CSV"}<p>Choose an exported Letterboxd or IMDb list.</p>
        <input
          aria-label="CSV file"
          type="file"
          accept=".csv"
          required
          onchange={async (e) => {
            const file = e.target.files[0];
            if (file) {
              filename = file.name.replace(/\.csv$/i, "");
              csv = await file.text();
            }
          }}
        />
      {:else}<input
          required
          aria-label="Profile or list"
          placeholder={site === "IMDb"
            ? "ur1234567 or public list URL"
            : "Username or public list URL"}
          bind:value
          oninput={() => (choices = [])}
        />{/if}
      <label class="flex gap-2 text-sm">
        <input type="checkbox" bind:checked={share} /> Show this list to everyone,
        including visitors
      </label>
      {#if choices.length}{#each choices as item (item.url)}<button
            class="option"
            type="button"
            disabled={busy}
            onclick={() => save(item.url)}
          >
            {item.name}<Plus size={16} />
          </button>{/each}
      {:else}<button
          class="primary"
          disabled={busy || (site === "CSV" && !csv)}
        >
          {busy ? "Working…" : site === "CSV" ? "Import CSV" : "Find lists"}
        </button>{/if}
    </form>
  {:else if film && modal === film.title}
    <div class="flex gap-5 items-center mb-5">
      {#if film.poster}<img
          class="w-24 rounded-md"
          src={film.poster}
          alt=""
        />{/if}
      <div>
        <p>{film.year} · {countryName.of(data.country)}</p>
        {@render ratings(film)}
        <div class="flex gap-3 mt-4 text-sm text-emerald-300">
          {#if film.slug}<a
              href={"https://letterboxd.com/film/" + film.slug + "/"}
            >
              Letterboxd ↗
            </a>{/if}{#if film.imdb}<a
              href={"https://www.imdb.com/title/" + film.imdb + "/"}
            >
              IMDb ↗
            </a>{/if}
        </div>
      </div>
    </div>
    {#each [["Included with subscription", film.o.stream], ["Free or ad-supported", film.o.free], ["Rent", film.o.rent], ["Buy", film.o.buy]] as group (group[0])}
      {#if group[1].length}<h3>{group[0]}</h3>
        <div class="flex gap-2 flex-wrap">
          {#each group[1] as p (p)}<a
              class="service"
              href={`https://www.themoviedb.org${new URL(film.o.link).pathname}${new URL(film.o.link).search}`}
              target="_blank"
              rel="noreferrer"
            >
              {@render icon(p)}{p}<ArrowUpRight size={13} />
            </a>{/each}
        </div>{/if}
    {/each}
    {#if !film.o.primary.length}<p>
        {film.regions
          ? "No offers listed in this region."
          : "Availability has not been checked yet."}
      </p>{/if}
    <a
      class="option mt-5"
      href={"https://www.primevideo.com/search?phrase=" +
        encodeURIComponent(film.title)}
      target="_blank"
      rel="noreferrer"
    >
      Search Prime Video<ArrowUpRight size={16} />
    </a>
    <small>Availability by JustWatch via TMDB</small>
  {/if}
  {#if message}<p class="notice" role="alert">{message}</p>{/if}
</dialog>
