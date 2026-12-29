<script>
  import {
    AlertDialog,
    AlertDialogClose,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    AlertDialogTrigger,
  } from "@ui-sdk/svelte/alert-dialog";
  import { Button } from "@ui-sdk/svelte/button";
  import { Field, FieldLabel } from "@ui-sdk/svelte/field";
  import { Input } from "@ui-sdk/svelte/input";
  import {
    OTPInput,
    OTPInputGroup,
    OTPInputSlot,
  } from "@ui-sdk/svelte/otp-input";
  import {
    Select,
    SelectContent,
    SelectItem,
    SelectItemIndicator,
    SelectTrigger,
  } from "@ui-sdk/svelte/select";
  import "../../style.css";
  import { resolve } from "$app/paths";
  import { goto, refreshAll } from "$app/navigation";
  import {
    ArrowLeft,
    Check,
    ChevronDown,
    ChevronRight,
    Globe,
    Lock,
    LogOut,
    Trash2,
  } from "@lucide/svelte";
  import { countries, countryName, flag, listLabel } from "#lib/shared.js";
  import SourceLogo from "#lib/components/SourceLogo.svelte";
  import ProviderDialog from "#lib/components/ProviderDialog.svelte";

  let { data } = $props();
  let saved = $derived(data.providers);
  let lists = $derived(data.lists);
  let providersOpen = $state(false);
  let busy = $state(false);
  let busyId = $state("");
  let message = $state("");
  let email = $state("");
  let otp = $state("");
  let step = $state("email");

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

  function signin() {
    return run(async () => {
      if (step === "email") {
        await post(
          { email, type: "sign-in" },
          "/api/auth/email-otp/send-verification-otp",
        );
        otp = "";
        step = "code";
      } else {
        const out = await post({ email, otp }, "/api/auth/sign-in/email-otp");
        step = "email";
        if (out.onboarding) {
          await goto(resolve("/onboarding"), { refreshAll: true });
          return;
        }
        await refreshAll();
      }
    });
  }

  function signOut() {
    return run(async () => {
      await post({}, "/api/auth/sign-out");
      await goto(resolve("/"), { refreshAll: true });
    });
  }

  async function toggleShare(list) {
    if (busyId) return;
    busyId = list.id;
    message = "";
    try {
      await post({ action: "share", id: list.id });
      lists = lists.map((item) =>
        item.id === list.id ? { ...item, public: item.public ? 0 : 1 } : item,
      );
      await refreshAll();
    } catch (e) {
      message = e.message;
    } finally {
      busyId = "";
    }
  }

  async function removeList(list) {
    if (busyId) return;
    busyId = list.id;
    message = "";
    try {
      await post({ action: "remove", id: list.id });
      lists = lists.filter((item) => item.id !== list.id);
      await refreshAll();
    } catch (e) {
      message = e.message;
    } finally {
      busyId = "";
    }
  }
</script>

<svelte:head>
  <title>Account · Watchlist Streams</title>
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
        <SelectContent class="menu" align="end" sideOffset={9} collisionPadding={10}>
          {#each countries as c (c)}
            <SelectItem class="option" value={c} label={countryName.of(c)}>
              <span>{countryName.of(c)}</span><SelectItemIndicator>
                <Check size={16} />
              </SelectItemIndicator>
            </SelectItem>
          {/each}
        </SelectContent>
      </Select>
      <a class="auth" href={resolve("/")}>
        <ArrowLeft size={16} />Watchlists
      </a>
    </div>
  </div>
</header>

<main class="wrap account-page">
  {#if !data.email}
    <section class="account-card account-signin">
      <h1>Account</h1>
      <p class="account-sub">
        Sign in to view and manage your imported lists and streaming
        preferences.
      </p>
      <form
        onsubmit={(e) => {
          e.preventDefault();
          signin();
        }}
      >
        {#if step === "email"}
          <Field>
            <FieldLabel class="sr-only">Email</FieldLabel>
            <Input
              class="entry"
              type="email"
              placeholder="Email address"
              bind:value={email}
              required
              autocomplete="email"
            />
          </Field>
        {:else}
          <p class="account-sub">Enter the six-digit code sent to {email}.</p>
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
                {#each [0, 1, 2, 3, 4, 5] as index (index)}
                  <OTPInputSlot {index} class="digit" />
                {/each}
              </OTPInputGroup>
            </OTPInput>
          </Field>
          <Button
            type="button"
            class="manage"
            onclick={() => {
              step = "email";
              message = "";
            }}
          >
            Change email or request a new code
          </Button>
        {/if}
        <Button
          type="submit"
          data-agent-confirm="Sends a code or signs into your account"
          disabled={busy}
          class="primary"
        >
          {busy ? "Please wait…" : step === "email" ? "Send code" : "Sign in"}
        </Button>
      </form>
      {#if message}<p class="notice" role="alert">{message}</p>{/if}
    </section>
  {:else}
    <div class="account-header">
      <h1>Account</h1>
      <p class="account-email">{data.email}</p>
    </div>

    {#if message}<p class="notice" role="alert">{message}</p>{/if}

    <section class="account-section" aria-labelledby="your-lists-heading">
      <div class="account-section-head">
        <h2 id="your-lists-heading">Your lists</h2>
        <span class="count">
          {lists.length} {lists.length === 1 ? "list" : "lists"}
        </span>
      </div>
      {#if lists.length}
        <ul class="account-lists">
          {#each lists as list (list.id)}
            <li class="account-list-row">
              <div class="account-list-info">
                <a
                  class="account-list-title"
                  href={resolve("/?list=" + list.id)}
                >
                  {#if list.origin}
                    <SourceLogo origin={list.origin} size="sm" />
                  {/if}
                  <span
                    >{list.name}{#if list.sourceOwner}
                      <span class="list-by">by {list.sourceOwner}</span>{/if}</span
                  >
                </a>
                <div class="account-list-meta">
                  <span>
                    {list.count} {list.count === 1 ? "film" : "films"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span class="account-visibility">
                    {#if list.public}<Globe size={13} />Public{:else}<Lock
                        size={13}
                      />Private{/if}
                  </span>
                </div>
                {#if list.warning}
                  <p class="notice account-list-warning">{list.warning}</p>
                {/if}
              </div>
              <div class="account-list-actions">
                <Button
                  class="pill"
                  data-agent-confirm="Changes who can see this list"
                  disabled={busyId === list.id}
                  aria-label={(list.public ? "Make private: " : "Make public: ") + listLabel(list)}
                  onclick={() => toggleShare(list)}
                >
                  {#if list.public}<Lock size={14} />Make private{:else}<Globe
                      size={14}
                    />Make public{/if}
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger
                    class="pill danger"
                    disabled={busyId === list.id}
                    aria-label={"Remove " + listLabel(list)}
                  >
                    <Trash2 size={14} />Remove
                  </AlertDialogTrigger>
                  <AlertDialogContent class="popup">
                    <AlertDialogTitle>Remove list?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This removes {listLabel(list)} from Watchlist Streams only.
                    </AlertDialogDescription>
                    <div class="flex justify-end gap-3 mt-5">
                      <AlertDialogClose class="pill">Cancel</AlertDialogClose>
                      <AlertDialogClose
                        data-agent-confirm="Removes this list"
                        value="confirm"
                        class="primary"
                        onclick={() => removeList(list)}
                      >
                        Confirm removal
                      </AlertDialogClose>
                    </div>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <div class="account-card account-empty">
          <p>You haven’t imported any lists yet.</p>
          <a class="primary" href={resolve("/")}>Go to watchlists</a>
        </div>
      {/if}
    </section>

    <section class="account-section" aria-labelledby="preferences-heading">
      <div class="account-section-head">
        <h2 id="preferences-heading">Preferences</h2>
      </div>
      <div class="account-card">
        <Button
          class="option"
          onclick={() => (providersOpen = true)}
        >
          Streaming providers
          <span class="flex items-center gap-1 text-sm text-emerald-300">
            {saved ? saved.length + " selected" : "All"}
            <ChevronRight size={16} />
          </span>
        </Button>
      </div>
    </section>

    <div class="account-signout">
      <Button
        class="auth"
        data-agent-confirm="Signs out of your account"
        disabled={busy}
        onclick={signOut}
      >
        <LogOut size={16} />Sign out
      </Button>
    </div>

    <ProviderDialog
      bind:open={providersOpen}
      country={data.country}
      {saved}
      onSaved={(providers) => {
        saved = providers;
      }}
    />
  {/if}
</main>
