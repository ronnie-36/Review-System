import { useEffect, useId, useRef, useState } from "react";
import { CloseIcon } from "./Icons.jsx";

const SearchIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);
const PinIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
    <circle cx="12" cy="9.5" r="2.5" />
  </svg>
);

/**
 * Place search in our own styling (Google's PlaceAutocompleteElement can't be restyled much).
 * Suggestions come from Places API (New) AutocompleteSuggestion, biased to the visible map. One
 * session token per search keeps Google's per-session billing. A combobox for screen readers;
 * arrow keys, Enter and Escape work.
 */
export default function SearchBox({ places, getBias, onPick }) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const token = useRef(null);
  const request = useRef(0);
  const inputRef = useRef(null);

  useEffect(() => {
    const input = query.trim();
    if (!places || input.length < 2) {
      setItems([]);
      return;
    }
    const n = ++request.current;
    const timer = setTimeout(async () => {
      token.current ??= new places.AutocompleteSessionToken();
      try {
        const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input,
          sessionToken: token.current,
          locationBias: getBias?.() ?? undefined,
        });
        if (n !== request.current) return;
        setItems(suggestions.map((s) => s.placePrediction).filter(Boolean).slice(0, 6));
        setActive(-1);
        setOpen(true);
      } catch (err) {
        console.warn("Place search failed:", err);
        if (n === request.current) setItems([]);
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [query, places, getBias]);

  function choose(prediction) {
    setQuery(prediction.mainText?.text ?? prediction.text?.text ?? "");
    setOpen(false);
    setItems([]);
    token.current = null; // the session ends with this pick
    inputRef.current?.blur();
    onPick(prediction);
  }

  function onKeyDown(e) {
    if (e.key === "ArrowDown" && items.length) {
      e.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % items.length);
    } else if (e.key === "ArrowUp" && items.length) {
      e.preventDefault();
      setActive((i) => (i <= 0 ? items.length - 1 : i - 1));
    } else if (e.key === "Enter" && open && items.length) {
      e.preventDefault();
      choose(items[Math.max(active, 0)]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  const showList = open && items.length > 0;
  return (
    <div className={`searchbox${showList ? " is-open" : ""}`}>
      <span className="searchbox-icon"><SearchIcon /></span>
      <input
        ref={inputRef}
        type="search"
        className="searchbox-input"
        placeholder="Search for a place"
        aria-label="Search for a place"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        enterKeyHint="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => items.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={onKeyDown}
      />
      {query && (
        <button
          type="button"
          className="searchbox-clear"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            setItems([]);
            inputRef.current?.focus();
          }}
        >
          <CloseIcon />
        </button>
      )}
      {showList && (
        <ul id={listId} role="listbox" className="searchbox-list" aria-label="Places">
          {items.map((p, i) => (
            <li
              key={p.placeId}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? "is-active" : undefined}
              onMouseDown={(e) => e.preventDefault()} // keep focus until the click lands
              onClick={() => choose(p)}
              onMouseEnter={() => setActive(i)}
            >
              <span className="searchbox-pin"><PinIcon /></span>
              <span className="searchbox-text">
                <span className="searchbox-main">{p.mainText?.text ?? p.text?.text}</span>
                {p.secondaryText?.text && <span className="searchbox-secondary">{p.secondaryText.text}</span>}
              </span>
            </li>
          ))}
          <li role="presentation" className="searchbox-credit">Results from Google</li>
        </ul>
      )}
    </div>
  );
}
