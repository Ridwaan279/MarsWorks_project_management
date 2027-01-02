import type { Metadata, Viewport } from "next";
import Link from "next/link";
import Image from "next/image";
import { Archivo } from "next/font/google";
import "./globals.css";
import { BuiltBy } from "@/components/BuiltBy";
import { NavLinks } from "@/components/NavLinks";
import { HelpButton } from "@/components/HelpButton";
import { ThemeToggle } from "@/components/ThemeToggle";
import { UserMenu } from "@/components/UserMenu";
import { WebsiteLink } from "@/components/WebsiteLink";
import { currentViewer } from "@/lib/auth/session";
import { alertsFor, NO_ALERTS } from "@/lib/alerts";
import { AlertsButton, AlertsDialog } from "@/components/Alerts";
import { ROLE_LABEL } from "@/lib/auth/roles";

/*
 * Applies the stored theme before the first paint. Anything later -- an
 * effect, a layout pass -- flashes the wrong theme on every page load, so
 * this has to be an inline script in the document head.
 */
// Dark is the recommended default in the palette document, so the system
// preference is not consulted -- only a choice this person has made here.
const THEME_SCRIPT = `try{var t=localStorage.getItem('marsworks-theme');document.documentElement.dataset.theme=(t==='light'||t==='dark')?t:'dark'}catch(e){document.documentElement.dataset.theme='dark'}`;

// Archivo is a grotesque drawn for signage and tables: plain at text sizes,
// solid when set wide for headings, and with figures that line up in columns.
// The width axis is what lets one family do both; see globals.css.
const archivo = Archivo({
  subsets: ["latin"],
  axes: ["wdth"],
  variable: "--font-archivo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "MarsWorks Mission Control",
  description:
    "One view of every MarsWorks sub-team: board, timeline, and what a delay in one team does to the others.",
};

// themeColor belongs to the viewport export, not metadata; Next warns on
// every route otherwise. Both entries mirror --color-bg so mobile browser
// chrome blends with the page in either theme.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0d0e10" },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const viewer = await currentViewer();
  // The way around the site is for people who are in it. On the sign-in
  // page, before anyone has signed in, the header is just the name.
  const inside = viewer.mode === "off" || viewer.member !== null || viewer.guest || viewer.stale;
  // Blocked work for leads, and notices for anyone; see lib/alerts.ts. Never
  // allowed to take a page down with it.
  const alerts = viewer.member
    ? await alertsFor(viewer.member).catch((error) => {
        console.error("Could not load alerts", error);
        return NO_ALERTS;
      })
    : NO_ALERTS;
  return (
    <html
      lang="en"
      data-theme="dark"
      suppressHydrationWarning
      className={archivo.variable}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-canvas text-ink">
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-accent focus:px-3 focus:py-1.5 focus:text-sm focus:font-medium focus:text-on-accent"
        >
          Skip to content
        </a>

        <header className="sticky top-0 z-40 border-b border-line bg-canvas">
          <div className="flex h-14 items-center gap-3 px-4 sm:gap-6 sm:px-6 lg:gap-8">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2.5 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Image
                src="/marsworks-logo.png"
                alt="MarsWorks, University of Sheffield"
                width={28}
                height={28}
                priority
                className="h-7 w-7"
              />
              <span
                className={`type-wide text-[15px] font-bold tracking-tight ${inside ? "hidden md:inline" : ""}`}
                translate="no"
              >
                MarsWorks
                {/* The subtitle costs more than it earns on a phone, where it
                    pushes the nav links off screen. */}
                <span className="ml-1.5 hidden font-medium text-ink-2 xl:inline">
                  Mission Control
                </span>
              </span>
            </Link>
            {inside ? <NavLinks /> : null}
            <div className="ml-auto flex shrink-0 items-center gap-1">
              {/* Where there is no room for these, they are in the account menu. */}
              {inside ? (
                <div className="hidden lg:block">
                  <WebsiteLink compact className="h-9 px-2" />
                </div>
              ) : null}
              {inside ? (
                <div className="hidden min-[380px]:block lg:mr-1">
                  <BuiltBy compact className="h-9 px-2" />
                </div>
              ) : null}
              <ThemeToggle />
              {viewer.member ? <AlertsButton count={alerts.blockers.length + alerts.notices.length} /> : null}
              {inside && !viewer.guest ? <HelpButton /> : null}
              {viewer.guest ? (
                <>
                  <Link href="/login" className="rounded px-2 py-1 text-sm font-medium text-accent hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">Sign in</Link>
                  <UserMenu name="Guest" role="Read-only access" email={null} guest />
                </>
              ) : null}
              {viewer.member ? (
                <UserMenu
                  name={viewer.member.name}
                  role={ROLE_LABEL[viewer.member.role]}
                  email={viewer.member.email}
                />
              ) : null}
            </div>
          </div>
          {viewer.mode === "off" ? (
            <p className="border-t border-warning/30 bg-warning/10 px-4 py-2 text-sm text-warning sm:px-6">
              Sign-in isn&apos;t switched on yet, so anyone with this link can see and change the
              site. Setting it up takes about ten minutes: docs/sign-in.md.
            </p>
          ) : null}
        </header>
        {viewer.guest ? (
          <p className="border-b border-line bg-elevated px-4 py-2 text-sm text-ink-2 sm:px-6">
            {viewer.offTeam
              ? "Your account isn't on the MarsWorks team list, so you can look at everything but change nothing. If you're on the team, ask a project lead to add your email."
              : "You're viewing as a guest, so you can look at everything but change nothing."}
          </p>
        ) : viewer.stale ? (
          <p role="status" className="border-b border-warning/40 bg-warning/10 px-4 py-2 text-sm text-ink sm:px-6">
            Your account has changed since you signed in, so changes are switched off.{" "}
            <Link href="/login" className="font-medium text-accent underline-offset-2 hover:underline">
              Sign in again
            </Link>{" "}
            to carry on.
          </p>
        ) : null}

        {/* No z-index here: one would make <main> its own stacking layer, and
            every drawer and dialog opened from a page would sit under the
            header (z-40) whatever its own z-index, hiding the drawer's top
            row -- its Close and Delete buttons -- behind the header. */}
        {viewer.member ? <AlertsDialog alerts={alerts} memberId={viewer.member.id} /> : null}
        <main id="content" className="relative">
          {children}
        </main>
      </body>
    </html>
  );
}
