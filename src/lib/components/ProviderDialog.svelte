<script>
  import { Button } from "@ui-sdk/svelte/button";
  import { Checkbox, CheckboxIndicator } from "@ui-sdk/svelte/checkbox";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogTitle,
  } from "@ui-sdk/svelte/dialog";
  import { Input } from "@ui-sdk/svelte/input";
  import { Check, X } from "@lucide/svelte";
  import { providerName } from "#lib/shared.js";
  import icons from "#lib/icons.json";

  let {
    open = $bindable(false),
    country,
    saved = null,
    extraProviders = [],
    onSaved,
  } = $props();

  let draft = $state([]);
  let catalogue = $state([]);
  let providerQuery = $state("");
  let limit = $state(25);
  let catalogueStatus = $state("");
  let message = $state("");
  let busy = $state(false);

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

  async function post(body) {
    const res = await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok)
      throw Error(out.message || "Something went wrong. Please try again.");
    return out;
  }

  $effect(() => {
    if (!open) return;
    draft = [...(saved ?? [])];
    providerQuery = "";
    limit = 25;
    catalogue = [];
    message = "";
    catalogueStatus = "Loading regional providers…";
    let active = true;
    post({ action: "catalogue", country })
      .then((items) => {
        if (!active) return;
        catalogue = items;
        catalogueStatus = "";
      })
      .catch(() => {
        if (!active) return;
        catalogueStatus =
          "Regional directory unavailable. Showing popular and listed providers.";
      });
    return () => {
      active = false;
    };
  });

  async function saveProviders() {
    if (busy) return;
    busy = true;
    message = "";
    try {
      const providers = draft.length ? [...draft] : null;
      await post({ action: "providers", country, providers });
      onSaved?.(providers);
      open = false;
    } catch (e) {
      message = e.message;
    } finally {
      busy = false;
    }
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

<Dialog bind:open>
  <DialogContent class="popup">
    <div class="flex items-center justify-between gap-4 mb-5">
      <DialogTitle>Streaming providers</DialogTitle>
      <DialogClose aria-label="Close"><X size={21} /></DialogClose>
    </div>
    <p>
      Choose the services you use for streaming, rentals and purchases. Leave
      all unchecked to see every provider.
    </p>
    <Input
      class="entry mt-4"
      aria-label="Search providers"
      placeholder="Search providers"
      bind:value={providerQuery}
      onValueChange={() => (limit = 25)}
    />
    <div class="flex items-center justify-between py-3 text-sm">
      <span>
        {draft.length ? draft.length + " selected" : "All providers"}
      </span>
      <Button
        class="text-emerald-300 disabled:opacity-40"
        disabled={!draft.length}
        onclick={() => (draft = [])}
      >
        Clear selection
      </Button>
    </div>
    <div class="provider-list">
      {#each matches.slice(0, limit) as name (name)}
        <label>
          <Checkbox
            class="share"
            aria-label={name}
            checked={draft.includes(name)}
            onCheckedChange={(checked) =>
              (draft = checked
                ? [...draft, name]
                : draft.filter((n) => n !== name))}
          >
            <CheckboxIndicator><Check size={14} /></CheckboxIndicator>
          </Checkbox>
          <span aria-hidden="true">{@render icon(name)}</span>{name}
        </label>
      {:else}<p class="p-3">No matching providers.</p>{/each}
      {#if matches.length > limit}<Button
          class="option"
          onclick={() => (limit += 40)}
        >
          Show more providers
        </Button>{/if}
    </div>
    {#if catalogueStatus}<p class="mt-2">{catalogueStatus}</p>{/if}
    <Button
      disabled={busy}
      class="primary mt-4 w-full justify-center"
      onclick={saveProviders}
    >
      {busy ? "Saving…" : "Save preferences"}
    </Button>
    {#if message}<p class="notice" role="alert">{message}</p>{/if}
  </DialogContent>
</Dialog>
