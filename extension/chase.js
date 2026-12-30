// Talks to Chase with the same two requests its own offers page makes:
//   list offers for a card  (secure.chase.com)
//   add one offer to a card (reco.chase.com, a CLICK event)
// Everything runs on the signed-in page's session. Nothing is stored or sent anywhere else.
globalThis.AutoChase = (() => {
  const LIST_URL =
    "https://secure.chase.com/svc/gw/mkt/secure/gateway/ccb/marketing/offer-management/digital-customer-targeted-offers/v3/customer-offers?" +
    new URLSearchParams({
      "offer-count": "",
      offerStatusNameList: "NEW,ACTIVATED,SERVED",
      "source-application-system-name": "CHASE_WEB",
      "source-request-component-name": "OFFERS_HUB_V2",
      "is-include-summary": "true",
    });
  const ADD_URL =
    "https://reco.chase.com/events/recoengine/public/recommendation/ccb/sales-relationship/crm/personalization-recommendation-interactions/v2/customer-interaction?";

  const ART_HOST = "https://asset.chase.com";

  const CONCURRENCY = 60; // one real add took 212 ms; at that pace 500 take about 2 seconds
  const TIMEOUT_MS = 20000;
  const SETTLE_MS = 600; // Chase shows a new add in the list about half a second later

  class ChaseError extends Error {
    constructor(kind, message) {
      super(message);
      this.kind = kind; // "signed-out" | "blocked" | "failed"
    }
  }

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function withTimeout(signal) {
    const t = AbortSignal.timeout(TIMEOUT_MS);
    if (!signal) return t;
    const c = new AbortController();
    const stop = () => c.abort();
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    t.addEventListener("abort", stop, { once: true });
    return c.signal;
  }

  async function fetchList(accountId, profileId) {
    const headers = {
      Accept: "application/json",
      "x-jpmc-client-request-id": crypto.randomUUID(),
      "x-jpmc-csrf-token": "NONE",
      "x-jpmc-channel": "id=C30",
      "channel-type": "WEB",
      "channel-identifier": "C30",
    };
    // Without path-params Chase returns the first account, plus the profile id and account list.
    if (accountId) {
      headers["path-params"] = JSON.stringify({
        enterprisePartyIdentifier: profileId,
        primaryDigitalAccountIdentifierList: [accountId],
      });
    }
    let res;
    try {
      res = await fetch(LIST_URL, { headers, signal: withTimeout() });
    } catch {
      throw new ChaseError("failed", "Chase didn't respond. Check your connection and scan again.");
    }
    if (res.status === 401 || res.status === 403) {
      throw new ChaseError("signed-out", "Chase needs you to sign in again. Reload the page, sign in, then scan again.");
    }
    if (res.status === 429) {
      throw new ChaseError("blocked", "Chase is limiting requests. Wait a few minutes, then scan again.");
    }
    if (!res.ok) throw new ChaseError("failed", `Chase returned an error (${res.status}).`);
    try {
      return await res.json();
    } catch {
      // A sign-in or identity-check page came back instead of data.
      throw new ChaseError("signed-out", "Chase needs you to sign in again. Reload the page, sign in, then scan again.");
    }
  }

  function readOffer(o) {
    const opt = o.offerDetails?.offerOptions?.[0] ?? {};
    const type = opt.offerRewardTypeCode;
    const logo = o.offerDisplayDetails?.images?.logo?.linkUrlText;
    return {
      id: o.offerIdentifier,
      merchant: o.merchantDetails?.merchantName || "Unnamed merchant",
      headline: o.offerDisplayDetails?.offerHeaderText || "",
      // Most you can get back, in dollars. null = Chase lists no limit (or it isn't a dollar reward).
      value:
        type === "DOLLAR" ? opt.offerAmount || null
        : type === "PERCENTAGE" ? opt.maximumRewardOfferAmount || null
        : null,
      spend: opt.minimumSpendingAmount || 0,
      ends: Date.parse(o.offerDetails?.offerEndTimestamp) || null,
      daysLeft: o.offerDetails?.remainingDaysCount ?? null,
      logo: /^https:\/\/[\w.-]+\.chase\.com\//.test(logo ?? "") ? logo : null,
      added: o.offerStatusName === "ACTIVATED",
      recommendationId: o.recommendationIdentifier,
      impressionToken: o.offerImpressionTokenIdentifier,
    };
  }

  function readCard(account, json) {
    const card = {
      id: String(account.digitalAccountIdentifier),
      name: account.accountNickname || "Card",
      last4: String(account.maskedAccountNumber ?? "").replace(/\D/g, "").slice(-4),
      design: String(account.cardDesignIdentifier ?? "").trim(), // which picture is on the card
      isCard: account.accountGroupName === "CARD",
      offers: new Map(),
      session: null,
      error: null,
    };
    const co = json?.customerOffers?.[0];
    // Never file one card's offers under another.
    if (co && String(co.digitalAccountIdentifier) === card.id) {
      card.session = co.customerOfferSessionTokenIdentifier;
      for (const raw of co.offers ?? []) {
        const o = readOffer(raw);
        // The same offer can be listed twice on one card; keep the added copy.
        if (o.id && !card.offers.get(o.id)?.added) card.offers.set(o.id, o);
      }
    }
    return card;
  }

  /** Load every card's offers. Cards that fail carry `error`; sign-in problems throw. */
  async function scan() {
    let first;
    try {
      first = await fetchList();
    } catch (e) {
      if (e.kind !== "failed") throw e;
      await sleep(1000); // everything depends on this one, so give a hiccup a second chance
      first = await fetchList();
    }
    const profileId = first.primaryIndividualEnterprisePartyIdentifier;
    const accounts = first.digitalProfileAccounts ?? [];
    const firstId = String(first.customerOffers?.[0]?.digitalAccountIdentifier ?? "");
    const cards = await Promise.all(
      accounts.map(async (a) => {
        const id = String(a.digitalAccountIdentifier);
        if (id === firstId) return readCard(a, first);
        try {
          return readCard(a, await fetchList(id, profileId));
        } catch (e) {
          // The first call worked, so a refusal here is about this card, not the sign-in.
          if (e.kind === "blocked") throw e;
          return { ...readCard(a, null), error: e.message };
        }
      }),
    );
    return { profileId, cards };
  }

  const art = new Map(); // design code -> image address, or null if Chase has no picture for it
  /** Look up the real picture of each card. Returns true if any new one was found. */
  async function loadArt(cards) {
    const wanted = [...new Set(cards.map((c) => c.design))].filter((d) => /^[\w-]+$/.test(d) && !art.has(d));
    const found = await Promise.all(
      wanted.map(async (design) => {
        try {
          const res = await fetch(`${ART_HOST}/content/services/structured-image/card-art.json/${design}/CPO.json`, { signal: withTimeout() });
          const path = (await res.json())?.result?.images?.[0]?.renditions?.large;
          art.set(design, /^\/content\//.test(path ?? "") ? ART_HOST + path : null);
        } catch {
          art.set(design, null);
        }
        return art.get(design);
      }),
    );
    return found.some(Boolean);
  }
  const PLAIN_ART = `${ART_HOST}/content/services/rendition/image.large.png/structured-images/card-art/digital-ui/default.png`;
  /** The picture for a card. Credit cards Chase has no picture for get Chase's own plain card. */
  const artFor = (card) => art.get(card.design) ?? (card.isCard && (!card.design || art.has(card.design)) ? PLAIN_ART : null);

  /** One row per offer, with the cards it can still be added to (or, for added = true, is already on). */
  function group(cards, added) {
    const rows = new Map();
    for (const c of cards) {
      for (const o of c.offers.values()) {
        if (o.added !== added) continue;
        const row = rows.get(o.id);
        if (row) row.cardIds.push(c.id);
        else rows.set(o.id, { ...o, cardIds: [c.id] });
      }
    }
    return [...rows.values()];
  }

  async function addOne(profileId, card, offer, signal) {
    const q = new URLSearchParams({
      "recommendation-event-type-code": "CLICK",
      "recommendation-identifier": offer.recommendationId ?? "",
      "enterprise-party-identifier": profileId,
      "source-application-system-name": "CHASE_WEB",
      "source-request-component-name": "OFFERS_HUB_V2",
      "offer-identifier": offer.id,
      "offer-impression-token-identifier": offer.impressionToken ?? "",
      "request-context": "MERCHANT_OFFERS",
      "offer-session-token-identifier": card.session ?? "",
      "digital-account-identifier": card.id,
      "offer-display-sequence-number": "1",
    });
    const res = await fetch(ADD_URL + q, {
      headers: { Accept: "application/json, text/plain, */*" },
      signal: withTimeout(signal),
    });
    if ([401, 403, 429].includes(res.status)) {
      throw new ChaseError("blocked", "Chase started refusing requests, so adding stopped. Wait a few minutes, then scan again.");
    }
    if (!res.ok) throw new ChaseError("failed", `Chase returned an error (${res.status}).`);
  }

  async function runPool(jobs, { profileId, signal, onSent }) {
    const halt = new AbortController();
    const stop = () => halt.abort();
    if (signal?.aborted) stop();
    signal?.addEventListener("abort", stop, { once: true });
    let next = 0;
    let blocked = null;
    const worker = async () => {
      while (next < jobs.length && !halt.signal.aborted) {
        const job = jobs[next++];
        try {
          await addOne(profileId, job.card, job.offer, halt.signal);
          onSent?.(job);
        } catch (e) {
          if (e.kind === "blocked") {
            blocked = e;
            stop();
          }
          // Anything else is settled by re-reading the list below.
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
    return blocked;
  }

  /**
   * Add offers, then re-read the lists so "added" always means Chase says so.
   * jobs: [{ cardId, offerId }]. Returns { state, added, missed, ms, stopped, notice }.
   */
  async function add(state, wanted, { signal, onProgress, onChecking } = {}) {
    const byId = new Map(state.cards.map((c) => [c.id, c]));
    const jobs = wanted
      .map((w) => ({ card: byId.get(w.cardId), offer: byId.get(w.cardId)?.offers.get(w.offerId) }))
      .filter((j) => j.offer && !j.offer.added);
    const t0 = performance.now();
    let sent = 0;
    let blocked = await runPool(jobs, {
      profileId: state.profileId,
      signal,
      onSent: (job) => onProgress?.({ sent: ++sent, total: jobs.length, cardId: job.card.id }),
    });
    const ms = performance.now() - t0;

    onChecking?.();
    const pendingIn = (s) => {
      const cards = new Map(s.cards.map((c) => [c.id, c]));
      return jobs.filter((j) => !cards.get(j.card.id)?.offers.get(j.offer.id)?.added);
    };
    let fresh = state;
    let notice = blocked?.message ?? null;
    try {
      await sleep(SETTLE_MS);
      fresh = await scan();
      let pending = pendingIn(fresh);
      if (pending.length && !blocked && !signal?.aborted) {
        // Slow to show up, or dropped: look once more, then resend only what's still missing.
        await sleep(SETTLE_MS * 2);
        fresh = await scan();
        pending = pendingIn(fresh);
        if (pending.length && !signal?.aborted) {
          const cards = new Map(fresh.cards.map((c) => [c.id, c]));
          const retry = pending
            .map((j) => ({ card: cards.get(j.card.id), offer: cards.get(j.card.id)?.offers.get(j.offer.id) }))
            .filter((j) => j.offer);
          blocked = await runPool(retry, { profileId: fresh.profileId, signal });
          notice = blocked?.message ?? notice;
          await sleep(SETTLE_MS * 2);
          fresh = await scan();
        }
      }
    } catch (e) {
      return { state: fresh, added: null, missed: jobs.length, ms, stopped: !!signal?.aborted, notice: notice ?? e.message };
    }
    const missed = pendingIn(fresh).length;
    return { state: fresh, added: jobs.length - missed, missed, ms, stopped: !!signal?.aborted, notice };
  }

  return { scan, group, add, loadArt, artFor };
})();
