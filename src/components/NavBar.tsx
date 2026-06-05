'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const links = [
  { href: '/', label: 'Karte' },
  { href: '/abschuesse', label: 'Abschüsse' },
  { href: '/einrichtungen', label: 'Einrichtungen' },
];

export default function NavBar() {
  const pathname = usePathname();

  return (
    <nav style={{
      background: '#1a3a0a',
      padding: '0 24px',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      height: '56px',
      boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
    }}>
      <span style={{
        color: 'white',
        fontWeight: '700',
        fontSize: '18px',
        marginRight: '24px',
        letterSpacing: '0.5px',
      }}>
        🦌 Jagd Südtirol
      </span>

      {links.map(link => (
        <Link key={link.href} href={link.href} style={{
          color: pathname === link.href ? '#a8d878' : 'rgba(255,255,255,0.7)',
          textDecoration: 'none',
          padding: '6px 14px',
          borderRadius: '6px',
          fontSize: '15px',
          fontWeight: pathname === link.href ? '600' : '400',
          background: pathname === link.href ? 'rgba(255,255,255,0.1)' : 'transparent',
        }}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}
