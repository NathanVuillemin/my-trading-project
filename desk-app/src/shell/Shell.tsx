import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { SECTIONS, pagePath, sectionPath } from './nav';

export function Shell({ navItems, children }: { navItems?: ReactNode; children?: ReactNode }) {
  const [sectionId = '', pageSeg] = useLocation().pathname.split('/').filter(Boolean);
  const active = SECTIONS.find((s) => s.id === sectionId);
  const pageId = pageSeg ?? active?.pages[0].id;
  const current = (on: boolean) => (on ? ('page' as const) : undefined);

  return (
    <>
      <header className="topbar">
        {SECTIONS.map((s) => (
          <Link
            key={s.id}
            to={sectionPath(s)}
            className={s.id === active?.id ? 'top-link on' : 'top-link'}
            aria-current={current(s.id === active?.id)}
          >
            {s.label}
          </Link>
        ))}
      </header>
      <div className="shell-body">
        <nav className="leftnav" aria-label="Pages">
          {active?.pages.map((p) => {
            const on = p.id === pageId;
            return (
              <div key={p.id} className="leftnav-group">
                <Link
                  to={pagePath(active, p)}
                  className={on ? 'page-link on' : 'page-link'}
                  aria-current={current(on)}
                >
                  {p.label}
                </Link>
                {on ? navItems : null}
              </div>
            );
          })}
        </nav>
        {children}
      </div>
    </>
  );
}
