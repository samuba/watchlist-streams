<script>
  import { Tabs, TabsIndicator, TabsList, TabsTab, TabsPanel } from "@ui-sdk/svelte/tabs";
  import { Button } from "@ui-sdk/svelte/button";
  import { countryName } from "#lib/shared.js";

  let { film } = $props();
  const languages = new Intl.DisplayNames(["en"], { type: "language" });
  const dates = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "UTC",
  });
  const panelId = $props.id();

  let sections = $derived.by(() => {
    const releases = {};
    for (const { date, country, format, rating } of film.releases ?? []) {
      const day = dates.format(new Date(date));
      (releases[day] ??= []).push(
        [countryName.of(country), format, rating].filter(Boolean).join(" · "),
      );
    }
    const sections = {
      Cast: { "": film.cast },
      Crew: {
        [film.kind === "tv" ? "Creator" : "Director"]: film.directors,
        ...film.crew,
      },
      Details: {
        Studios: film.studios,
        Countries: film.productionCountries?.map((code) =>
          countryName.of(code),
        ),
        "Primary language": /^[a-z]{2}$/.test(film.language)
          ? [languages.of(film.language)]
          : [],
        "Spoken languages": film.languages,
        "Alternative titles": film.alternativeTitles,
      },
      Releases: releases,
    };
    return Object.entries(sections)
      .map(([name, groups]) => ({
        name,
        groups: Object.entries(groups).filter(([, values]) => values?.length),
      }))
      .filter(({ groups }) => groups.length);
  });
  let selected = $state(null);
  let current = $derived(selected ?? sections[0]?.name);
  let expanded = $state(false);
  let height = $state(0);
</script>

{#if sections.length}
  <Tabs
    class="credits"
    value={current}
    onValueChange={(value) => {
      selected = value;
      expanded = false;
    }}
  >
    <TabsList aria-label="Film information" class="credit-tabs">
      {#each sections as section (section.name)}
        <TabsTab value={section.name}>{section.name}</TabsTab>
      {/each}
      <TabsIndicator class="credit-indicator" />
    </TabsList>
    {#each sections as section (section.name)}
      <TabsPanel value={section.name}>
        {#if current === section.name}
          <div class={["credit-window", { expanded }]} id={panelId}>
            <div class="credit-content" bind:clientHeight={height}>
              {#each section.groups as [label, items] (label)}
                <div class="credit-group">
                  {#if label}<strong>{label}</strong>{/if}
                  <ul aria-label={label || section.name}>
                    {#each [...new Set(items)] as item (item)}
                      {const studio = $derived(label === "Studios")}
                      {const id = $derived(studio
                        ? film.studioIds?.[item]
                        : section.name === "Cast" || section.name === "Crew"
                          ? film.personIds?.[item]
                          : null)}
                      <li title={item}>
                        {#if Number.isSafeInteger(id) && id > 0}
                          <a
                            href={`https://www.themoviedb.org/${studio ? "company" : "person"}/${id}`}
                            target="_blank"
                            rel="noreferrer"
                          >{item}</a>
                        {:else}
                          {item}
                        {/if}
                      </li>
                    {/each}
                  </ul>
                </div>
              {/each}
            </div>
          </div>
          {#if height > 88}
            <Button
              class="credits-toggle"
              aria-controls={panelId}
              aria-expanded={expanded}
              onclick={() => (expanded = !expanded)}
            >
              {expanded ? "Show less" : "Show more"}
            </Button>
          {/if}
        {/if}
      </TabsPanel>
    {/each}
  </Tabs>
{/if}
