<script>
  import { Button } from "@ui-sdk/svelte/button";
  import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogTitle,
  } from "@ui-sdk/svelte/dialog";
  import { X } from "@lucide/svelte";
  import ProviderPicker from "#lib/components/ProviderPicker.svelte";

  let {
    open = $bindable(false),
    country,
    saved = null,
    extraProviders = [],
    onSaved,
  } = $props();

  let draft = $state([]);
  let message = $state("");
  let busy = $state(false);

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
    message = "";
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
    <ProviderPicker
      {country}
      {saved}
      {extraProviders}
      active={open}
      bind:draft
    />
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
