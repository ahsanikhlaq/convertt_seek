'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { agencyKey, backendOn, currentAccount, preferClientView, saveProfile, sendCode, signOut, uploadAvatar, verifyCode, waitSeconds, type Account } from '@/lib/seek/backend';
import { acceptChannelInvite, expiresLabel, INVITE_DAYS, signedInEmail, viewInvite, type InviteKind, type InviteView } from '@/lib/seek/connect';
import { initialsOf, isEmail } from '@/lib/seek/format';
import { ROUTES } from '@/lib/seek/routes';
import { applyAccount, setMe, useSeek } from '@/lib/seek/store';
import { usableAccent } from '@/lib/seek/theme';
import { guessZoneLabel } from '@/lib/seek/zones';
import { CodeInput } from '../CodeInput';
import { Ic } from '../icons';
import { OrgMark } from '../ui';
import { AuthFrame } from '../AuthFrame';
import { connectTeam, facesInitials, toneFor } from '../AuthTeam';

/** Seek's own purple: the agency mark and buttons use it when the agency has no readable brand colour. */
const SEEK_PURPLE = '#4b154a';
/** Seconds between code emails (Supabase's per-user minimum interval), as on the sign-in screens. */
const RESEND_AFTER = 15;

type Phase = 'loading' | 'bad' | 'gone' | 'accepted' | 'landing' | 'email' | 'code' | 'mismatch' | 'profile' | 'review';

/** Seconds until another code may be sent; counts down by itself. */
function useCountdown(): [number, (n: number) => void] {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
  }, [left]);
  return [left, setLeft];
}

/** "This invitation expires in 13 days." / "This link expires today." */
function expiresLine(iso: string, what = 'invitation') {
  const label = expiresLabel(iso);
  if (label === 'Expired') return `This ${what} has expired.`;
  if (label === 'Expires today') return `This ${what} expires today.`;
  return `This ${what} e` + label.slice(1) + '.';
}

/** A screen's title; focus moves here when the screen changes. */
function H({ children, ref }: { children: React.ReactNode; ref: React.Ref<HTMLHeadingElement> }) {
  return (
    <h1 ref={ref} tabIndex={-1} className="cp-h">
      {children}
    </h1>
  );
}

/** An inline error under a form, read out when it appears. */
function Err({ text }: { text: string }) {
  return text ? (
    <p className="cp-err" role="alert">
      <Ic n="info" size={15} />
      <span>{text}</span>
    </p>
  ) : null;
}

/** The agency's logo, or its initial on its brand colour (Seek purple when it has none). */
function Mark({ inv, color, size = 64 }: { inv: InviteView | null; color: string; size?: number }) {
  return inv ? <OrgMark name={inv.agency} logo={inv.agencyLogo} size={size} radius={Math.round(size * 0.2)} color={color} /> : null;
}

/**
 * Where an invitation email's "Accept invitation" button lands (/connect?t=…): a Slack Connect–style invitation to
 * a shared project channel, in Seek's colours (and the agency's, when it has a readable one).
 *   landing → (signed out: confirm email → 6-digit code) / (wrong account: sign out) → name and photo (new people
 *   only) → review → Accept and Join Channel → the channel.
 * Unlike Slack there's no "choose a workspace" step: a client has no workspace of their own, the channel just opens.
 */
export function ConnectPage() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>('loading');
  const [inv, setInv] = useState<InviteView | null>(null);
  const [me, setMeEmail] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useCountdown();
  const [name, setName] = useState('');
  // the name step shows first and last name side by side; together they are `name` ("First Last")
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const setParts = (f: string, l: string) => {
    setFirst(f);
    setLast(l);
    setName([f.trim(), l.trim()].filter(Boolean).join(' '));
  };
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const token = useRef('');
  // an email invitation (?t=…) or a channel's share link (?l=…); a link isn't for one address, so you type yours
  const [kind, setKind] = useState<InviteKind>('email');
  const [linkEmail, setLinkEmail] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const isLink = kind === 'link';
  /** where the code goes and who signs in: the invited address, or (a share link) the one you typed */
  const address = isLink ? linkEmail.trim().toLowerCase() : (inv?.email ?? '');

  // load the invitation once, then take the token out of the address bar (and history)
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const q = new URLSearchParams(location.search);
      const lt = (q.get('l') ?? '').trim();
      const k: InviteKind = !(q.get('t') ?? '').trim() && lt ? 'link' : 'email';
      const t = k === 'link' ? lt : (q.get('t') ?? '').trim();
      token.current = t;
      setKind(k);
      if (t) history.replaceState(null, '', location.pathname);
      const [view, em] = await Promise.all([t ? viewInvite(t, k).catch(() => null) : Promise.resolve(null), signedInEmail().catch(() => null)]);
      setMeEmail(em);
      if (!view) {
        setPhase('bad');
        return;
      }
      // demo mode: /connect?t=expired (or revoked, accepted) shows that screen
      const demoStatus = !backendOn && ['expired', 'revoked', 'accepted'].includes(t) ? (t as InviteView['status']) : null;
      const v = demoStatus ? { ...view, status: demoStatus } : view;
      setInv(v);
      setPhase(v.status === 'pending' ? 'landing' : v.status === 'accepted' ? 'accepted' : 'gone');
    })();
  }, []);

  // each new screen: move focus to its heading (screens with a field focus that instead)
  useEffect(() => {
    setErr('');
    if (phase === 'loading' || phase === 'code' || phase === 'profile' || phase === 'email') return;
    heading.current?.focus();
  }, [phase]);

  // the name step: split the name you already have (from your account) into the two fields
  useEffect(() => {
    if (phase !== 'profile') return;
    const parts = name.trim().split(/\s+/).filter(Boolean);
    setFirst(parts[0] ?? '');
    setLast(parts.slice(1).join(' '));
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!photo) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  const handle = inv?.handle ?? '';
  const accent = usableAccent(inv?.agencyAccent) ?? SEEK_PURPLE;
  // the agency's colour as the accent token: its buttons and focus rings (dark mode keeps it too)
  const btn = { '--v': accent } as React.CSSProperties;

  /** Signed in with the invited email: set up a profile if this is a new account, then review. */
  const signedIn = async (given?: Account | null) => {
    if (!backendOn) {
      setName((n) => n || s.me.name);
      setPhase('profile');
      return;
    }
    const acc = given ?? (await currentAccount(true).catch(() => null));
    if (!acc) {
      setPhase('email');
      return;
    }
    setMeEmail(acc.email.toLowerCase());
    if (!acc.onboarded) {
      setName((n) => n || acc.name);
      setPhase('profile');
      return;
    }
    setPhase('review');
  };

  /** Accept invitation: who is signed in decides the next screen. */
  const accept = async () => {
    if (!inv || busy) return;
    if (!backendOn) {
      // a share link asks for your email first; an invitation's code goes out at once
      if (isLink) setPhase('email');
      else await toCode();
      return;
    }
    setBusy(true);
    const em = await signedInEmail().catch(() => null);
    setBusy(false);
    setMeEmail(em);
    // a share link: anyone signed in may join with their own email; signed out, they type it first
    if (isLink) {
      if (em) await signedIn();
      else setPhase('email');
      return;
    }
    if (!em) await toCode();
    else if (em !== inv.email.toLowerCase()) setPhase('mismatch');
    else await signedIn();
  };

  /** Emails a 6-digit code to the invited address. Returns true when one was sent (or one is already on its way). */
  const emailCode = async () => {
    if (!inv || !address) return false;
    if (!backendOn) return true;
    const e = await sendCode(address, true);
    const n = waitSeconds(e);
    if (n) setWait(n);
    else if (!e) setWait(RESEND_AFTER);
    if (e && !n) {
      setErr(e);
      return false;
    }
    return true;
  };

  const confirmEmail = async () => {
    if (busy) return;
    if (isLink && !isEmail(address)) {
      setErr('Enter your full work email, like james@acme.com');
      document.getElementById('cp-email')?.focus();
      return;
    }
    setErr('');
    setBusy(true);
    const ok = await emailCode();
    setBusy(false);
    if (ok) setPhase('code');
  };

  /** Like Slack: the invitation is for one address, so the code goes there at once and the next screen asks for it.
   *  The "confirm your email" screen is only a fallback, when the code couldn't be sent (it shows why). */
  const toCode = async () => {
    setErr('');
    setBusy(true);
    const ok = await emailCode();
    setBusy(false);
    setPhase(ok ? 'code' : 'email');
  };

  const resend = async () => {
    if (busy || wait > 0) return;
    setErr('');
    setBusy(true);
    const ok = await emailCode();
    setBusy(false);
    if (ok) toast(backendOn ? 'New code sent to ' + address : 'New code sent');
  };

  const verify = async (code: string) => {
    if (!inv || busy) return;
    setErr('');
    if (!/^\d{6}$/.test(code)) {
      setErr('Enter all 6 digits');
      return;
    }
    if (!backendOn) {
      await signedIn();
      return;
    }
    setBusy(true);
    const { error, account } = await verifyCode(address, code, 'email');
    setBusy(false);
    if (error || !account) {
      setErr(error || 'That code didn’t work. Check it and try again');
      return;
    }
    await signedIn(account);
  };

  const switchAccount = async () => {
    if (busy) return;
    setBusy(true);
    if (backendOn) await signOut().catch(() => {});
    setBusy(false);
    setMeEmail(null);
    await toCode();
  };

  const saveName = async () => {
    const n = name.trim();
    if (!n) {
      setErr('Enter your full name');
      document.getElementById('cp-name')?.focus();
      return;
    }
    if (busy) return;
    setErr('');
    if (!backendOn) {
      setMe(n);
      update((d) => {
        d.me = { ...d.me, name: n };
      });
      setPhase('review');
      return;
    }
    setBusy(true);
    const acc = await currentAccount().catch(() => null);
    const e = await saveProfile({ name: n, title: acc?.title ?? '', timeZone: acc?.timeZone || guessZoneLabel() });
    if (e) {
      setBusy(false);
      setErr(e);
      return;
    }
    if (photo) {
      const up = await uploadAvatar(photo);
      // the name is saved either way; the photo can be added later from the profile
      if (up.error) toast('Your name is saved, but the photo didn’t upload. You can add it later from your profile');
    }
    setBusy(false);
    setPhase('review');
  };

  const join = async () => {
    if (!inv || busy) return;
    setErr('');
    setBusy(true);
    const { spaceId, error } = await acceptChannelInvite(token.current, kind);
    if (error || !spaceId) {
      setBusy(false);
      setErr(error || 'Couldn’t join the channel. Try again');
      return;
    }
    if (!backendOn) {
      update((d) => {
        d.cTab = 'Client chat';
      });
      setBusy(false);
      toast('You joined #' + inv.handle);
      router.replace(ROUTES.clients);
      return;
    }
    const fresh = await currentAccount(true).catch(() => null);
    // open that channel as a client of its agency, even if you have a workspace of your own (it's in your rail too);
    // the agency's own team (a share link of their own) just stays on the team side
    const joined = fresh?.clientSpaces.find((c) => c.id === spaceId);
    if (joined) preferClientView({ agency: agencyKey(joined), space: spaceId });
    update((d) => {
      if (fresh) {
        // the new channel first, so the portal takes its agency's name, logo and colour
        const spaces = [...fresh.clientSpaces].sort((a, b) => (a.id === spaceId ? -1 : b.id === spaceId ? 1 : 0));
        applyAccount(d, { ...fresh, clientSpaces: spaces });
      }
      d.cs = spaceId;
      d.cTab = 'Client chat';
    });
    setBusy(false);
    toast('You joined #' + inv.handle);
    router.replace(ROUTES.clients);
  };

  const pickPhoto = (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) {
      setErr('Choose an image file (PNG, JPG or GIF)');
      return;
    }
    if (f.size > 8 * 1024 * 1024) {
      setErr('That image is over 8 MB. Choose a smaller one');
      return;
    }
    setErr('');
    setPhoto(f);
  };


  /** The agency's mark and name above a screen's heading. */
  const org = inv ? (
    <div className="cp-org">
      <Mark inv={inv} color={accent} size={28} />
      <span>
        <b>{inv.agency}</b>
        {handle && <small>#{handle}</small>}
      </span>
    </div>
  ) : null;

  let body: React.ReactNode;

  if (phase === 'loading') {
    body = (
      <div className="cp-load" role="status">
        <span className="cp-spin" aria-hidden="true" />
        Loading your invitation…
      </div>
    );
  } else if (phase === 'bad') {
    body = (
      <div className="cp-state">
        <span className="cp-ico" aria-hidden="true">
          <Ic n="link" size={18} />
        </span>
        <H ref={heading}>This invitation link isn’t valid</H>
        <p className="sub">
          {isLink
            ? 'The link may be incomplete. Copy the whole link again, or ask the person who shared it for a new one.'
            : 'The link may be incomplete. Open the invitation email again and use its Accept invitation button, or ask the person who invited you to send a new one.'}
        </p>
        <button type="button" className="btn lg pri cp-btn" onClick={() => router.push(ROUTES.signin)}>
          Go to Seek
        </button>
      </div>
    );
  } else if (phase === 'gone' && inv) {
    body = (
      <div className="cp-state">
        {org}
        <H ref={heading}>{isLink ? 'This link is no longer active' : 'This invitation is no longer active'}</H>
        {isLink ? (
          <p className="sub">This link has expired or was turned off. Ask {inv.invitedBy || 'the person who shared it'} for a new one.</p>
        ) : (
          <>
            <p className="sub">
              Invitations are only active for {INVITE_DAYS} days. If it hasn’t been {INVITE_DAYS} days, the invitation may have been cancelled by the sender.
            </p>
            <p className="sub">Ask {inv.invitedBy || 'the person who invited you'} to send you a new one.</p>
          </>
        )}
        <button type="button" className="btn lg pri cp-btn" style={btn} onClick={() => router.push(ROUTES.signin)}>
          Go to Seek
        </button>
      </div>
    );
  } else if (phase === 'accepted' && inv) {
    body = (
      <div className="cp-state">
        {org}
        <H ref={heading}>You’ve already accepted this invitation</H>
        <p className="sub">
          <b>#{handle}</b> is ready for you{me ? '' : ': sign in with ' + inv.email + ' to open it'}.
        </p>
        <button type="button" className="btn lg pri cp-btn" style={btn} onClick={() => router.push(me || !backendOn ? ROUTES.clients : ROUTES.signin)}>
          Open #{handle}
        </button>
      </div>
    );
  } else if (phase === 'landing' && inv) {
    body = (
      <div className="cp-land">
        <span className="cp-tile">
          <Mark inv={inv} color={accent} size={48} />
        </span>
        <H ref={heading}>Accept your invitation</H>
        <p className="sub">
          <b>{inv.invitedBy || inv.inviterEmail}</b> from <b>{inv.agency}</b> invited you to work together in a shared channel.
        </p>
        <ul className="cp-facts cp-inv">
          <li className="cp-who">
            <span className={'auth-av ' + toneFor(inv.invitedBy || inv.inviterEmail || inv.agency)} aria-hidden="true">
              {facesInitials(inv.invitedBy || inv.inviterEmail || inv.agency)}
            </span>
            <span>
              <b>{inv.invitedBy || inv.inviterEmail}</b>
              {inv.invitedBy && inv.inviterEmail && (
                <small>
                  <a href={'mailto:' + inv.inviterEmail}>{inv.inviterEmail}</a> · {inv.agency}
                </small>
              )}
            </span>
            <em className="cp-tag">{isLink ? 'Shared a link' : 'Invited you'}</em>
          </li>
          <li>
            <span className="cp-fi" aria-hidden="true">
              #
            </span>
            <span>
              {handle} · shared with {inv.invitedBy || inv.agency}
              {inv.project ? ' · ' + inv.project : ''}
            </span>
          </li>
        </ul>
        {!isLink && inv.email && (
          <div className="fld">
            <label htmlFor="cp-to">Email</label>
            <input id="cp-to" className="inp cp-ro" type="email" value={inv.email} readOnly />
          </div>
        )}
        {inv.note && (
          <blockquote className="cp-note">
            <p>{inv.note}</p>
            {inv.invitedBy && <cite>{inv.invitedBy}</cite>}
          </blockquote>
        )}
        <Err text={err} />
        <button type="button" className="btn lg pri cp-btn" style={btn} onClick={() => void accept()} disabled={busy}>
          {busy ? 'One moment…' : `Join #${handle}`}
        </button>
        <p className="cp-small cp-c">
          By joining, you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.
          <br />
          Free, with no password or setup. {expiresLine(inv.expiresAt, isLink ? 'link' : 'invitation')}
        </p>
      </div>
    );
  } else if (phase === 'email' && inv && isLink) {
    // a share link: you say which email you'll join with, and confirm it with a code
    body = (
      <form
        className="cp-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void confirmEmail();
        }}
      >
        <button type="button" className="acct-back" onClick={() => setPhase('landing')}>
          <Ic n="back" size={14} /> Back to the invitation
        </button>
        {org}
        <H ref={heading}>Enter your work email</H>
        <p className="sub">We’ll send a 6-digit code to confirm it’s you.</p>
        <div className="fld">
          <label htmlFor="cp-email">Work email</label>
          <input
            id="cp-email"
            className="inp"
            type="email"
            inputMode="email"
            autoComplete="email"
            spellCheck={false}
            placeholder="name@yourcompany.com"
            aria-invalid={err ? true : undefined}
            aria-describedby="cp-email-why"
            value={linkEmail}
            onChange={(e) => setLinkEmail(e.target.value)}
            autoFocus
          />
          <em id="cp-email-why">You’ll join #{handle} with this address. No password needed.</em>
        </div>
        <Err text={err} />
        <button type="submit" className="btn lg pri cp-btn" style={btn} disabled={busy}>
          {busy ? 'Sending code…' : 'Continue'}
        </button>
      </form>
    );
  } else if (phase === 'email' && inv) {
    body = (
      <form
        className="cp-form"
        onSubmit={(e) => {
          e.preventDefault();
          void confirmEmail();
        }}
      >
        <button type="button" className="acct-back" onClick={() => setPhase('landing')}>
          <Ic n="back" size={14} /> Back to the invitation
        </button>
        {org}
        <H ref={heading}>Confirm your email</H>
        <p className="sub">We’ll send a 6-digit code to confirm it’s you. No password needed.</p>
        <div className="fld">
          <label htmlFor="cp-email">Work email</label>
          <input id="cp-email" className="inp cp-ro" type="email" value={inv.email} readOnly aria-describedby="cp-email-why" />
          <em id="cp-email-why">The invitation is for this address, so it can’t be changed here.</em>
        </div>
        <Err text={err} />
        <button type="submit" className="btn lg pri cp-btn" style={btn} disabled={busy} autoFocus>
          {busy ? 'Sending code…' : 'Continue'}
        </button>
      </form>
    );
  } else if (phase === 'code' && inv) {
    body = (
      <form
        className="cp-form"
        onSubmit={(e) => {
          e.preventDefault();
          const code = [...e.currentTarget.querySelectorAll<HTMLInputElement>('.codes input')].map((x) => x.value).join('');
          void verify(code);
        }}
      >
        <button type="button" className="acct-back" onClick={() => setPhase(isLink ? 'email' : 'landing')}>
          <Ic n="back" size={14} /> {isLink ? 'Change email' : 'Back to the invitation'}
        </button>
        <H ref={heading}>Check your email</H>
        <p className="sub">
          Enter the 6-digit code we sent to <b>{address}</b>.
        </p>
        <CodeInput onComplete={(c) => void verify(c)} disabled={busy} label="6-digit code" />
        <Err text={err} />
        <button type="submit" className="btn lg pri cp-btn" style={btn} disabled={busy}>
          {busy ? 'Checking…' : 'Verify and continue'}
        </button>
        <p className="acct-resend">
          Didn’t get a code?{' '}
          {wait > 0 ? (
            <span>Resend in {wait}s</span>
          ) : (
            <button type="button" className="linkbtn" onClick={() => void resend()} disabled={busy}>
              Resend code
            </button>
          )}
          {!backendOn && <> · Demo: any 6 digits work</>}
        </p>
        <p className="fine">Check your spam folder if it isn’t there within a minute.</p>
      </form>
    );
  } else if (phase === 'mismatch' && inv) {
    body = (
      <div className="cp-state">
        <span className="cp-ico" aria-hidden="true">
          <Ic n="user" size={18} />
        </span>
        <H ref={heading}>Switch accounts to accept</H>
        <p className="sub">
          You’re signed in as <b>{me}</b>, but this invitation was sent to <b>{inv.email}</b>.
        </p>
        <Err text={err} />
        <button type="button" className="btn lg pri cp-btn" style={btn} onClick={() => void switchAccount()} disabled={busy}>
          {busy ? 'Signing out…' : 'Sign out and continue'}
        </button>
        <button type="button" className="btn lg cp-btn" onClick={() => setPhase('landing')}>
          Not now
        </button>
      </div>
    );
  } else if (phase === 'profile' && inv) {
    const shown = name.trim();
    body = (
      <form
        className="cp-form"
        onSubmit={(e) => {
          e.preventDefault();
          void saveName();
        }}
      >
        {org}
        <H ref={heading}>What’s your name?</H>
        <p className="sub">This is how people in #{handle} will see you.</p>
        {/* two fields on screen, one name underneath: "First Last" is what gets saved */}
        <div className="cp-names">
          <div className="fld">
            <label htmlFor="cp-name">First name</label>
            <input
              id="cp-name"
              className="inp"
              autoComplete="given-name"
              placeholder="e.g. Jane"
              maxLength={30}
              required
              aria-invalid={err && !shown ? true : undefined}
              value={first}
              onChange={(e) => setParts(e.target.value, last)}
              autoFocus
            />
          </div>
          <div className="fld">
            <label htmlFor="cp-last">Last name</label>
            <input id="cp-last" className="inp" autoComplete="family-name" placeholder="e.g. Doe" maxLength={29} value={last} onChange={(e) => setParts(first, e.target.value)} />
          </div>
        </div>
        <div className="fld">
          <span className="cp-lbl" id="cp-photo-l">
            Profile photo <span className="cp-opt">(optional)</span>
          </span>
          <div className="cp-photo">
            <span className="cp-av" style={{ background: accent }} aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview ? <img src={preview} alt="" /> : shown ? initialsOf(shown) : <Ic n="user" size={22} />}
            </span>
            <div className="cp-photo-b">
              <label className="btn cp-up">
                <Ic n="upload" size={15} />
                {photo ? 'Change photo' : 'Upload photo'}
                <input type="file" accept="image/*" className="cp-file" aria-labelledby="cp-photo-l" onChange={(e) => pickPhoto(e.target.files?.[0])} />
              </label>
              {photo && (
                <button type="button" className="linkbtn" onClick={() => setPhoto(null)}>
                  Remove
                </button>
              )}
            </div>
          </div>
        </div>
        <Err text={err} />
        <button type="submit" className="btn lg pri cp-btn" style={btn} disabled={busy}>
          {busy ? 'Saving…' : 'Next'}
        </button>
      </form>
    );
  } else if (phase === 'review' && inv) {
    const you = me || address;
    // your name when it's known here: typed on the name step, or the demo profile
    const yourName = name.trim() || (backendOn ? '' : s.me.name);
    body = (
      <div className="cp-review">
        {org}
        <H ref={heading}>
          Accept invitation to <span className="cp-hl">#{handle}</span>
        </H>
        <p className="sub">Check the details, then join the channel.</p>
        <div className="cp-panel">
          <div className="cp-ph">
            <span className="cp-chan" aria-hidden="true">
              <Ic n="hash" size={16} />
            </span>
            <span>
              <b>#{handle}</b>
              <small>
                {inv.project ? inv.project + ' · ' : ''}
                {inv.members} {inv.members === 1 ? 'member' : 'members'}
              </small>
            </span>
          </div>
          <dl className="cp-rows">
            <div>
              <dt>Agency</dt>
              <dd>
                <OrgMark name={inv.agency} logo={inv.agencyLogo} size={20} color={accent} />
                <span>
                  <b>{inv.agency}</b>
                  <small>
                    Sent by {inv.invitedBy || inv.inviterEmail}
                    {inv.invitedBy && inv.inviterEmail ? ` (${inv.inviterEmail})` : ''}
                  </small>
                </span>
              </dd>
            </div>
            <div>
              <dt>You</dt>
              <dd>
                <span className="cp-you" aria-hidden="true">
                  {initialsOf(yourName || you)}
                </span>
                <span>
                  <b>{yourName || you}</b>
                  {yourName && <small>{you}</small>}
                </span>
              </dd>
            </div>
            <div>
              <dt>Permission</dt>
              <dd>
                <span>
                  <b>{inv.canInvite ? 'Post and invite' : 'Only post'}</b>
                  <small>{inv.canInvite ? 'You can post messages and invite your coworkers' : `You can post messages. Only ${inv.agency} can invite people`}</small>
                </span>
              </dd>
            </div>
          </dl>
        </div>
        <Err text={err} />
        <button type="button" className="btn lg pri cp-btn" style={btn} onClick={() => void join()} disabled={busy}>
          {busy ? 'Joining…' : `Join #${handle}`}
        </button>
        <button type="button" className="btn lg cp-btn" onClick={() => setPhase('landing')} disabled={busy}>
          Not now
        </button>
      </div>
    );
  }

  // the panel on the right (wide screens; a compact card above the form on phones): the inviter, the channel's people
  // and you; greyed out when there's nothing to join
  const team = connectTeam({
    agency: inv?.agency,
    inviter: inv?.invitedBy,
    handle: inv?.handle,
    members: inv?.members,
    you: phase === 'profile' || phase === 'review' ? name.trim() || (backendOn ? '' : s.me.name) : '',
    landing: phase === 'landing',
    muted: !inv || phase === 'loading' || phase === 'bad' || phase === 'gone',
  });

  return (
    <AuthFrame
      wide={phase === 'review'}
      team={team}
      center
      top={me && phase !== 'loading' ? <>Signed in as {me}</> : null}
      foot={
        <p>
          {inv && phase !== 'bad' && (
            <>
              <span className="cp-sent">{isLink ? `Shared link from ${inv.agency}` : `Invitation sent to ${inv.email}`}</span>
              <span aria-hidden="true">·</span>
            </>
          )}
          <a href="/terms">Terms</a>
          <span aria-hidden="true">·</span>
          <a href="/privacy">Privacy</a>
          <span aria-hidden="true">·</span>
          <span>Seek by Convertt</span>
        </p>
      }
    >
      <section className="cp-card" aria-live="polite" aria-busy={phase === 'loading' || busy}>
        {body}
      </section>
    </AuthFrame>
  );
}
