<script>
  import { Button } from "@ui-sdk/svelte/button";
  import { Checkbox, CheckboxIndicator } from "@ui-sdk/svelte/checkbox";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import {
    FileInput,
    FileInputDropzone,
    FileInputTrigger,
  } from "@ui-sdk/svelte/file-input";
  import { Input } from "@ui-sdk/svelte/input";
  import {
    SegmentedControl,
    SegmentedControlItem,
  } from "@ui-sdk/svelte/segmented-control";
  import { Check } from "@lucide/svelte";

  let {
    onImported,
    leadingAction = null,
    busy = $bindable(false),
    message = $bindable(""),
  } = $props();

  let sourceType = $state("URL");
  let value = $state("");
  let csv = $state.raw(null);
  let filename = $state("");
  let share = $state(true);

  function changeSource(next) {
    if (!next) return;
    sourceType = next;
    message = "";
    share = next === "URL";
    csv = null;
    filename = "";
  }

  async function readCSV(files) {
    csv = null;
    message = "";
    const file = files[0];
    if (!file) return;
    filename = file.name.replace(/\.csv$/i, "");
    try {
      const { csvItems } = await import("#lib/csv.js");
      csv = csvItems(await file.text());
    } catch (error) {
      message = error.message || "Unable to read this file.";
    }
  }

  async function save() {
    if (busy) return;
    busy = true;
    message = "";
    try {
      const res = await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          sourceType === "CSV"
            ? { items: csv, name: filename, share }
            : { value: value.trim(), share },
        ),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok)
        throw Error(out.message || "Something went wrong. Please try again.");
      await onImported?.(out);
    } catch (error) {
      message = error.message;
    } finally {
      busy = false;
    }
  }
</script>

<SegmentedControl
  class="flex gap-2 mb-4"
  aria-label="List source"
  value={sourceType}
  disabled={busy}
  onValueChange={changeSource}
>
  {#each ["URL", "CSV"] as s (s)}<SegmentedControlItem class="pill" value={s}>
      {s}
    </SegmentedControlItem>{/each}
</SegmentedControl>

<form
  onsubmit={(e) => {
    e.preventDefault();
    save();
  }}
>
  {#if sourceType === "CSV"}
    <p class="form-hint">
      Choose a Letterboxd or IMDb CSV export. Only the list name and film
      details are sent to Watchlist Streams.
    </p>
    <FileInput
      aria-label="CSV file"
      accept=".csv"
      required
      onValueChange={readCSV}
      onReject={() => (message = "Choose a .csv file.")}
    >
      {#snippet children(state)}
        <FileInputDropzone class="upload">
          <FileInputTrigger class="pill">Choose CSV</FileInputTrigger>
          <span>{state.value[0]?.name ?? "or drop a file here"}</span>
        </FileInputDropzone>
      {/snippet}
    </FileInput>
  {:else}
    <p class="form-hint">
      Paste a link to a public Letterboxd, TMDB, or IMDb list or watchlist,
      including Letterboxd short links.
    </p>
    <Field>
      <FieldLabel class="sr-only">List URL</FieldLabel>
      <Input
        class="entry"
        required
        type="url"
        placeholder="https://…"
        autocomplete="url"
        bind:value
      />
    </Field>
  {/if}
  <label class="flex items-center gap-2 text-sm">
    <Checkbox class="share" bind:checked={share}>
      <CheckboxIndicator><Check size={14} /></CheckboxIndicator>
    </Checkbox> Show this list to everyone, including visitors
  </label>
  {#if leadingAction}
    <div class="wizard-actions">
      {@render leadingAction()}
      <Button
        class="primary"
        type="submit"
        data-agent-confirm="Imports this list"
        disabled={busy || (sourceType === "CSV" ? !csv : !value.trim())}
      >
        {busy
          ? "Importing…"
          : sourceType === "CSV"
            ? "Import CSV"
            : "Import list"}
      </Button>
    </div>
  {:else}
    <Button
      class="primary"
      type="submit"
      data-agent-confirm="Imports this list"
      disabled={busy || (sourceType === "CSV" ? !csv : !value.trim())}
    >
      {busy
        ? "Importing…"
        : sourceType === "CSV"
          ? "Import CSV"
          : "Import list"}
    </Button>
  {/if}
</form>

{#if message}<p class="notice" role="alert">{message}</p>{/if}
