"use client";
import { useConvexAuth, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { convex } from "@/lib/convex-client";
import { createId } from "@/lib/device";
import { errorMessage } from "@/lib/errors";
import { dayKey } from "@/lib/tracking";
import { changeFor, closingDifference, coinLabel, coinList, COINS, DRINKS, euro, GIVEN_KEYS, KASSE_GIVEN_KEY, KASSE_SETTING_EVENT, MAX_DRINKS, MAX_EXTRA, MAX_GIVEN, extraTotal, parseEuro, PFAND, readGivenEnabled, split, type Cart, type Drink } from "@/lib/kasse";
import type { FunctionReturnType } from "convex/server";
import { Modal } from "./interior/modal";
import { LayoutHandle, saveLayout, useKasseArranging, useKasseLayout } from "./kasse-layout";
import { DEFAULT_LAYOUT, LIMITS, percentAt } from "@/lib/kasse-layout";

/** How long the Buchen key offers to take the last booking back. Any new tap ends it sooner. */
const UNDO_MS = 4_000;
const TAP_MS = 750;
type Tap = { id: number; key: string; x: number; y: number; label: string };
const EMPTY: Cart = { all: 0, water: 0, extras: [], given: 0 };

type Booked = { id: string; total: number; at: number };

export default function KassePanel() {
  const { isAuthenticated } = useConvexAuth();
  const [day, setDay] = useState(() => dayKey());
  const [cart, setCart] = useState<Cart>(EMPTY);
  const [booked, setBooked] = useState<Booked | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [givenEnabled, setGivenEnabled] = useState(true);
  const [givenOpen, setGivenOpen] = useState(false);
  // Same feedback as the counting buttons: a ring, a ripple from the touch point and a rising "+…".
  const [taps, setTaps] = useState<Tap[]>([]);
  const [flashKey, setFlashKey] = useState<string | null>(null);
  const tapId = useRef(0);
  const layout = useKasseLayout();
  const arranging = useKasseArranging();
  const kasseRef = useRef<HTMLElement>(null);
  const keysRef = useRef<HTMLDivElement>(null);
  function keysAt(x: number) {
    const box = kasseRef.current?.getBoundingClientRect();
    if (!box) return;
    saveLayout({ keys: percentAt(layout.receiptLeft ? box.right - x : x - box.left, box.width, LIMITS.keys) });
  }
  function coinsAt(y: number) {
    const box = keysRef.current?.getBoundingClientRect();
    if (!box) return;
    saveLayout({ coins: percentAt(layout.drinksTop ? box.bottom - y : y - box.top, box.height, LIMITS.coins) });
  }
  function tap(event: React.MouseEvent<HTMLButtonElement>, key: string, label: string) {
    const rect = event.currentTarget.getBoundingClientRect();
    // Keyboard clicks carry no position: start from the middle.
    const pointer = event.clientX !== 0 || event.clientY !== 0;
    const x = pointer ? ((event.clientX - rect.left) / rect.width) * 100 : 50;
    const y = pointer ? ((event.clientY - rect.top) / rect.height) * 100 : 50;
    const id = ++tapId.current;
    setTaps((list) => [...list.slice(-6), { id, key, x, y, label }]);
    setTimeout(() => setTaps((list) => list.filter((t) => t.id !== id)), TAP_MS);
    setFlashKey(key);
    setTimeout(() => setFlashKey((current) => (current === key ? null : current)), 150);
  }
  const tapEffects = (key: string) => taps.filter((t) => t.key === key).map((t) => (
    <span key={t.id} aria-hidden="true">
      <span className="counter-ripple" style={{ left: `${t.x}%`, top: `${t.y}%` }} />
      <span className="kasse-pop" style={{ left: `${t.x}%`, top: `${t.y}%` }}>{t.label}</span>
    </span>
  ));

  // Device setting (Konto): the small Gegeben key can be switched off.
  useEffect(() => {
    const read = () => setGivenEnabled(readGivenEnabled(localStorage));
    read();
    const onStorage = (event: StorageEvent) => { if (event.key === null || event.key === KASSE_GIVEN_KEY) read(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener(KASSE_SETTING_EVENT, read);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener(KASSE_SETTING_EVENT, read); };
  }, []);
  useEffect(() => { if (!givenEnabled) { setGivenOpen(false); setCart((c) => (c.given ? { ...c, given: 0 } : c)); } }, [givenEnabled]);

  // The list and the day totals follow the calendar day the bookings are written to.
  useEffect(() => {
    const timer = setInterval(() => setDay(dayKey()), 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => () => { if (undoTimer.current) clearTimeout(undoTimer.current); }, []);

  const today = useQuery(api.kasse.day, isAuthenticated ? { day } : "skip");
  // Pfand per drink comes from the shared settings (Konto); the server books with the same value.
  const pfandEach = today?.settings.pfand ?? PFAND;
  const extra = extraTotal(cart);
  const { total, kasse, pfand } = split({ ...cart, extra }, pfandEach);
  const change = changeFor(total, cart.given);
  const hasDrinks = cart.all + cart.water > 0;
  // Anything to book: drinks or loose coin amounts.
  const hasItems = hasDrinks || extra > 0;

  function endUndo() {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = null;
    setBooked(null);
  }

  function edit(next: (cart: Cart) => Cart) {
    endUndo();
    setError(null);
    setCart(next);
  }

  const addDrink = (drink: Drink, step: 1 | -1) => edit((c) => ({ ...c, [drink]: Math.min(MAX_DRINKS, Math.max(0, c[drink] + step)) }));
  const addGiven = (cents: number) => edit((c) => ({ ...c, given: Math.min(MAX_GIVEN, c.given + cents) }));
  const removeExtra = (cents: number) => edit((c) => {
    const at = c.extras.lastIndexOf(cents);
    return at < 0 ? c : { ...c, extras: [...c.extras.slice(0, at), ...c.extras.slice(at + 1)] };
  });
  const addExtra = (cents: number) => edit((c) => (extraTotal(c) + cents > MAX_EXTRA ? c : { ...c, extras: [...c.extras, cents] }));

  async function book() {
    if (!hasItems) return;
    const sale = cart;
    const saleExtra = extraTotal(sale);
    const id = createId();
    const amount = split({ ...sale, extra: saleExtra }, pfandEach).total;
    // The till clears at once so the next customer can start; a failed send brings the receipt back.
    setCart(EMPTY);
    setGivenOpen(false);
    setError(null);
    setBooked({ id, total: amount, at: Date.now() });
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setBooked(null), UNDO_MS);
    setStatus(`Gebucht: ${euro(amount)}.`);
    try {
      await convex.mutation(api.kasse.book, { id, all: sale.all, water: sale.water, ...(saleExtra ? { extra: saleExtra } : {}), ...(sale.given ? { given: sale.given } : {}) });
    } catch (err) {
      setBooked((current) => (current?.id === id ? null : current));
      setCart((current) => (current.all + current.water + current.extras.length + current.given ? current : sale));
      setError(errorMessage(err, "Buchung nicht gespeichert. Bitte erneut buchen."));
    }
  }

  async function remove(id: string, label: string) {
    setError(null);
    try {
      await convex.mutation(api.kasse.remove, { id });
      setStatus(label);
    } catch (err) {
      setError(errorMessage(err, "Buchung konnte nicht gelöscht werden."));
    }
  }

  function undo() {
    if (!booked) return;
    const { id, total: amount } = booked;
    endUndo();
    void remove(id, `Buchung über ${euro(amount)} rückgängig gemacht.`);
  }

  const changeText =
    change.kind === "none" ? "" :
    change.kind === "missing" ? `Fehlt ${euro(change.cents)}` :
    change.kind === "exact" ? "Passend" :
    `Zurück ${euro(change.cents)}`;

  const x = <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>;

  const drinkKeys = Object.keys(DRINKS) as Drink[];

  return (
    <section className="kasse" aria-label="Getränkekasse" ref={kasseRef}
      data-receipt-left={layout.receiptLeft || undefined} data-drinks-top={layout.drinksTop || undefined}
      data-keys={layout.keys !== DEFAULT_LAYOUT.keys || undefined} data-coins={layout.coins !== DEFAULT_LAYOUT.coins || undefined}
      style={{ "--keys": `${layout.keys}%`, "--coins": `${layout.coins}%` } as React.CSSProperties}>
      {/* Left: coin amounts for the till on top, the two drink keys below. */}
      <div className="kasse-keys" ref={keysRef}>
      {arranging && (
        <LayoutHandle axis="x" className="layout-handle-keys" label="Breite der Tasten" value={layout.keys}
          onMove={({ x }) => keysAt(x)} onNudge={(delta) => saveLayout({ keys: layout.keys + (layout.receiptLeft ? -delta : delta) })} />
      )}
      <div className="kasse-coins" role="group" aria-label="Betrag in die Kasse">
        {arranging && (
          <LayoutHandle axis="y" className="layout-handle-coins" label="Höhe der Münztasten" value={layout.coins}
            onMove={({ y }) => coinsAt(y)} onNudge={(delta) => saveLayout({ coins: layout.coins + (layout.drinksTop ? -delta : delta) })} />
        )}
        {COINS.map((coin) => (
          <button key={coin} type="button" className="kasse-coin" data-big={coin >= 100} data-flash={flashKey === `coin-${coin}`}
            onClick={(event) => { tap(event, `coin-${coin}`, `+${coinLabel(coin)}`); addExtra(coin); }} aria-label={`${coinLabel(coin)} in den Bon`}>
            {tapEffects(`coin-${coin}`)}
            <span>{coinLabel(coin)}</span>
          </button>
        ))}
      </div>
      <div className="kasse-drinks">
        {drinkKeys.map((drink) => (
          <button key={drink} type="button" className="kasse-drink" data-drink={drink} data-flash={flashKey === drink}
            onClick={(event) => { tap(event, drink, "+1"); addDrink(drink, 1); }}
            aria-label={`${DRINKS[drink].label}: ${euro(DRINKS[drink].price)} plus ${euro(pfandEach)} Pfand. Im Bon: ${cart[drink]}`}>
            {tapEffects(drink)}
            <span className="kasse-drink-name">{DRINKS[drink].label}</span>
            <span className="kasse-drink-price">{euro(DRINKS[drink].price)} + {euro(pfandEach)} Pfand</span>
          </button>
        ))}
      </div>
      </div>

      {/* Right: the receipt, the total, and the key that books it. */}
      <div className="kasse-receipt">
        <div className="kasse-receipt-head">
          <button type="button" className="kasse-log-button" onClick={() => { setConfirmDelete(null); setShowLog(true); }}>
            Buchungen{today ? ` · ${today.bookings.length}` : ""}
          </button>
          <button type="button" className="kasse-clear" onClick={() => { setGivenOpen(false); edit(() => EMPTY); }} disabled={!hasItems && !cart.given} aria-label="Bon leeren" title="Bon leeren">{x}</button>
        </div>

        <ul className="kasse-lines" aria-label="Bon">
          {!hasItems && !cart.given && <li className="kasse-empty">Noch nichts eingetragen</li>}
          {COINS.map((coin) => [coin, cart.extras.filter((c) => c === coin).length] as const).filter(([, n]) => n > 0).map(([coin, n]) => (
            <li key={coin} className="kasse-line-drink kasse-line-coin">
              <span className="kasse-stepper" role="group" aria-label={`${coinLabel(coin)}: ${n}×`}>
                <button type="button" onClick={() => removeExtra(coin)} aria-label={`${coinLabel(coin)}: eins weniger`}>−</button>
                <output aria-live="polite">{n}×</output>
                <button type="button" onClick={() => addExtra(coin)} disabled={extra + coin > MAX_EXTRA} aria-label={`${coinLabel(coin)}: eins mehr`}>+</button>
              </span>
              <span className="kasse-line-name">{coinLabel(coin)}</span>
              <span className="kasse-line-sum">{euro(n * coin)}</span>
            </li>
          ))}
          {drinkKeys.filter((drink) => cart[drink] > 0).map((drink) => (
            <li key={drink} className="kasse-line-drink" data-drink={drink}>
              <span className="kasse-stepper" role="group" aria-label={`${DRINKS[drink].label}: Anzahl ${cart[drink]}`}>
                <button type="button" onClick={() => addDrink(drink, -1)} aria-label={`${DRINKS[drink].label}: eins weniger`}>−</button>
                <output aria-live="polite">{cart[drink]}×</output>
                <button type="button" onClick={() => addDrink(drink, 1)} disabled={cart[drink] >= MAX_DRINKS} aria-label={`${DRINKS[drink].label}: eins mehr`}>+</button>
              </span>
              <span className="kasse-line-name">{DRINKS[drink].label}</span>
              <span className="kasse-line-sum">{euro(cart[drink] * DRINKS[drink].price)}</span>
            </li>
          ))}
          {hasDrinks && pfand > 0 && (
            <li className="kasse-line-pfand">
              <span className="kasse-line-name">Pfand ({cart.all + cart.water}×)</span>
              <span className="kasse-line-sum">{euro(pfand)}</span>
            </li>
          )}
          {cart.given > 0 && (
            <li className="kasse-line-given">
              <button type="button" className="kasse-line-minus" onClick={() => edit((c) => ({ ...c, given: 0 }))} aria-label="Gegebenen Betrag löschen">{x}</button>
              <span className="kasse-line-name">Gegeben</span>
              <span className="kasse-line-sum">{euro(cart.given)}</span>
            </li>
          )}
          {change.kind !== "none" && (
            <li className="kasse-change" data-state={change.kind}>
              <strong>{changeText}</strong>
              {change.kind === "change" && <span>{coinList(change.coins)}</span>}
            </li>
          )}
        </ul>

        {givenEnabled && givenOpen && (
          <div className="kasse-given-pad" role="group" aria-label="Gegebenes Geld eintippen">
            {GIVEN_KEYS.map((coin) => (
              <button key={coin} type="button" data-note={coin >= 500 || undefined} onClick={() => addGiven(coin)} aria-label={`${coinLabel(coin)} gegeben`}>{coinLabel(coin)}</button>
            ))}
          </div>
        )}

        <div className="kasse-total">
          <span className="kasse-total-label">Gesamt</span>
          <strong>{euro(total)}</strong>
          {pfand > 0 && <span className="kasse-split">Kasse {euro(kasse)} · Pfand {euro(pfand)}</span>}
        </div>

        <div className="kasse-pay" data-given={givenEnabled || undefined}>
          {givenEnabled && (
            <button type="button" className="kasse-given-toggle" aria-expanded={givenOpen} onClick={() => setGivenOpen((open) => !open)}>
              Gegeben
            </button>
          )}
          {booked && !hasItems ? (
            <button type="button" className="kasse-book" data-undo="true" onClick={undo} aria-label={`Buchung über ${euro(booked.total)} rückgängig machen`}>
              {/* Runs down while undo is possible; then the normal key comes back. */}
              <span key={booked.id} className="kasse-undo-timer" aria-hidden="true" style={{ animationDuration: `${UNDO_MS}ms` }} />
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5 4 10l5 5M4 10h10a6 6 0 0 1 0 12" /></svg>
              Rückgängig
            </button>
          ) : (
            <button type="button" className="kasse-book" onClick={book} disabled={!hasItems}>
              {hasItems ? "Bestätigen" : "Auswählen"}
            </button>
          )}
        </div>
        {error && <p role="alert" className="kasse-error">{error}</p>}
      </div>

      <div className="sr-only" aria-live="polite" aria-atomic="true">{status}</div>
      <Modal open={showLog} onClose={() => setShowLog(false)} title="Buchungen heute" maxWidth={520} className="interior-modal">
        <div className="kasse-log">
          <div className="kasse-day-totals">
            <div><span className="meta">In die Kasse</span><strong>{today ? euro(today.kasse) : "–"}</strong></div>
            <div><span className="meta">In die Pfandkasse</span><strong>{today ? euro(today.pfand) : "–"}</strong></div>
            <div><span className="meta">Getränke</span><strong>{today ? today.drinks : "–"}</strong></div>
          </div>
          {today === undefined ? <p className="muted">Lädt …</p> : today.bookings.length === 0 ? <p className="muted">Heute noch keine Buchungen.</p> : (
            <ul className="kasse-log-list">
              {today.bookings.map((row) => {
                const items = [row.all ? `${row.all}× ${DRINKS.all.label}` : "", row.water ? `${row.water}× ${DRINKS.water.label}` : "", row.extra ? `Beträge ${euro(row.extra)}` : ""].filter(Boolean).join(", ");
                const time = new Date(row.createdAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
                const confirming = confirmDelete === row.id;
                return (
                  <li key={row.id}>
                    <div className="kasse-log-text">
                      <strong>{items}</strong>
                      <span className="muted">{time} · {row.username} · Kasse {euro(row.kasse)} · Pfand {euro(row.pfand)}</span>
                    </div>
                    <span className="kasse-log-sum">{euro(row.kasse + row.pfand)}</span>
                    <button type="button" className={confirming ? "danger-button kasse-log-delete" : "secondary-button kasse-log-delete"}
                      onClick={() => {
                        if (!confirming) { setConfirmDelete(row.id); return; }
                        setConfirmDelete(null);
                        if (booked?.id === row.id) endUndo();
                        void remove(row.id, `Buchung von ${time} gelöscht.`);
                      }}
                      aria-label={confirming ? `Buchung von ${time} wirklich löschen` : `Buchung von ${time} löschen`}>
                      {confirming ? "Wirklich?" : "Löschen"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {today?.truncated && <p className="muted">Es werden nur die letzten 500 Buchungen angezeigt; die Summen oben gelten für den ganzen Tag.</p>}
          {today && <KasseClosing today={today} onAddBooking={() => setShowLog(false)} />}
          {error && <p role="alert" className="error-message">{error}</p>}
        </div>
      </Modal>
    </section>
  );
}

type Today = FunctionReturnType<typeof api.kasse.day>;

/** Evening count: what is in the till, minus the change money, against the day's bookings. */
function KasseClosing({ today, onAddBooking }: { today: Today; onAddBooking: () => void }) {
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const counted = parseEuro(input);
  const float = today.settings.float;
  const preview = counted === null ? null : closingDifference(counted, float, today.kasse);
  const saved = today.closing;
  const tone = (difference: number) => (difference === 0 ? "exact" : difference > 0 ? "over" : "short");
  const diffText = (difference: number) => (difference === 0 ? "Stimmt genau" : `${difference > 0 ? "Zu viel" : "Fehlt"}: ${euro(Math.abs(difference))}`);

  async function balance(undo: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      await convex.mutation(api.kasse.balance, { undo });
      setMessage(undo ? "Ausgleich zurückgenommen." : "Mit der Pfandkasse ausgeglichen.");
    } catch (err) {
      setMessage(errorMessage(err, "Ausgleich konnte nicht gespeichert werden."));
    } finally {
      setBusy(false);
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (counted === null) return;
    setBusy(true);
    setMessage(null);
    try {
      await convex.mutation(api.kasse.close, { counted });
      setInput("");
      setMessage("Kassenabschluss gespeichert.");
    } catch (err) {
      setMessage(errorMessage(err, "Kassenabschluss konnte nicht gespeichert werden."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="kasse-closing" aria-label="Kassenabschluss">
      <h3>Kassenabschluss</h3>
      <p className="muted">Abends das Geld in der Kasse zählen (ohne Pfandkasse). Die {euro(float)} Wechselgeld werden abgezogen, der Rest muss zu den Buchungen passen.</p>
      {saved && (
        <div className="kasse-closing-saved" data-tone={tone(saved.difference)}>
          <strong>{diffText(saved.difference)}</strong>
          <span>Gezählt {euro(saved.counted)} − {euro(saved.float)} Wechselgeld{saved.toPfand !== 0 && <> {saved.toPfand > 0 ? "−" : "+"} {euro(Math.abs(saved.toPfand))} Ausgleich</>} = {euro(saved.counted - saved.float - saved.toPfand)} · gebucht {euro(today.kasse)}</span>
          <span className="muted">{new Date(saved.createdAt).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" })} · {saved.username}</span>
        </div>
      )}
      {saved && saved.difference !== 0 && (
        <div className="kasse-closing-fix">
          <p className="muted">
            {saved.difference > 0
              ? "Mehr Geld als gebucht? Vergessene Buchungen einfach jetzt nachtragen, oder den Rest in die Pfandkasse legen."
              : "Weniger Geld als gebucht? Falsche Buchungen oben löschen, oder den Rest aus der Pfandkasse nehmen."}
          </p>
          <div className="kasse-closing-actions">
            {saved.difference > 0 && <button type="button" className="secondary-button" onClick={onAddBooking} disabled={busy}>Buchung nachtragen</button>}
            <button type="button" className="secondary-button" onClick={() => void balance(false)} disabled={busy}>
              {saved.difference > 0 ? `${euro(saved.difference)} in die Pfandkasse` : `${euro(-saved.difference)} aus der Pfandkasse`}
            </button>
          </div>
        </div>
      )}
      {saved && saved.toPfand !== 0 && (
        <p className="kasse-closing-moved">
          <span>{saved.toPfand > 0 ? `${euro(saved.toPfand)} in die Pfandkasse gelegt` : `${euro(-saved.toPfand)} aus der Pfandkasse genommen`}</span>
          <button type="button" className="kasse-closing-undo" onClick={() => void balance(true)} disabled={busy}>Zurücknehmen</button>
        </p>
      )}
      <form onSubmit={save} className="kasse-closing-form">
        <label>
          Gezählt in der Kasse
          <input inputMode="decimal" autoComplete="off" placeholder="z. B. 87,50" value={input} onChange={(event) => setInput(event.target.value)} aria-invalid={input !== "" && counted === null} />
        </label>
        <button type="submit" className="primary-button" disabled={busy || counted === null}>{saved ? "Neu speichern" : "Speichern"}</button>
      </form>
      {input !== "" && counted === null && <p className="error-message">Bitte einen Betrag wie 87,50 eingeben.</p>}
      {preview && (
        <dl className="kasse-closing-preview" data-tone={tone(preview.difference)}>
          <div><dt>Gezählt</dt><dd>{euro(counted!)}</dd></div>
          <div><dt>− Wechselgeld</dt><dd>{euro(float)}</dd></div>
          <div><dt>= Einnahmen</dt><dd>{euro(preview.takings)}</dd></div>
          <div><dt>Gebucht</dt><dd>{euro(today.kasse)}</dd></div>
          <div className="kasse-closing-diff"><dt>Ergebnis</dt><dd>{diffText(preview.difference)}</dd></div>
        </dl>
      )}
      {message && <p className="muted" role="status">{message}</p>}
    </section>
  );
}
