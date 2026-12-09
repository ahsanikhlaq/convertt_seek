'use client';

import type { ReactNode, Ref } from 'react';
import { BrandMark } from './BrandMark';
import { TeamMini, TeamPanel, type TeamSpec } from './AuthTeam';

/**
 * The one frame every account screen uses (sign in, sign up, code, workspace setup, profile, /join, /welcome,
 * /connect): a plain full-window background, the Seek mark top-left, who is signed in top-right, and a single
 * centred column. With `team` (Style F) it is two columns: the form on the left and the team-circle panel on the
 * right (components/seek/AuthTeam.tsx). Styles: app/seek-account.css (classes: acct-, auth-).
 */
export function AuthFrame({
  top,
  foot,
  wide,
  colRef,
  showcase,
  team,
  center,
  children,
}: {
  /** small muted text at the top right, e.g. "Signed in as …" */
  top?: ReactNode;
  /** small print at the bottom of the window */
  foot?: ReactNode;
  /** a wider column, for forms with two fields side by side */
  wide?: boolean;
  colRef?: Ref<HTMLDivElement>;
  /**
   * Sign in / sign up / setup / invitations (/connect): a two-column page, the form on the left and this product picture on the right
   * (components/seek/AuthShowcase.tsx; hidden below 1000px). Classes: auth-.
   */
  showcase?: ReactNode;
  /**
   * Style F (components/seek/AuthTeam.tsx): the rounded team-circle panel on the right, and below 1000px a compact
   * version of it above the form. Takes the place of showcase.
   */
  team?: TeamSpec;
  /** Style F: the form column centred in the left pane (the invitation page), instead of set in from the left */
  center?: boolean;
  children: ReactNode;
}) {
  if (showcase || team)
    return (
      <main className={'acf auth-split' + (team ? ' auth-f' : '')}>
        <div className="auth-pane">
          <header className="acct-bar">
            <span className="acct-logo">
              <BrandMark size={26} />
              <b>Seek</b>
            </span>
            {top && <div className="acct-who">{top}</div>}
          </header>
          <div className={'auth-mid' + (center ? ' c' : '')}>
            <div ref={colRef} className={'acct-col auth-col' + (wide ? ' wide' : '')}>
              {team && <TeamMini {...team} />}
              {children}
            </div>
          </div>
          <footer className="auth-foot">
            {foot ?? (
              <p>
                <a href="/terms">Terms</a>
                <span aria-hidden="true">·</span>
                <a href="/privacy">Privacy</a>
                <span aria-hidden="true">·</span>
                <span>Seek by Convertt</span>
              </p>
            )}
          </footer>
        </div>
        {team ? (
          <aside className="auth-side" aria-hidden="true">
            <TeamPanel {...team} />
          </aside>
        ) : (
          <aside className="auth-show" aria-hidden="true">
            {showcase}
          </aside>
        )}
      </main>
    );
  return (
    <main className="acf">
      <header className="acct-bar">
        <span className="acct-logo">
          <BrandMark size={26} />
          <b>Seek</b>
        </span>
        {top && <div className="acct-who">{top}</div>}
      </header>
      <div className="acct-mid">
        <div ref={colRef} className={'acct-col' + (wide ? ' wide' : '')}>
          {children}
        </div>
      </div>
      {foot && <footer className="acct-foot">{foot}</footer>}
    </main>
  );
}

/** Google's four-colour "G", for the Continue with Google button. */
export function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}
