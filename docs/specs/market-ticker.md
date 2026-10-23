# Market ticker — OVR-04 / AC-25

## Behavior and scope
Above the application header, every chapter shows a compact continuous left-moving strip. Retain USD/UAH, EUR/UAH, EUR/USD, NEAR/EUR and NEAR/USDT. Add S&P 500 (`^GSPC`), Nasdaq 100 (`^NDX`), Dow Jones (`^DJI`), DAX (`^GDAXI`), FTSE 100 (`^FTSE`) and Nikkei 225 (`^N225`). Indices show points and signed change from the preceding session close; never label index points as a currency or substitute an ETF/future/CFD.

The strip has no visible “Ринки” label or pause button; refresh is its only action. Remove the standalone current-date heading; retain each quote’s source/date metadata in its title and screen-reader text. Hover or keyboard focus pauses movement. ArrowLeft/ArrowRight/Home/End stop motion and make the complete single list horizontally scrollable; keyboard pause survives in-tab navigation/refresh. `prefers-reduced-motion` disables automatic motion, and print shows one static list. Duplicated animation content is hidden from assistive technology and cannot receive focus. No repeated live announcements. Narrow viewports must not cause document overflow.

## Inputs, outputs and privacy review
The owner requested public index data on 2026-09-25. Yahoo Finance is admitted for these six fixed symbols only, through host-side HTTPS `query1.finance.yahoo.com/v8/finance/chart/{encoded-symbol}?interval=1d&range=1d`. No keys/cookies, private values, referrer, dynamic user URLs, third-party embeds or browser/container network calls. Preserve CSP and host-query-channel isolation. Public-only cache is separate from SQLCipher; previous image rollback remains available. This is a read-only informational provider, not an account/trading integration.

Validate exact symbol and `INDEX` identity, positive finite price/previous session close, valid non-future quote/capture timestamps and source identity before caching. Day change is `(price / previousClose - 1) * 100`; missing prior close means missing change. Do not confuse the one-day chart previous close with a longer range start. Quote time comes from the provider; capture time is separate. Mark index quotes as potentially delayed, and show actual date/time; older days or captures older than 15 minutes are marked saved. No live promise or automatic quote refresh.

Offline GET `/api/period` returns cached quotes. The existing session/Origin/CSRF-protected empty POST `/api/market-rates/refresh` requests the fixed NBU, Binance and index sources. Index requests are coalesced, rate-limited for a minute, independently bounded to 6 seconds and 64 KiB each, reject redirects and unexpected data, and return safe error codes only. Partial index failures preserve previous valid quotes and report partial status; total failure preserves the previous cache. Cache writes are atomic. No migrations, source financial records, quantities or report valuations change. The crypto valuation persistence correction below retains dated saved price evidence. NBU cross-rate requires identical dates and decimal arithmetic; NEAR/EUR uses NEARUSDT / EURUSDT, never USD/USDT parity.

## Verification
CRY-04 correction (2026-10-12): the crypto part reports success only after validated quotes are appended to the existing SQLCipher journal behind a verified native backup gate. Offline valuation reads use saved cutoff-eligible prices across reload, restart and subsequent days, independently of this informational ticker's public file. Original NAV, quantities, bank evidence, report and overlay bytes remain unchanged; earlier quote history is retained. Backup or storage failure keeps the prior saved valuation. No schema migration or generic SQL permission change.

Refresh days in capital history (owner, 2026-10-23: «Історія капіталу має прогалину… коли я оновлюю то не оновлюється графік», then «зроби обидва, дозаповни і прискор»; [MW-054](../decisions.md)):
- **Refresh days.** Each UTC day with a saved crypto quote is a capital history point valued at that day's latest saved quote. Banks and cash carry from the latest observation, as on NEAR price days.
- **Daily closes.**
  - A refresh also saves the public Binance daily closes (complete UTC candles, NEARUSDT/ETHUSDT/EURUSDT) for days missing between the last daily price and yesterday. The last daily price is the NEAR ledger's, or else the first saved refresh.
  - Each such day becomes a point valued at its close, priced at the day's last millisecond. NEAR quantities carry from the ledger, as for today's point.
  - The request runs only when a day is missing. If it fails, the refresh still succeeds and those days stay dashed.
  - Closes value history days only; current capital and details keep the refreshed quote.
- **Ledger precedence.** Quotes and closes from before the current NEAR ledger capture give way to its daily prices.
- **Days without evidence.** A day without any evidence gets no point and stays dashed on the chart (UIP-02).
- **Fast redraw.** The server keeps the bank base of capital history. After a refresh whose transaction saved only quotes or closes, history revalues from the first affected day, with the same result as a full rebuild. Any other change rebuilds.
- **Page update.** A refresh shows the current figures as soon as the period is read. Capital history and investment analytics are polled without a blocking request and drawn when ready, and the busy control stays until then.
- **Failed reload.** If the chart reload fails, the previous charts stay and the notice asks for a page reload.

Synthetic tests cover fixed requests and privacy, missing/invalid/oversized/future/wrong-symbol data, exact change calculation, partial failures, coalescing and persisted readback, protected refresh and financial invariance. Browser acceptance covers top placement, all 11 instruments, animated motion, refresh as the only button, no visible market label or standalone date, hover/focus pause, reduced motion, keyboard/manual scrolling, 320/390 and desktop widths, no duplicate accessibility announcements, navigation and forms. Stage completion includes asset identity, health and restart recovery. Chart heading is consistently “Заощадження”; calculations remain unchanged.
