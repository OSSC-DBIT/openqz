import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '../layouts/AppShell';

/* Layout shared by the Privacy Policy and the Terms of Use. */

export const LEGAL_CONTACT = 'osscdbit@gmail.com';

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="scroll-mt-6">
      <h2 id={id} className="mt-10 text-xl font-extrabold tracking-tight sm:text-2xl">
        {title}
      </h2>
      <div className="mt-3 space-y-3 leading-relaxed text-ink/90">{children}</div>
    </section>
  );
}

export function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ul>
  );
}

export function ContactMail() {
  return (
    <a className="font-semibold text-brand-ink underline" href={`mailto:${LEGAL_CONTACT}`}>
      {LEGAL_CONTACT}
    </a>
  );
}

export function LegalPage({ title, version, updated, intro, children, other }: { title: string; version: string; updated: string; intro: ReactNode; children: ReactNode; other: { to: string; label: string } }) {
  return (
    <div className="min-h-dvh paper">
      <header className="bg-plum">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <Link to="/" aria-label="OpenQZ home">
            <Logo light />
          </Link>
          <Link to="/login" className="flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-bold text-[#f3efda] hover:bg-white/10">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
        <p className="text-sm font-bold uppercase tracking-wide text-brand-ink">OpenQZ</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-3 text-sm text-muted">
          Last updated {updated} | Version {version}
        </p>

        <div className="mt-6 sticker rounded-lg bg-card p-5 leading-relaxed">{intro}</div>

        {children}

        <p className="mt-12 border-t border-line pt-6 text-sm text-muted">
          <Link to="/login" className="font-semibold text-brand-ink underline">
            Back to sign in
          </Link>{' '}
          | <Link to={other.to} className="underline">{other.label}</Link> | <Link to="/" className="underline">OpenQZ home</Link>
        </p>
      </main>
    </div>
  );
}
