<script>
  import { Button } from "@ui-sdk/svelte/button";
  import { Checkbox, CheckboxIndicator } from "@ui-sdk/svelte/checkbox";
  import { Input, InputClear, InputGroup } from "@ui-sdk/svelte/input";
  import { Check, Search, X } from "@lucide/svelte";
  import { providerName } from "#lib/shared.js";
  import icons from "#lib/icons.json";

  let {
    country,
    saved = null,
    draft = $bindable([]),
    extraProviders = [],
    active = true,
    layout = "list",
    initialLimit = 25,
  } = $props();

  let catalogue = $state([]);
  let providerQuery = $state("");
  let limit = $state(25);
  let catalogueStatus = $state("");

  let choicesForCountry = $derived.by(() => {
    const all = new Set([
      ...Object.keys(icons),
      ...extraProviders,
      ...catalogue.map(providerName),
    ]);
    const popular = Object.keys(icons).slice(0, 8);
    return [
      ...new Set([
        ...(saved ?? []),
        ...popular,
        ...Array.from(all).sort((a, b) => a.localeCompare(b)),
      ]),
    ];
  });

  let matches = $derived(
    choicesForCountry.filter((name) =>
      name.toLowerCase().includes(providerQuery.trim().toLowerCase()),
    ),
  );

  async function loadCatalogue(targetCountry) {
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "catalogue", country: targetCountry }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok)
      throw Error(out.message || "Something went wrong. Please try again.");
    return out;
  }

  $effect(() => {
    if (!active) return;
    providerQuery = "";
    limit = initialLimit;
  });

  $effect(() => {
    if (!active) return;
    const currentCountry = country;
    catalogue = [];
    catalogueStatus = "Loading regional providers…";
    let alive = true;
    loadCatalogue(currentCountry)
      .then((items) => {
        if (!alive) return;
        catalogue = items;
        catalogueStatus = "";
      })
      .catch(() => {
        if (!alive) return;
        catalogueStatus =
          "Regional directory unavailable. Showing popular and listed providers.";
      });
    return () => {
      alive = false;
    };
  });

  function toggleProvider(name, checked) {
    draft = checked ? [...draft, name] : draft.filter((n) => n !== name);
  }
</script>

{#snippet icon(n)}
  {#if icons[n]}<img
      class="provider"
      src={"/providers/" + icons[n] + ".jpg"}
      alt={n}
      title={n}
    />
  {:else}<span class="provider generic" title={n}>{n.slice(0, 2)}</span>{/if}
{/snippet}

<InputGroup class="provider-search mt-4">
  <Search size={16} />
  <Input
    aria-label="Search providers"
    placeholder="Search streaming services"
    bind:value={providerQuery}
    onValueChange={() => (limit = initialLimit)}
  />
  <InputClear aria-label="Clear provider search">
    <X size={15} />
  </InputClear>
</InputGroup>

<div class="provider-status">
  <div class="provider-status-left">
    <span class={["provider-count", { selected: draft.length > 0 }]}>
      {draft.length ? draft.length + " selected" : "All providers"}
    </span>
    {#if layout === "grid" && draft.length > 0}
      <div class="provider-selected-icons" aria-hidden="true">
        {#each draft.slice(0, 6) as picked (picked)}
          {@render icon(picked)}
        {/each}
        {#if draft.length > 6}
          <span class="provider-more-badge">+{draft.length - 6}</span>
        {/if}
      </div>
    {/if}
  </div>
  <Button
    type="button"
    class="text-emerald-300 disabled:opacity-40"
    disabled={!draft.length}
    onclick={() => (draft = [])}
  >
    Clear selection
  </Button>
</div>

<div class={[layout === "grid" ? "provider-grid" : "provider-list"]}>
  {#each matches.slice(0, limit) as name (name)}
    {#if layout === "grid"}
      <label class="provider-tile">
        <span class="provider-tile-icon" aria-hidden="true">
          {@render icon(name)}
        </span>
        <span class="provider-tile-name">{name}</span>
        <Checkbox
          class="share provider-tile-check"
          aria-label={name}
          checked={draft.includes(name)}
          onCheckedChange={(checked) => toggleProvider(name, checked === true)}
        >
          <CheckboxIndicator><Check size={14} /></CheckboxIndicator>
        </Checkbox>
      </label>
    {:else}
      <label>
        <Checkbox
          class="share"
          aria-label={name}
          checked={draft.includes(name)}
          onCheckedChange={(checked) => toggleProvider(name, checked === true)}
        >
          <CheckboxIndicator><Check size={14} /></CheckboxIndicator>
        </Checkbox>
        <span aria-hidden="true">{@render icon(name)}</span>{name}
      </label>
    {/if}
  {:else}
    <p class="provider-empty">No matching providers.</p>
  {/each}
  {#if matches.length > limit}
    <Button
      type="button"
      class={[layout === "grid" ? "option provider-load-more" : "option"]}
      onclick={() => (limit += 40)}
    >
      Show more providers
    </Button>
  {/if}
</div>

{#if catalogueStatus}<p class="provider-catalogue-status">{catalogueStatus}</p>{/if}
