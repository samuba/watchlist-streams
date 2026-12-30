<script>
  import FilmCredits from "#lib/components/FilmCredits.svelte";
  import {
    AlertDialog,
    AlertDialogClose,
    AlertDialogContent,
    AlertDialogTitle,
    AlertDialogTrigger,
    AlertDialogDescription,
  } from "@ui-sdk/svelte/alert-dialog";
  import {
    Collapsible,
    CollapsiblePanel,
    CollapsibleTrigger,
  } from "@ui-sdk/svelte/collapsible";
  import { Button } from "@ui-sdk/svelte/button";
  import {
    Select,
    SelectTrigger,
    SelectContent,
    SelectItem,
    SelectItemIndicator,
  } from "@ui-sdk/svelte/select";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogTitle,
    DialogTrigger,
  } from "@ui-sdk/svelte/dialog";
  import { Input, InputClear, InputGroup } from "@ui-sdk/svelte/input";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import {
    OTPInput,
    OTPInputGroup,
    OTPInputSlot,
  } from "@ui-sdk/svelte/otp-input";
  import {
    SegmentedControl,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";
  import {
    Progress,
    ProgressLabel,
    ProgressTrack,
    ProgressIndicator,
  } from "@ui-sdk/svelte/progress";

  import "../style.css";
  import { resolve } from "$app/paths";
  import { goto, refreshAll } from "$app/navigation";
  import { page } from "$app/state";
  import { onMount, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { fetchFilms } from "#lib/pages.js";
  import {
    ArrowLeft,
    ChevronDown,
    Search,
    Play,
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
    Globe,
    Lock,
    ChevronRight,
    Download,
  } from "@lucide/svelte";
  import { countries, countryName, flag, listLabel, offers } from "#lib/shared.js";
  import { filmList, modes, sorts } from "#lib/film-list.js";
  import { normalizeSearch, searchIndex } from "#lib/search.js";
  import { createPosterLoader } from "#lib/poster-loader.js";
  import icons from "#lib/icons.json";
  import SourceLogo from "#lib/components/SourceLogo.svelte";
  import ProviderDialog from "#lib/components/ProviderDialog.svelte";
  import AddListForm from "#lib/components/AddListForm.svelte";
  import PosterImage from "#lib/components/PosterImage.svelte";
  let { data } = $props();
  let query = $state(""),
    mode = $state("Streaming"),
    provider = $state("All providers"),
    sort = $state("List order"),
    view = $state("grid");
  let rows = $derived(view === "list");
  const mobile = new MediaQuery("(max-width: 760px)");
  const columnOptions = ["1", "2", "3", "4", "5"].map((value) => ({
    value,
    label: value + " per row",
  }));
  const mobileOptions = columnOptions.slice(0, 4);
  let posterCounts = $state({ mobile: "3", desktop: "4" });
  let screenSize = $derived(mobile.current ? "mobile" : "desktop");
  let columnChoices = $derived(mobile.current ? mobileOptions : columnOptions);

  const posterLoader = createPosterLoader();

  onMount(() => {
    try {
      const saved = JSON.parse(localStorage.getItem("posterCounts"));
      if (mobileOptions.some((option) => option.value === saved?.mobile))
        posterCounts.mobile = saved.mobile;
      if (columnOptions.some((option) => option.value === saved?.desktop))
        posterCounts.desktop = saved.desktop;
    } catch {
      // Keep the defaults if browser storage is blocked or malformed.
    }
    return () => posterLoader.destroy();
  });

  function selectColumns(value) {
    posterCounts[screenSize] = value;
    try {
      localStorage.setItem("posterCounts", JSON.stringify(posterCounts));
    } catch {
      // The selection still works for this page.
    }
  }

  let dialogOpen = $state(false),
    modal = $state(""),
    film = $state(null),
    message = $state(""),
    busy = $state(false);
  let adding = false;
  let email = $state(""),
    otp = $state("");
  let selectedId = $state(untrack(() => data.selected?.id ?? null));
  $effect(() => {
    selectedId = data.selected?.id ?? null;
  });
  let selected = $derived(
    data.lists.find((l) => l.id === selectedId) ?? data.selected ?? null,
  );
  let records = $state.raw([]);
  let loadingFilms = $state(untrack(() => Boolean(data.selected?.count)));
  let loadError = $state("");
  let loadTrigger = $state(0);
  $effect(() => {
    const id = selected?.id;
    const country = data.country;
    loadTrigger;
    if (!id) {
      records = [];
      loadingFilms = false;
      loadError = "";
      return;
    }
    const count = untrack(() => selected?.count ?? 0);
    records = [];
    loadError = "";
    if (!count) {
      loadingFilms = false;
      return;
    }
    loadingFilms = true;
    const controller = new AbortController();
    fetchFilms(
      async (offset) => {
        const params = new URLSearchParams({
          id,
          country,
          offset: String(offset),
        });
        const response = await fetch("/api/films?" + params, {
          signal: controller.signal,
        });
        if (!response.ok)
          throw Error(
            "Could not load this list. Please reload to try again.",
          );
        return response.json();
      },
      count,
      {
        signal: controller.signal,
        onBatch(next) {
          if (!controller.signal.aborted) records = next;
        },
      },
    )
      .then((all) => {
        if (controller.signal.aborted) return;
        records = all;
        loadingFilms = false;
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        loadError =
          e?.message ||
          "Could not load this list. Please reload to try again.";
        loadingFilms = false;
      });
    return () => controller.abort();
  });
  let saved = $derived(data.providers);
  let selectedProviders = $derived(saved ? new Set(saved) : null);
  let providersOpen = $state(false);
  let providerFilterOpen = $state(false);
  let extraProviders = $derived(
    records.flatMap((f) => {
      const o = offers(f, data.country);
      return [...o.included, ...o.paid];
    }),
  );
  let films = $derived(
    records.map((f, i) => ({
      ...f,
      i,
      o: offers(f, data.country, selectedProviders),
      search: searchIndex(f),
    })),
  );
  let providers = $derived([
    "All providers",
    ...Array.from(
      new Set(films.flatMap((f) => [...f.o.included, ...f.o.paid])),
    ).sort(),
  ]);
  let searchTerm = $derived(normalizeSearch(query));
  let matchingFilms = $derived(
    searchTerm ? films.filter((f) => f.search.includes(searchTerm)) : films,
  );
  let results = $derived(filmList(matchingFilms, mode, provider, sort));
  let totalCount = $derived(
    loadingFilms ? (selected?.count ?? 0) : films.length,
  );
  let showSkeletons = $derived(loadingFilms && results.length === 0);
  let skeletonCount = $derived(
    showSkeletons ? Math.min(selected?.count ?? 0, 16) : 0,
  );
  function runtimeLabel(minutes) {
    if (!minutes) return "";
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return [hours && hours + "h", rest && rest + "m"].filter(Boolean).join(" ");
  }
  function reset() {
    query = "";
    mode = "Streaming";
    provider = "All providers";
    sort = sorts[0];
  }
  function show(m) {
    message = "";
    modal = m;
    dialogOpen = true;
  }
  function close() {
    dialogOpen = false;
  }
  function add() {
    adding = true;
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
    if (!id || id === selected?.id) return;
    selectedId = id;
    reset();
    return goto(resolve("/?list=" + id));
  }
  function region(c) {
    return run(async () => {
      await post({ action: "country", country: c });
      reset();
      await refreshAll();
    });
  }
  function signin() {
    return run(async () => {
      if (modal === "Sign in") {
        await post(
          { email, type: "sign-in" },
          "/api/auth/email-otp/send-verification-otp",
        );
        otp = "";
        show("Enter your code");
      } else {
        const out = await post({ email, otp }, "/api/auth/sign-in/email-otp");
        if (out.onboarding) {
          adding = false;
          close();
          await goto(resolve("/onboarding"), { refreshAll: true });
          return;
        }
        await refreshAll();
        close();
        if (adding) add();
      }
    });
  }
  let progress = $state(null);
  let backgroundImport = $state(null);
  let pollTrigger = $state(0);
  let loadedCount = $derived(records.filter((f) => f.updated).length);
  let missingCount = $derived(records.length - loadedCount);
  let plotOpen = $state(false);
  let plotLong = $state(false);
  function expandablePlot(node) {
    const observer = new ResizeObserver(() => {
      if (!plotOpen) plotLong = node.scrollHeight > node.clientHeight + 1;
    });
    observer.observe(node);
    function expand() {
      if (plotLong) plotOpen = true;
    }
    node.addEventListener("click", expand);
    return () => {
      observer.disconnect();
      node.removeEventListener("click", expand);
    };
  }
  let notesEl = $state();
  let notesOpen = $state(false);
  let notesLong = $state(false);
  let installPrompt = $state(null);
  $effect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    if (
      window.matchMedia("(display-mode: standalone)").matches ||
      ("standalone" in navigator && navigator.standalone)
    ) {
      installPrompt = null;
      return;
    }
    if (window.__installPrompt) {
      installPrompt = window.__installPrompt;
    }
    function onBeforeInstallPrompt(event) {
      event.preventDefault();
      window.__installPrompt = event;
      installPrompt = event;
    }
    function onAppInstalled() {
      window.__installPrompt = null;
      installPrompt = null;
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  });
  async function installApp() {
    const prompt = installPrompt;
    if (!prompt) return;
    try {
      await prompt.prompt();
      await prompt.userChoice;
    } finally {
      if (window.__installPrompt === prompt) window.__installPrompt = null;
      if (installPrompt === prompt) installPrompt = null;
    }
  }
  $effect(() => {
    selected?.id;
    notesOpen = false;
  });
  $effect(() => {
    const el = notesEl;
    const open = notesOpen;
    selected?.description;
    if (!el) {
      notesLong = false;
      return;
    }
    const update = () => {
      notesLong = open || el.scrollHeight - el.clientHeight > 1;
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  });
  async function reloadRecords(id, country, count) {
    const next = await fetchFilms(async (offset) => {
      const params = new URLSearchParams({
        id,
        country,
        offset: String(offset),
      });
      const response = await fetch("/api/films?" + params);
      if (!response.ok) throw Error("Could not refresh list.");
      return response.json();
    }, count);
    if (selected?.id === id && data.country === country) records = next;
  }
  $effect(() => {
    const id = selected?.id;
    const country = data.country;
    pollTrigger;
    if (!id || loadingFilms) {
      backgroundImport = null;
      return;
    }
    const hasMissing = untrack(
      () =>
        records.some((f) => !f.updated) ||
        Boolean(backgroundImport?.active),
    );
    if (!hasMissing) {
      backgroundImport = null;
      return;
    }
    let cancelled = false;
    let timer;
    let lastLoaded = untrack(() => records.filter((f) => f.updated).length);
    async function poll() {
      try {
        const res = await fetch(
          "/api/films?" + new URLSearchParams({ id, status: "1" }),
        );
        if (!res.ok || cancelled) return;
        const status = await res.json();
        if (cancelled) return;
        backgroundImport = status.active ? status : null;
        if (status.loaded > lastLoaded) {
          lastLoaded = status.loaded;
          await reloadRecords(id, country, status.total).catch(() => {});
        }
        if (status.active && !cancelled) timer = setTimeout(poll, 3000);
      } catch {
        if (!cancelled) backgroundImport = null;
      }
    }
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });
  async function fill(id, count) {
    const country = data.country;
    let incomplete = false;
    try {
      for (let offset = 0; offset < count; offset++) {
        if (selected?.id !== id || data.country !== country) break;
        if (records[offset]?.updated) continue;
        progress = { offset, count };
        const item = await post({ action: "fill", id, offset, country });
        if (selected?.id !== id || data.country !== country) break;
        if (item.updated) records = records.with(offset, item);
        else incomplete = true;
      }
    } catch {
      incomplete = true;
    } finally {
      progress = null;
      if (incomplete)
        message = "Remaining films will be checked on the next daily refresh.";
    }
  }
  function resumeImport() {
    const id = selected?.id;
    const count = records.length;
    if (!id) return;
    return run(async () => {
      const out = await post({ action: "resume", id });
      if (out.background) {
        backgroundImport = { active: true, loaded: loadedCount, total: count };
        pollTrigger += 1;
      } else {
        void fill(id, count);
      }
    });
  }
  let handledImportId = "";
  $effect(() => {
    const imported = page.state?.importedList;
    if (
      !imported ||
      imported.id !== selected?.id ||
      handledImportId === imported.id
    )
      return;
    handledImportId = imported.id;
    if (imported.background) {
      backgroundImport = { active: true, loaded: 0, total: imported.count };
      pollTrigger += 1;
    } else {
      void fill(imported.id, imported.count);
    }
  });
  async function handleImported(out) {
    close();
    reset();
    await goto(resolve("/?list=" + out.id), { refreshAll: true });
    if (out.background) {
      backgroundImport = { active: true, loaded: 0, total: out.count };
      pollTrigger += 1;
    } else {
      void fill(out.id, out.count);
    }
  }
  function accountAction(action) {
    return run(async () => {
      await post({ action, id: selected.id });
      close();
      reset();
      await goto(resolve("/" + (action === "share" ? location.search : "")), {
        refreshAll: true,
      });
    });
  }
  let canRemoveFilms = $derived(
    Boolean(selected?.mine && !selected?.source),
  );
  function removeFilmFromList() {
    const current = film;
    if (!current || !selected) return;
    return run(async () => {
      await post({
        action: "remove-film",
        id: selected.id,
        index: current.i,
        slug: current.slug,
        imdb: current.imdb,
        title: current.title,
        year: current.year,
      });
      records = records.filter((_, index) => index !== current.i);
      close();
      await refreshAll();
    });
  }
</script>

<svelte:head>
  <title>Watchlist Streams</title><meta
    name="description"
    content="Browse movie lists and find where to stream, rent or buy each film in your country."
  />
</svelte:head>
{#snippet options(items, align)}
  <SelectContent class="menu" {align} sideOffset={9} collisionPadding={10}>
    {#each items as item (item.value ?? item)}
      <SelectItem
        class="option"
        value={item.value ?? item}
        label={item.label ?? item}
      >
        <span>{item.label ?? item}</span><SelectItemIndicator>
          <Check size={16} />
        </SelectItemIndicator>
      </SelectItem>
    {/each}
  </SelectContent>
{/snippet}
{#snippet posterRank(rank)}
  {#if rank}
    <span class="poster-rank" aria-hidden="true">{rank}</span>
  {/if}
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
{#snippet ratings(f, linked = false)}
  {#snippet letterboxdScore()}
    <span class="dots" title="Letterboxd"><i></i><i></i><i></i></span>
    {f.lb ? Number(f.lb).toFixed(1) : "–"}
  {/snippet}
  {#snippet imdbScore()}
    <span class="imdb">IMDb</span>
    {f.rating ? Number(f.rating).toFixed(1) : "–"}
  {/snippet}
  {#snippet rottenScore(value, label, icon)}
    <a
      class="rotten"
      title={label}
      href={"https://www.rottentomatoes.com/" +
        (f.rt?.slug
          ? "m/" + f.rt.slug
          : "search?search=" + encodeURIComponent(f.title))}
      target="_blank"
      rel="noreferrer"
    >
      <span class="sr-only">{label} </span>
      <span aria-hidden="true">{icon}</span>
      {value == null ? "–" : value + "%"}
    </a>
  {/snippet}
  <div class="ratings">
    {#if linked && f.slug}
      <a
        href={"https://letterboxd.com/film/" + f.slug + "/"}
        target="_blank"
        rel="noreferrer"
      >
        <span class="sr-only">
          Letterboxd rating
        </span>{@render letterboxdScore()}
      </a>
    {:else}
      <span class="score">{@render letterboxdScore()}</span>
    {/if}
    {#if linked && f.imdb}
      <a
        href={"https://www.imdb.com/title/" + f.imdb + "/"}
        target="_blank"
        rel="noreferrer"
      >
        {@render imdbScore()}
      </a>
    {:else}
      <span class="score">{@render imdbScore()}</span>
    {/if}
    {@render rottenScore(f.rt?.critics, "Rotten Tomatoes critics", "🍅")}
    {#if linked}{@render rottenScore(
        f.rt?.audience,
        "Rotten Tomatoes audience",
        "🍿",
      )}{/if}
  </div>
{/snippet}
<header>
  <div class="wrap flex items-center justify-between gap-5">
    <a href={resolve("/")} class="brand flex items-center">
      <img src="/mark.svg" alt="" />Watchlist<span>Streams</span>
    </a>
    <div class="tools flex items-center gap-6">
      {#if selected}
        <InputGroup class="search">
          <Search size={18} /><Input
            aria-label="Search films"
            placeholder="Title, director or cast"
            bind:value={query}
          /><InputClear aria-label="Clear search"><X size={15} /></InputClear>
        </InputGroup>
      {/if}
      {#if installPrompt}
        <Button
          class="auth install-app"
          aria-label="Install app"
          title="Install app"
          onclick={installApp}
        >
          <Download size={16} aria-hidden="true" /><span class="install-label">
            Install
          </span>
        </Button>
      {/if}
      <Select value={data.country} onValueChange={region}>
        <SelectTrigger
          class="flex items-center gap-2"
          aria-label="Change country"
        >
          <span class="flag">{flag(data.country)}</span><span class="wide">
            {countryName.of(data.country)}
          </span><ChevronDown size={15} />
        </SelectTrigger>
        {@render options(
          countries.map((c) => ({ value: c, label: countryName.of(c) })),
          "end",
        )}
      </Select>
      {#if data.email}
        <a class="auth" href={resolve("/account")}>
          <UserRound size={17} />Account
        </a>
      {:else}
        <Button
          class="auth"
          onclick={() => {
            adding = false;
            show("Sign in");
          }}
        >
          Sign in
        </Button>
      {/if}
    </div>
  </div>
</header>
<main class="wrap">
  {#if !selected}
    <div class="empty">
      <h1>No lists yet</h1>
      <p>Add a watchlist to see where your films are available.</p>
      <Button class="primary" onclick={add}><Plus size={19} /> Add list</Button>
    </div>
  {:else}
    <div class="list-head">
      <Select value={selected.id} onValueChange={choose}>
        <SelectTrigger class="heading" aria-label="Watchlist">
          {#if selected.origin}
            <SourceLogo origin={selected.origin} size="heading" />
          {/if}
          <h1>{selected.name}</h1>
          <span class="heading-chevron" aria-hidden="true">
            <ChevronDown size={17} />
          </span>
        </SelectTrigger>
        {@render options(
          data.lists.map((l) => ({
            value: l.id,
            label: listLabel(l) + (l.public ? "" : " · Private"),
          })),
          "start",
        )}
      </Select>
      <div class="list-meta">
        {#if selected.sourceOwner}
          <span class="list-by">by {selected.sourceOwner}</span>
        {/if}
        <span class="count">
          {totalCount} {totalCount === 1 ? "film" : "films"}
        </span>
        {#if selected.mine}
          <Button class="manage" onclick={() => show("Manage list")}>
            {#if selected.public}<Globe size={14} />Public{:else}<Lock
                size={14}
              />Private{/if} · Manage list
          </Button>
        {/if}
      </div>
      <Button class="primary" onclick={add}><Plus size={19} /> Add list</Button>
    </div>
    {#if selected.description}
      <div class="list-about">
        <div class={["list-notes", { clamp: !notesOpen }]} bind:this={notesEl}>
          {@html selected.description}
        </div>
        {#if notesLong}
          <Collapsible bind:open={notesOpen}>
            <CollapsibleTrigger class="list-notes-trigger">
              <span>Show more</span><span>Show less</span>
            </CollapsibleTrigger>
            <CollapsiblePanel></CollapsiblePanel>
          </Collapsible>
        {/if}
      </div>
    {/if}
    <div class="toolbar">
      <div class="availability-tools">
        <SegmentedControl
          aria-label="Availability"
          class="availability"
          bind:value={mode}
        >
          {#each modes as m (m)}<SegmentedControlItem class="pill" value={m}>
              {m}
            </SegmentedControlItem>{/each}
        </SegmentedControl>
        {#if mode !== "All films"}
          <Select bind:value={provider} bind:open={providerFilterOpen}>
            <SelectTrigger
              class={["pill filter", { active: provider !== "All providers" }]}
              aria-label="Filter by provider"
            >
              <SlidersHorizontal size={15} /><span>
                {provider === "All providers" ? "Providers" : provider}
              </span><ChevronDown size={14} />
            </SelectTrigger>
            <SelectContent
              class="menu"
              align="start"
              sideOffset={9}
              collisionPadding={10}
            >
              {#if saved}
                <div class="filter-saved">
                  <span>
                    {saved.length} selected
                    {saved.length === 1 ? "provider" : "providers"}
                  </span>
                  <Button
                    class="filter-edit"
                    onclick={() => {
                      providerFilterOpen = false;
                      providersOpen = true;
                    }}
                  >
                    Edit
                  </Button>
                </div>
              {/if}
              {#each providers as item (item)}
                <SelectItem class="option" value={item} label={item}>
                  <span>{item}</span><SelectItemIndicator>
                    <Check size={16} />
                  </SelectItemIndicator>
                </SelectItem>
              {/each}
            </SelectContent>
          </Select>
        {/if}
      </div>
      <div class="right-tools flex items-center">
        <Select bind:value={sort}>
          <SelectTrigger class="sort" aria-label="Sort films">
            <ArrowDownWideNarrow size={18} /><span>{sort}</span><ChevronDown
              size={14}
            />
          </SelectTrigger>
          {@render options(sorts, "end")}
        </Select>
        {#if !rows}
          <Select value={posterCounts[screenSize]} onValueChange={selectColumns}>
            <SelectTrigger class="poster-count" aria-label="Posters per row">
              {posterCounts[screenSize]} per row <ChevronDown size={14} />
            </SelectTrigger>
            {@render options(columnChoices, "end")}
          </Select>
        {/if}
        <SegmentedControl
          class="views"
          aria-label="Film layout"
          bind:value={view}
        >
          <SegmentedControlItem value="grid" aria-label="Grid view">
            <LayoutGrid size={18} />
          </SegmentedControlItem>
          <SegmentedControlItem value="list" aria-label="List view">
            <List size={20} />
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
    </div>
    {#if backgroundImport?.active}
      <Progress
        class="mb-4 text-sm text-emerald-300"
        value={backgroundImport.loaded}
        max={backgroundImport.total}
      >
        <ProgressLabel>
          Checking availability in the background · {backgroundImport.loaded} of
          {backgroundImport.total} (you can close this tab)
        </ProgressLabel>
        <ProgressTrack class="h-1 mt-2 bg-zinc-800">
          <ProgressIndicator class="h-full bg-emerald-300" />
        </ProgressTrack>
      </Progress>
    {:else if progress}
      <Progress
        class="mb-4 text-sm text-emerald-300"
        value={progress.offset}
        max={progress.count}
      >
        <ProgressLabel>
          Checking availability · {progress.offset} of {progress.count}
        </ProgressLabel>
        <ProgressTrack class="h-1 mt-2 bg-zinc-800">
          <ProgressIndicator class="h-full bg-emerald-300" />
        </ProgressTrack>
      </Progress>
    {:else if !loadingFilms && missingCount > 0 && data.email}
      <div class="mb-4 flex flex-wrap items-center gap-3 text-sm text-zinc-300">
        <span>
          {missingCount}
          {missingCount === 1 ? "film still needs" : "films still need"}
          availability data.
        </span>
        <Button
          class="text-emerald-300 underline underline-offset-4"
          disabled={busy}
          onclick={resumeImport}
        >
          Check remaining films
        </Button>
      </div>
    {/if}
    {#if selected.warning || (!modal && (loadError || message))}<p class="notice">
        {selected.warning || loadError || message}
      </p>{/if}
    <section
      class={["movies", { rows, "single-mobile-column": posterCounts.mobile === "1" }]}
      aria-busy={loadingFilms ? "true" : undefined}
      style:--mobile-columns={posterCounts.mobile}
      style:--desktop-columns={posterCounts.desktop}
    >
      {#if showSkeletons}
        <span class="sr-only" role="status">Loading films…</span>
        {#each Array.from({ length: skeletonCount }, (_, i) => i) as slot (slot)}
          <div class="movie-skeleton" aria-hidden="true">
            <div class="poster skeleton-block"></div>
            <div class="info">
              <div class="title">
                <span class="skeleton-line skeleton-title"></span>
              </div>
              <div class="skeleton-line skeleton-ratings"></div>
            </div>
            {#if rows}<span class="skeleton-line skeleton-row-label"></span>{/if}
          </div>
        {/each}
      {:else}
        {#each results as f (f.i)}
          <div class="movie">
            <Button
              class="movie-trigger"
              aria-label={f.title +
                " " +
                (f.year || "") +
                (f.rank ? ", rank " + f.rank : "")}
              onclick={() => {
                film = f;
                show("Film details");
              }}
            />
            <div class="poster">
              <PosterImage src={f.poster} alt={f.title} loader={posterLoader} />
              {@render posterRank(f.rank)}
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
                  </span>{:else if saved}<span class="rental">
                    {f.regions ? "Unavailable" : "Unchecked"}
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
          </div>
        {:else}<div class="empty">
            {#if loadError}
              <p>{loadError}</p>
              <Button class="primary" onclick={() => (loadTrigger += 1)}>
                Try again
              </Button>
            {:else if records.length}
              <p>No films match your filters.</p>
              <Button
                class="primary"
                onclick={() => {
                  reset();
                  mode = "All films";
                }}
              >
                Clear filters
              </Button>
            {:else}
              <p>This list has no films.</p>
            {/if}
          </div>{/each}
      {/if}
    </section>
  {/if}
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
<Dialog
  bind:open={dialogOpen}
  onOpenChangeComplete={(open) => {
    if (!open && !dialogOpen) {
      modal = "";
      message = "";
      film = null;
      plotOpen = plotLong = false;
    }
  }}
>
  <DialogContent class={["popup", { "film-popup": modal === "Film details" }]}>
    {#if modal === "Film details"}
      <div class="film-close">
        <DialogClose class="desktop-close" aria-label="Close">
          <X size={21} />
        </DialogClose>
        <DialogClose class="mobile-control" aria-label="Back">
          <ArrowLeft size={20} />
        </DialogClose>
      </div>
    {:else}
      <div class="flex items-center justify-between gap-4 mb-5">
        <DialogTitle>{modal}</DialogTitle>
        <DialogClose aria-label="Close"><X size={21} /></DialogClose>
      </div>
    {/if}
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
          <Field>
            <FieldLabel class="sr-only">Email</FieldLabel><Input
              class="entry"
              type="email"
              placeholder="Email address"
              bind:value={email}
              required
              autocomplete="email"
            />
          </Field>
        {:else}<p>Enter the six-digit code sent to {email}.</p>
          <Field>
            <FieldLabel class="sr-only">Code</FieldLabel>
            <OTPInput
              maxLength={6}
              required
              pattern="digits"
              bind:value={otp}
              onValueCommit={(code) => {
                otp = code;
                signin();
              }}
            >
              <OTPInputGroup class="flex gap-2">
                {#each [0, 1, 2, 3, 4, 5] as index (index)}<OTPInputSlot
                    {index}
                    class="digit"
                  />{/each}
              </OTPInputGroup>
            </OTPInput>
          </Field>
          <Button type="button" class="manage" onclick={() => show("Sign in")}>
            Change email or request a new code
          </Button>{/if}
        <Button
          type="submit"
          data-agent-confirm="Sends a code or signs into your account"
          disabled={busy}
          class="primary"
        >
          {busy
            ? "Please wait…"
            : modal === "Sign in"
              ? "Send code"
              : "Sign in"}
        </Button>
      </form>
    {:else if modal === "Manage list" && selected}
      <p>{listLabel(selected)}</p>
      <Button
        class="option"
        data-agent-confirm="Changes who can see this list"
        onclick={() => accountAction("share")}
      >
        {selected.public ? "Make private" : "Publish to everyone"}<Globe
          size={17}
        />
      </Button>
      <AlertDialog>
        <AlertDialogTrigger class="option text-red-300">
          Remove list<Trash2 size={17} />
        </AlertDialogTrigger>
        <AlertDialogContent class="popup">
          <AlertDialogTitle>Remove list?</AlertDialogTitle>
          <AlertDialogDescription>
            This removes {listLabel(selected)} from Watchlist Streams only.
          </AlertDialogDescription>
          <div class="flex justify-end gap-3 mt-5">
            <AlertDialogClose class="pill">Cancel</AlertDialogClose>
            <AlertDialogClose
              data-agent-confirm="Removes this list"
              value="confirm"
              class="primary"
              onclick={() => accountAction("remove")}
            >
              Confirm removal
            </AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    {:else if modal === "Add list"}
      <AddListForm onImported={handleImported} />
    {:else if film && modal === "Film details"}
      {#if film.backdrop && film.backdrop !== film.poster}
        <img class="film-backdrop" alt="" src={film.backdrop}
          onerror={(event) => (event.currentTarget.hidden = true)} />
      {/if}
      <div class="film-summary">
        <div class="film-header">
          {#if film.poster}
            <Dialog>
              <DialogTrigger
                class="poster-trigger"
                aria-label={"Enlarge poster for " + film.title}
              >
                <img class="poster-glow" src={film.poster} alt="" />
                <img src={film.poster} alt="" />
                {@render posterRank(film.rank)}
              </DialogTrigger>
              <DialogContent class="poster-viewer">
                <DialogTitle class="sr-only">{film.title} poster</DialogTitle>
                <DialogClose
                  class="poster-dismiss"
                  aria-label="Close full-screen poster"
                >
                  <img
                    src={film.poster.replace(
                      "https://image.tmdb.org/t/p/w500/",
                      "https://image.tmdb.org/t/p/original/",
                    )}
                    alt={film.title + " poster"}
                    onerror={(event) => {
                      const image = event.currentTarget;
                      if (image.getAttribute("src") !== film.poster)
                        image.src = film.poster;
                    }}
                  />
                  <span><X size={22} /></span>
                </DialogClose>
              </DialogContent>
            </Dialog>
          {/if}
          <div class="film-meta">
            <DialogTitle class="film-title">{film.title}</DialogTitle>
            <p class="film-facts">
              {[
                film.year,
                runtimeLabel(film.runtime),
                film.productionCountries
                  ?.map((code) => countryName.of(code))
                  .join(", "),
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {#if film.directors?.length || film.year}
              <p class="film-director">
                <span class="byline">
                  {#if film.year}<span class="mobile-year">
                      {film.year}{film.directors?.length ? " · " : ""}
                    </span>{/if}
                  {#if film.directors?.length}{film.kind === "tv"
                      ? "Created by"
                      : "Directed by"}{/if}
                </span>
                <span class="director-names">
                  {#each film.directors ?? [] as name, index (name)}{index
                      ? ", "
                      : ""}<a
                      href={film.directorLinks?.[name] ??
                        "https://www.imdb.com/find/?s=nm&q=" +
                          encodeURIComponent(name)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {name}
                    </a>{/each}
                </span>
              </p>
            {/if}
            {#if film.genres?.length}
              <p class="film-genres">
                {#each film.genres as genre, index (genre)}
                  <span>{#if index}<span class="genre-separator">{" · "}</span>{/if}{genre}</span>
                {/each}
              </p>
            {/if}
            <div class="film-actions">
              <a
                class="film-trailer"
                aria-label="Watch trailer"
                href={film.trailer ||
                  "https://www.youtube.com/results?search_query=" +
                    encodeURIComponent(film.title + " trailer")}
                target="_blank"
                rel="noreferrer"
              >
                <Play size={13} fill="currentColor" />
                <span><span class="desktop-watch">Watch&nbsp;</span>trailer</span>
              </a>
              <span class="mobile-runtime">{runtimeLabel(film.runtime)}</span>
            </div>
          </div>
        </div>
        <div class="film-scores">
          {@render ratings(film, true)}
        </div>
        <div class="film-plot">
          {#if film.tagline}<p class="tagline">{film.tagline}</p>{/if}
          {#if film.overview}
            <p class={["synopsis", { collapsed: !plotOpen }]} {@attach expandablePlot}>
              {film.overview}
            </p>
            {#if plotLong}
              <Button
                class="plot-toggle"
                aria-expanded={plotOpen}
                onclick={() => (plotOpen = !plotOpen)}
              >
                {plotOpen ? "Show less" : "Read more"}
              </Button>
            {/if}
          {/if}
        </div>
      </div>
      <FilmCredits {film} />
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
            ? saved
              ? "No offers from your selected providers in this region."
              : "No offers listed in this region."
            : "Availability has not been checked yet."}
        </p>{/if}
      {#if !saved || selectedProviders.has("Amazon Prime Video") || selectedProviders.has("Amazon Video")}<a
          class="option mt-5"
          href={"https://www.primevideo.com/search?phrase=" +
            encodeURIComponent(film.title)}
          target="_blank"
          rel="noreferrer"
        >
          Search Prime Video<ArrowUpRight size={16} />
        </a>{/if}
      {#if canRemoveFilms}
        <AlertDialog>
          <AlertDialogTrigger
            class="option text-red-300"
            disabled={busy}
            aria-label={"Remove " + film.title + " from this list"}
          >
            Remove from list<Trash2 size={17} />
          </AlertDialogTrigger>
          <AlertDialogContent class="popup">
            <AlertDialogTitle>Remove film?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes {film.title} from {listLabel(selected)} only.
            </AlertDialogDescription>
            <div class="flex justify-end gap-3 mt-5">
              <AlertDialogClose class="pill">Cancel</AlertDialogClose>
              <AlertDialogClose
                data-agent-confirm="Removes this film from the list"
                value="confirm"
                class="primary"
                onclick={() => removeFilmFromList()}
              >
                Confirm removal
              </AlertDialogClose>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      {/if}
      <small>Availability by JustWatch via TMDB</small>
    {/if}
    {#if message && modal !== "Add list"}<p class="notice" role="alert">{message}</p>{/if}
  </DialogContent>
</Dialog>
<ProviderDialog
  bind:open={providersOpen}
  country={data.country}
  {saved}
  {extraProviders}
  onSaved={(providers) => {
    saved = providers;
    provider = "All providers";
  }}
/>
