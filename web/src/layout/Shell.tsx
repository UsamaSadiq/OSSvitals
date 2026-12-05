import { useRef, useState } from "react";
import { Link, Outlet, useNavigate } from "react-router";
import { ErrorState } from "../components/ErrorState";
import { CommandPalette } from "../search/CommandPalette";
import { SearchButton } from "../search/SearchButton";
import { useCommandPalette } from "../search/useCommandPalette";
import { ThemeToggle } from "../theme/ThemeToggle";
import { Footer } from "./Footer";
import { FreshnessChip } from "./FreshnessChip";
import { HeaderShare } from "./HeaderShare";
import { Nav } from "./Nav";
import { NoindexMeta } from "./noindex";
import { useSiteMeta } from "./siteMeta";

const NAV_ID = "site-nav";

export function Shell() {
  const { shortName, logo, voice, loadError } = useSiteMeta();
  const [menuOpen, setMenuOpen] = useState(false);
  const mainRef = useRef<HTMLElement>(null);
  const palette = useCommandPalette();
  const navigate = useNavigate();
  const closeMenuAndFocusMain = () => {
    setMenuOpen(false);
    mainRef.current?.focus({ preventScroll: true });
  };
  const openFromPalette = (to: string) => {
    palette.closeForNavigation();
    navigate(to);
    closeMenuAndFocusMain();
  };

  return (
    <div className={menuOpen ? "shell shell--menu-open" : "shell"}>
      <NoindexMeta />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="header">
        <button
          type="button"
          className="header__menu"
          aria-expanded={menuOpen}
          aria-controls={NAV_ID}
          onClick={() => setMenuOpen((open) => !open)}
        >
          Menu
        </button>
        <Link to="/" className={voice.playful ? "header__wordmark header__wordmark--playful" : "header__wordmark"}>
          <span className="header__name">{shortName}</span>
          {logo && <img className="header__logo" src={logo.src} alt="" width={28} height={28} />}
        </Link>
        <FreshnessChip />
        <div className="header__actions">
          <SearchButton onClick={palette.show} />
          <HeaderShare />
          <ThemeToggle />
        </div>
      </header>
      <aside className="sidebar">
        <Nav id={NAV_ID} onNavigate={closeMenuAndFocusMain} />
      </aside>
      <div className="content">
        <main id="main" ref={mainRef} tabIndex={-1} className="main">
          {loadError && <ErrorState title="Site settings could not be loaded." detail={loadError} />}
          <Outlet />
        </main>
        <Footer />
      </div>
      {palette.open && <CommandPalette onClose={palette.dismiss} onNavigate={openFromPalette} />}
    </div>
  );
}
