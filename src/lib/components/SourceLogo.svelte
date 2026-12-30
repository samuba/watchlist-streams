<script>
  let { origin, size = "sm" } = $props();
</script>

{#if origin === "letterboxd"}
  <span
    class={["source-logo dots", size === "heading" && "source-logo-heading"]}
    title="Letterboxd"
    aria-hidden="true"
  >
    <i></i><i></i><i></i>
  </span>
{:else if origin === "imdb"}
  <span
    class={["source-logo imdb", size === "heading" && "source-logo-heading"]}
    title="IMDb"
    aria-hidden="true"
  >
    IMDb
  </span>
{:else if origin === "tmdb"}
  <span
    class={["source-logo tmdb", size === "heading" && "source-logo-heading"]}
    title="TMDB"
    aria-hidden="true"
  >
    TMDB
  </span>
{/if}
