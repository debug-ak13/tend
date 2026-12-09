// SPDX-License-Identifier: MPL-2.0
import Link from 'next/link';

export interface NavItem {
  href: string;
  label: string;
}

export function SiteHeader({
  nav = [],
  current,
  right,
}: {
  nav?: NavItem[];
  current?: string;
  right?: React.ReactNode;
}) {
  return (
    <header className="site-header">
      <div className="inner">
        <Link className="wordmark" href="/">
          Tend
        </Link>
        {nav.length > 0 && (
          <nav aria-label="Main">
            <ul>
              {nav.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} aria-current={item.href === current ? 'page' : undefined}>
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {right && <div className="who">{right}</div>}
      </div>
    </header>
  );
}
