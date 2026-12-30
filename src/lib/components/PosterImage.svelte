<script>
  import { Clapperboard } from "@lucide/svelte";
  import { untrack } from "svelte";

  let { src, alt, loader } = $props();
  const initialLoaded = untrack(() => Boolean(src && loader.isLoaded(src)));
  let active = $state(initialLoaded);
  let loaded = $state(initialLoaded);
  let priority = $state("auto");

  function observeSlot(node) {
    const url = src;
    if (!url) {
      active = false;
      loaded = false;
      return;
    }
    if (loader.isLoaded(url)) {
      priority = "auto";
      active = true;
      loaded = true;
      return;
    }
    active = false;
    loaded = false;
    return loader.observe(node, url, (nextPriority) => {
      priority = nextPriority;
      active = true;
    });
  }

  function trackImage(img) {
    const url = src;
    if (!url) return;
    if (img.complete) {
      loaded = true;
      loader.markSettled(url);
    }
  }

  function settle() {
    loaded = true;
    loader.markSettled(src);
  }
</script>

{#if src}
  {#if active && loaded}
    <img class="poster-glow" {src} alt="" decoding="async" />
  {/if}
  <div class="poster-slot" {@attach observeSlot}>
    {#if active}
      <img
        {src}
        {alt}
        class={["art", { loaded }]}
        decoding="async"
        fetchpriority={priority}
        onload={settle}
        onerror={settle}
        {@attach trackImage}
      />
    {/if}
  </div>
{:else}
  <Clapperboard size={36} />
{/if}
