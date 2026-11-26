import type { ReactNode } from "react";
import { Link, NavLink, Outlet } from "react-router";
import { BrandMark, Icon, type IconName } from "./Icon";

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: "/", label: "Home", icon: "home" },
  { to: "/dictionary", label: "Dictionary", icon: "book" },
  { to: "/practice", label: "Practice", icon: "target" },
  { to: "/progress", label: "Progress", icon: "chart" },
];

function NavLinks() {
  return NAV.map((n) => (
    <NavLink key={n.to} to={n.to} end={n.to === "/"} aria-label={n.label} viewTransition>
      <Icon name={n.icon} />
      <span>{n.label}</span>
    </NavLink>
  ));
}

function Brand({ withSub }: { withSub: boolean }) {
  return (
    <Link className="brand" to="/" aria-label="Logistics Glossary home" viewTransition>
      <BrandMark />
      <span className="brand-text">
        <span className="brand-name">LGX</span>
        {withSub && <span className="brand-sub">Logistics Glossary</span>}
      </span>
    </Link>
  );
}

/** App chrome for browsing screens: sidebar on desktop, icon rail on tablet, top bar + bottom nav on mobile. */
export function Shell({ sidebarFoot, mobileStats }: { sidebarFoot?: ReactNode; mobileStats?: ReactNode }) {
  return (
    <>
      <div className="app">
        <aside className="sidebar">
          <Brand withSub />
          <nav className="nav" aria-label="Main">
            <NavLinks />
          </nav>
          {sidebarFoot}
        </aside>
        <div className="content">
          <header className="mobile-bar">
            <Brand withSub={false} />
            {mobileStats}
          </header>
          <main className="main" id="main">
            <Outlet />
          </main>
        </div>
      </div>
      <nav className="bottom-nav" aria-label="Main">
        <NavLinks />
      </nav>
    </>
  );
}
