<script>
  import { Button } from "@ui-sdk/svelte/button";
  import {
    Select,
    SelectContent,
    SelectItem,
    SelectItemIndicator,
    SelectTrigger,
  } from "@ui-sdk/svelte/select";
  import {
    Stepper,
    StepperDescription,
    StepperIndicator,
    StepperItem,
    StepperList,
    StepperPanel,
    StepperPrevious,
    StepperSeparator,
    StepperTitle,
    StepperTrigger,
  } from "@ui-sdk/svelte/stepper";
  import "../../style.css";
  import { resolve } from "$app/paths";
  import { goto, refreshAll } from "$app/navigation";
  import { untrack } from "svelte";
  import {
    ArrowLeft,
    ArrowRight,
    Check,
    ChevronDown,
    Film,
    LogOut,
  } from "@lucide/svelte";
  import { countries, countryName, flag } from "#lib/shared.js";
  import AddListForm from "#lib/components/AddListForm.svelte";
  import ProviderPicker from "#lib/components/ProviderPicker.svelte";
  import SourceLogo from "#lib/components/SourceLogo.svelte";

  let { data } = $props();
  let saved = $derived(data.providers);
  let draft = $state(untrack(() => [...(data.providers ?? [])]));
  let step = $state("providers");
  let providersSaved = $state(false);
  let busy = $state(false);
  let importBusy = $state(false);
  let message = $state("");

  function normalizeSelection(list) {
    return list?.length ? [...new Set(list)].sort() : null;
  }

  function sameSelection(a, b) {
    const left = normalizeSelection(a);
    const right = normalizeSelection(b);
    if (!left && !right) return true;
    if (!left || !right || left.length !== right.length) return false;
    return left.every((item, i) => item === right[i]);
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

  function region(c) {
    return run(async () => {
      await post({ action: "country", country: c });
      await refreshAll();
    });
  }

  async function persistProviders() {
    const providers = draft.length ? [...new Set(draft)] : null;
    await post({ action: "providers", country: data.country, providers });
    saved = providers;
    providersSaved = true;
  }

  function continueToLists() {
    return run(async () => {
      await persistProviders();
      step = "list";
    });
  }

  function handleStepChange(next, details) {
    if (
      step === "providers" &&
      next === "list" &&
      details.source !== "programmatic" &&
      (!providersSaved || !sameSelection(draft, saved))
    ) {
      void persistProviders().catch((e) => {
        message = e.message;
      });
    }
  }

  async function handleImported(out) {
    await goto(resolve("/?list=" + out.id), {
      refreshAll: true,
      state: {
        importedList: {
          id: out.id,
          count: out.count,
          background: Boolean(out.background),
        },
      },
    });
  }

  function signOut() {
    return run(async () => {
      await post({}, "/api/auth/sign-out");
      await goto(resolve("/"), { refreshAll: true });
    });
  }
</script>

<svelte:head>
  <title>Get Started · Watchlist Streams</title>
</svelte:head>

<header>
  <div class="wrap flex items-center justify-between gap-5">
    <a href={resolve("/")} class="brand flex items-center">
      <img src="/mark.svg" alt="" />Watchlist<span>Streams</span>
    </a>
    <div class="tools flex items-center gap-6">
      <Select value={data.country} onValueChange={region}>
        <SelectTrigger
          class="flex items-center gap-2"
          aria-label="Change country"
        >
          <span class="flag">{flag(data.country)}</span><span class="wide">
            {countryName.of(data.country)}
          </span><ChevronDown size={15} />
        </SelectTrigger>
        <SelectContent
          class="menu"
          align="end"
          sideOffset={9}
          collisionPadding={10}
        >
          {#each countries as c (c)}
            <SelectItem class="option" value={c} label={countryName.of(c)}>
              <span>{countryName.of(c)}</span><SelectItemIndicator>
                <Check size={16} />
              </SelectItemIndicator>
            </SelectItem>
          {/each}
        </SelectContent>
      </Select>
      <Button
        class="auth"
        data-agent-confirm="Signs out of your account"
        disabled={busy || importBusy}
        onclick={signOut}
      >
        <LogOut size={16} />Sign out
      </Button>
    </div>
  </div>
</header>

<div class="wizard-stage">
  <main class="wrap wizard-page">
    <div class="wizard-hero">
      <span class="wizard-badge">
        <Film size={13} aria-hidden="true" />Welcome
      </span>
      <h1>Set up your watchlist</h1>
      <p class="wizard-subtitle">
        Pick your streaming services and import your first list to see where
        every film is streaming.
      </p>
    </div>

    <section class="wizard-card">
      <Stepper
        aria-label="Account setup"
        bind:value={step}
        onValueChange={handleStepChange}
      >
        <StepperList class="wizard-steps">
          <StepperItem
            class="wizard-step"
            value="providers"
            completed={providersSaved}
          >
            <StepperTrigger class="wizard-step-trigger">
              <StepperIndicator class="wizard-step-indicator">
                <span class="step-num">1</span>
                <Check class="step-check" size={15} aria-hidden="true" />
              </StepperIndicator>
            </StepperTrigger>
            <StepperTitle class="wizard-step-title">
              Streaming providers
            </StepperTitle>
            <StepperDescription class="wizard-step-desc">
              Choose your services
            </StepperDescription>
            <StepperSeparator class="wizard-step-sep" />
          </StepperItem>

          <StepperItem class="wizard-step" value="list">
            <StepperTrigger class="wizard-step-trigger">
              <StepperIndicator class="wizard-step-indicator">
                <span class="step-num">2</span>
                <Check class="step-check" size={15} aria-hidden="true" />
              </StepperIndicator>
            </StepperTrigger>
            <StepperTitle class="wizard-step-title">Import a list</StepperTitle>
            <StepperDescription class="wizard-step-desc">
              Add your first watchlist
            </StepperDescription>
          </StepperItem>
        </StepperList>

        <StepperPanel class="wizard-panel" value="providers" keepMounted>
          <div class="wizard-panel-head">
            <h2>Which streaming services do you use?</h2>
            <p>
              Showing providers for
              <span class="wizard-region">
                {flag(data.country)} {countryName.of(data.country)}
              </span>. Leave all unchecked to see every provider.
            </p>
          </div>

          <ProviderPicker
            country={data.country}
            {saved}
            layout="grid"
            initialLimit={36}
            bind:draft
          />

          {#if message}<p class="notice" role="alert">{message}</p>{/if}

          <div class="wizard-actions">
            <span class="wizard-footnote">
              You can change these anytime in Account.
            </span>
            <Button
              type="button"
              class="primary"
              disabled={busy}
              onclick={continueToLists}
            >
              {busy ? "Saving…" : "Continue"}<ArrowRight size={16} />
            </Button>
          </div>
        </StepperPanel>

        <StepperPanel class="wizard-panel" value="list" keepMounted>
          <div class="wizard-panel-head">
            <div class="wizard-panel-title-row">
              <h2>Import your first list</h2>
              <div class="wizard-sources" aria-hidden="true">
                <SourceLogo origin="letterboxd" size="sm" />
                <SourceLogo origin="imdb" size="sm" />
              </div>
            </div>
            <p>
              Add at least one watchlist from Letterboxd or IMDb. We’ll open it
              right away.
            </p>
          </div>

          <div class="wizard-list-form">
            <AddListForm bind:busy={importBusy} onImported={handleImported}>
              {#snippet leadingAction()}
                <StepperPrevious class="auth" disabled={importBusy}>
                  <ArrowLeft size={16} />Back
                </StepperPrevious>
              {/snippet}
            </AddListForm>
          </div>
        </StepperPanel>
      </Stepper>
    </section>
  </main>
</div>
