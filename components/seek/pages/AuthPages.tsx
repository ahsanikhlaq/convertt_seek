'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import {
  acceptInviteLink,
  backendOn,
  clientInviteInfo,
  companyDomain,
  createOrganisation,
  currentAccount,
  googleSignIn,
  joinByCode,
  joinByDomain,
  joinableOrgs,
  preferOrg,
  joinInfo,
  myInvite,
  preferClientView,
  saveProfile,
  sendCode,
  sendInvite,
  slugAvailable,
  uploadLogo,
  verifyCode,
  waitSeconds,
  type Account,
  type ClientInvite,
} from '@/lib/seek/backend';
import { isEmail, slugify } from '@/lib/seek/format';
import { GOOGLE_CLIENT_ID, GOOGLE_UNAVAILABLE, profileFromCredential, renderGoogleButton, type GoogleProfile } from '@/lib/seek/google';
import { ROUTES } from '@/lib/seek/routes';
import { applyAccount, setMakingAnother, setMe, useSeek } from '@/lib/seek/store';
import { CodeInput, codeComplete } from '../CodeInput';
import { OrgMark } from '../ui';
import { AuthFrame, GoogleG } from '../AuthFrame';
import { clientTeam, facesInitials, joinTeam, setupTeam, signInTeam, signUpTeam, toneFor, welcomeTeam } from '../AuthTeam';
import { PEOPLE, THEMES } from '@/lib/seek/data';
import { usableAccent } from '@/lib/seek/theme';
import { Ic } from '../icons';
import { TimeZoneSelect } from '../TimeZoneSelect';
import { guessZoneLabel } from '@/lib/seek/zones';

/** Supabase: Authentication → Rate Limits → "Minimum interval per user" (seconds between emails to one person). */
const RESEND_AFTER = 15;

/** Where a signed-in person with a profile belongs: their team, their client space, or workspace setup. */
const homeOf = (a: Account) => (a.workspace ? ROUTES.channels : a.clientSpaces.length ? ROUTES.clients : ROUTES.setup);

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

/** "Didn't get it? Resend code", which waits out the one-email-a-minute limit instead of failing. */
function Resend({ email, wait, setWait }: { email: string; wait: number; setWait: (n: number) => void }) {
  const { toast } = useSeek();
  const [busy, setBusy] = useState(false);
  return (
    <p className="acct-resend">
      Didn’t get a code?{' '}
      {wait > 0 ? (
        <span>Resend in {wait}s</span>
      ) : (
        <button
          type="button"
          className="linkbtn"
          disabled={busy}
          onClick={async () => {
            if (!backendOn) {
              toast('New code sent');
              return;
            }
            setBusy(true);
            const err = await sendCode(email);
            setBusy(false);
            const n = waitSeconds(err);
            if (n) setWait(n);
            else if (!err) setWait(RESEND_AFTER);
            toast(err || 'New code sent to ' + email);
          }}
        >
          {busy ? 'Sending…' : 'Resend code'}
        </button>
      )}
      {!backendOn && ' · Demo: any 6 digits work'}
    </p>
  );
}

/** True inside the Seek desktop app (its preload adds window.seekDesktop). */
const inDesktopApp = () => typeof window !== 'undefined' && !!(window as unknown as { seekDesktop?: unknown }).seekDesktop;

/** Google's own "Continue with Google" button, or a stand-in that explains why Google isn't available. */
function GoogleButton({ onProfile }: { onProfile: (p: GoogleProfile) => void }) {
  const { toast } = useSeek();
  const ref = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>(GOOGLE_CLIENT_ID ? 'loading' : 'error');
  const latest = useRef({ onProfile, toast });
  latest.current = { onProfile, toast };

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !ref.current) return;
    let live = true;
    renderGoogleButton(ref.current, (credential) => {
      const p = profileFromCredential(credential);
      if (p) latest.current.onProfile(p);
      else latest.current.toast("Google sign-in didn't go through. Try again.");
    })
      .then(() => live && setStatus('ready'))
      .catch(() => live && setStatus('error'));
    return () => {
      live = false;
    };
  }, []);

  if (status === 'error') {
    return (
      <button
        type="button"
        className="btn lg"
        onClick={() => toast(GOOGLE_CLIENT_ID ? "Couldn't reach Google. Check your connection and reload." : GOOGLE_UNAVAILABLE)}
      >
        <GoogleG /> Continue with Google
      </button>
    );
  }
  return <div ref={ref} className="gbtn" aria-busy={status === 'loading'} style={{ minHeight: 40, display: 'flex', justifyContent: 'center' }} />;
}

export function SignupPage() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState(backendOn ? '' : s.email);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useCountdown();
  const formRef = useRef<HTMLDivElement>(null);
  const typedCode = () => [...(formRef.current?.querySelectorAll<HTMLInputElement>('.codes input') ?? [])].map((x) => x.value).join('');

  const toSetup = () => {
    update((d) => {
      d.session = 'setup';
    });
    router.push(ROUTES.setup);
  };

  const onGoogle = (p: GoogleProfile) => {
    // the same Google account that already finished setup goes straight back to its workspace
    const returning = s.setupDone && s.google?.sub === p.sub;
    update((d) => {
      d.google = { sub: p.sub, picture: p.picture };
      d.email = p.email;
      d.me.email = p.email;
      if (p.name) d.me.name = p.name;
      d.session = returning ? 'in' : 'setup';
    });
    toast(`Signed in as ${p.email}`);
    router.push(returning ? ROUTES.channels : ROUTES.setup);
  };

  const cont = async () => {
    const v = email.trim();
    if (!isEmail(v)) {
      toast('Enter a valid work email');
      return;
    }
    if (backendOn) {
      setBusy(true);
      const err = await sendCode(v);
      setBusy(false);
      if (err) {
        // a code was sent less than a minute ago: it is still good, so go straight to entering it
        const n = waitSeconds(err);
        if (!n) {
          toast(err);
          return;
        }
        setWait(n);
        toast('We already sent you a code. Enter it below');
      } else setWait(RESEND_AFTER);
    }
    update((d) => {
      d.email = v;
      d.me.email = v;
      d.google = null;
    });
    setStep('code');
  };

  const verify = async () => {
    if (!codeComplete(formRef.current)) {
      toast('Enter all 6 digits');
      return;
    }
    if (!backendOn) {
      toast('Email verified');
      toSetup();
      return;
    }
    if (busy) return;
    setBusy(true);
    const { error, account } = await verifyCode(s.email, typedCode());
    setBusy(false);
    if (error || !account) {
      toast(error || 'Couldn’t sign you in. Try again');
      return;
    }
    update((d) => applyAccount(d, account));
    toast('Email verified');
    // a new owner goes straight to organisation setup; invited people set up their profile first
    router.push(!account.workspace && !account.clientSpaces.length ? ROUTES.setup : !account.onboarded ? ROUTES.welcome : homeOf(account));
  };

  const google = async () => {
    if (!backendOn) {
      toast('Signed in with Google');
      toSetup();
      return;
    }
    const err = await googleSignIn();
    if (err) toast(err);
    else if (inDesktopApp()) toast('Finish signing in with Google in your browser, then come back to Seek');
  };

  return (
    <AuthFrame colRef={formRef} team={signUpTeam()}>
          {step === 'email' ? (
            <>
              <h1>Set up Seek for your agency</h1>
              <p className="sub">Free for 14 days, no card needed. We’ll email you a 6-digit code instead of a password.</p>
              {backendOn ? (
              <button type="button" className="btn lg" onClick={google}>
                <GoogleG /> Continue with Google
              </button>
              ) : (
                <GoogleButton onProfile={onGoogle} />
              )}
              <div className="or">or</div>
              <form
                style={{ display: 'contents' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  cont();
                }}
              >
                <div className="fld">
                  <label htmlFor="em">Work email</label>
                  <input id="em" className="inp" type="email" autoComplete="email" required aria-required="true" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <button type="submit" className="btn lg pri" disabled={busy}>
                  {busy ? 'Sending code…' : 'Continue'}
                </button>
              </form>
              <p className="fine">
                By continuing, you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy policy</a>.
              </p>
              <p className="acct-alt">
                Already have an account?{' '}
                <Link className="linkbtn" href={ROUTES.signin}>
                  Sign in
                </Link>
              </p>
            </>
          ) : (
            <>
              <button type="button" className="acct-back" onClick={() => setStep('email')}>
                <Ic n="back" size={14} /> Change email
              </button>
              <h1>Check your email</h1>
              <p className="sub">
                Enter the 6-digit code we sent to <b>{s.email}</b>.
              </p>
              <CodeInput onComplete={verify} />
              <button type="button" className="btn lg pri" onClick={verify} disabled={busy}>
                {busy ? 'Checking…' : 'Verify and continue'}
              </button>
              <Resend email={s.email} wait={wait} setWait={setWait} />
            </>
          )}
    </AuthFrame>
  );
}

/**
 * Sign in (/signin): for everyone who already has an account, agency people and clients alike. An emailed 6-digit
 * code or Google, then each person lands where they belong: their team's channels, their client space, their
 * profile (first time) or workspace setup. New agencies use /signup instead.
 */
export function SignInPage() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [noAccount, setNoAccount] = useState('');
  const [wait, setWait] = useCountdown();
  const formRef = useRef<HTMLDivElement>(null);
  const typedCode = () => [...(formRef.current?.querySelectorAll<HTMLInputElement>('.codes input') ?? [])].map((x) => x.value).join('');

  // a link may carry the email (?email=…); demo mode starts with the sample one
  useEffect(() => {
    const q = (new URLSearchParams(location.search).get('email') ?? '').trim();
    if (isEmail(q)) setEmail(q);
    else if (!backendOn && s.email) setEmail(s.email);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Demo mode: straight into the sample workspace (or its setup). */
  const demoIn = () => {
    const done = s.setupDone;
    update((d) => {
      d.session = done ? 'in' : 'setup';
    });
    router.push(done ? ROUTES.channels : ROUTES.setup);
  };

  const cont = async () => {
    const v = email.trim();
    if (!isEmail(v)) {
      toast('Enter a valid email');
      return;
    }
    setNoAccount('');
    if (backendOn) {
      setBusy(true);
      // only existing accounts: a typo is told so, instead of quietly starting a new account
      const err = await sendCode(v, false);
      setBusy(false);
      if (err) {
        const n = waitSeconds(err);
        if (!n) {
          if (/no Seek account/i.test(err)) setNoAccount(v);
          else toast(err);
          return;
        }
        setWait(n);
        toast('We already sent you a code. Enter it below');
      } else setWait(RESEND_AFTER);
    }
    setEmail(v);
    setStep('code');
  };

  const verify = async (typed?: string) => {
    const code = typed ?? typedCode();
    if (code.length < 6) {
      toast('Enter all 6 digits');
      return;
    }
    if (!backendOn) {
      toast('Signed in');
      demoIn();
      return;
    }
    if (busy) return;
    setBusy(true);
    const { error, account } = await verifyCode(email.trim(), code);
    setBusy(false);
    if (error || !account) {
      toast(error || 'Couldn’t sign you in. Try again');
      return;
    }
    update((d) => applyAccount(d, account));
    toast('Signed in');
    // agency people open their team, clients their project space; a first sign-in sets up a profile first
    router.push(!account.workspace && !account.clientSpaces.length ? ROUTES.setup : !account.onboarded ? ROUTES.welcome : homeOf(account));
  };

  const google = async () => {
    const err = await googleSignIn();
    if (err) toast(err);
    else if (inDesktopApp()) toast('Finish signing in with Google in your browser, then come back to Seek');
  };

  return (
    <AuthFrame colRef={formRef} team={signInTeam()}>
          {step === 'email' ? (
            <>
              <h1>Sign in to Seek</h1>
              <p className="sub">Use the email your team or agency invited. We’ll send you a 6-digit code.</p>
              {backendOn ? (
                <button type="button" className="btn lg" onClick={() => void google()}>
                  <GoogleG /> Continue with Google
                </button>
              ) : (
                <GoogleButton onProfile={() => demoIn()} />
              )}
              <div className="or">or</div>
              <form
                style={{ display: 'contents' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void cont();
                }}
              >
                <div className="fld">
                  <label htmlFor="siem">Email</label>
                  <input
                    id="siem"
                    className="inp"
                    type="email"
                    autoComplete="email"
                    required
                    aria-required="true"
                    placeholder="you@company.com"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setNoAccount('');
                    }}
                    autoFocus
                  />
                </div>
                {noAccount && (
                  <div className="acct-msg" role="alert">
                    <Ic n="info" size={14} />
                    <span>
                      There’s no Seek account for <b>{noAccount}</b>. Check the spelling, or use the email your invite was sent to. New agency?{' '}
                      <Link className="linkbtn" href={ROUTES.signup}>
                        Set up a workspace
                      </Link>
                    </span>
                  </div>
                )}
                <button type="submit" className="btn lg pri" disabled={busy}>
                  {busy ? 'Sending code…' : 'Continue'}
                </button>
              </form>
              <p className="acct-alt">
                New to Seek?{' '}
                <Link className="linkbtn" href={ROUTES.signup}>
                  Set up your agency
                </Link>
              </p>
            </>
          ) : (
            <>
              <button type="button" className="acct-back" onClick={() => setStep('email')}>
                <Ic n="back" size={14} /> Change email
              </button>
              <h1>Check your email</h1>
              <p className="sub">
                Enter the 6-digit code we sent to <b>{email}</b>.
              </p>
              <CodeInput onComplete={(c) => void verify(c)} />
              <button type="button" className="btn lg pri" onClick={() => void verify()} disabled={busy}>
                {busy ? 'Checking…' : 'Sign in'}
              </button>
              <Resend email={email} wait={wait} setWait={setWait} />
            </>
          )}
    </AuthFrame>
  );
}


const SIZES = ['1–10', '11–50', '51–200', '200+'];

/**
 * Workspace setup (build spec 5.4), one screen as in the prototype: logo, workspace name and address (checked on the
 * server), time zone, team size and teammates to invite. Continue creates the workspace, sends the invites and opens
 * #general. The panel on the right previews the workspace as it is typed.
 */
const ACCENTS = THEMES.acc;
const DEFAULT_ACCENT = ACCENTS[0][1];

export function SetupPage() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const w = s.ws;
  // one screen, as in the prototype; 'invite' only means a reload came back after the workspace was created
  const created = w.step === 'invite';
  const accent = w.accent ?? DEFAULT_ACCENT;
  const autoSlug = slugify(w.name);
  // the address follows the name, as in the prototype
  const slug = autoSlug.slice(0, 40);
  const [invite, setInvite] = useState('');
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [free, setFree] = useState<boolean | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const logo = preview ?? w.logo ?? null;
  const domain = backendOn ? companyDomain(s.email) : 'convertt.co';
  const ws = (fn: (x: typeof w) => void) =>
    update((d) => {
      fn(d.ws);
    });

  // a fresh form for a real account (not the prototype's sample answers)
  const cleared = useRef(false);
  useEffect(() => {
    if (!backendOn || cleared.current) return;
    cleared.current = true;
    const another = (s.session === 'in' || s.session === 'client') && /[?&]new=1/.test(location.search);
    if (another) setMakingAnother(true);
    if (w.step && !another) return; // resuming a draft
    ws((x) => {
      if (x.name === 'Convertt' || another) x.name = '';
      x.step = undefined;
      x.logo = undefined;
      x.invites = [];
      x.roles = {};
      x.slug = undefined;
      x.allowDomain = false;
      x.tz = guessZone();
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  // another workspace, but you left without creating it: your current workspace's details come back
  const madeIt = useRef(false);
  useEffect(
    () => () => {
      setMakingAnother(false);
      if (!backendOn || madeIt.current || (s.session !== 'in' && s.session !== 'client')) return;
      void currentAccount(true).then((acc) => {
        if (acc)
          update((d) => {
            applyAccount(d, acc);
          });
      });
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // your company may already be on Seek: offer to join it instead of creating a second workspace
  const [orgs, setOrgs] = useState<{ id: string; name: string; slug: string; logo: string | null; members: number }[]>([]);
  useEffect(() => {
    if (backendOn) void joinableOrgs().then(setOrgs).catch(() => {});
  }, []);
  const joinOrg = async (id: string, name: string) => {
    if (saving) return;
    setSaving(true);
    const { error, account } = await joinByDomain(id);
    setSaving(false);
    if (error || !account) {
      toast(error || 'Couldn’t join. Try again');
      return;
    }
    update((d) => {
      applyAccount(d, account);
      d.workspaces.C.ch = 'general';
      d.ws.step = undefined;
    });
    toast('You joined ' + name);
    router.push(ROUTES.channels);
  };

  // is the address free? (checked on the server, 400ms after typing stops)
  useEffect(() => {
    if (!backendOn || created) return;
    if (!/^[a-z0-9]{2,40}$/.test(slug)) {
      setFree(null);
      return;
    }
    setFree(null);
    let alive = true;
    const t = setTimeout(async () => {
      const ok = await slugAvailable(slug).catch(() => null);
      if (alive) setFree(ok);
    }, 400);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [slug, created]);

  const pickLogo = (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) {
      toast('Choose a PNG, JPG or WebP image');
      return;
    }
    if (f.size > 2 * 1024 * 1024) {
      toast('That image is over 2 MB. Choose a smaller one');
      return;
    }
    setLogoFile(f);
    setPreview(URL.createObjectURL(f));
  };

  /** Adds one or many emails (pasted lists too); invalid ones are reported, not added. */
  const addInvites = (raw: string) => {
    const parts = raw.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!parts.length) return;
    const bad = parts.filter((p) => !isEmail(p));
    ws((x) => {
      for (const p of parts) if (isEmail(p) && !x.invites.includes(p.toLowerCase())) x.invites.push(p.toLowerCase());
    });
    setInvite(bad.join(' '));
    if (bad.length) toast(`${bad.length === 1 ? bad[0] + ' isn’t' : bad.length + ' of those aren’t'} a valid email`);
  };

  // two screens on the same page: the workspace's details, then "Invite your team" (nothing is created until the second)
  const [view, setView] = useState<'details' | 'invite'>('details');
  const inviting = view === 'invite' || created;
  // the role the invites are sent with (the invite API takes member or admin)
  const [role, setRole] = useState<'member' | 'admin'>('member');
  const headRef = useRef<HTMLHeadingElement>(null);
  const firstView = useRef(true);
  useEffect(() => {
    // a new screen: focus its heading (not on the first render)
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    headRef.current?.focus();
  }, [inviting]);

  /** The details screen's checks (name, address free), before moving on or creating the workspace. */
  const detailsOk = () => {
    const n = w.name.trim();
    if (n.length < 2 || n.length > 50) {
      toast('Enter your workspace name (2 to 50 characters)');
      return false;
    }
    if (backendOn && !/^[a-z0-9]{2,40}$/.test(slug)) {
      toast('Use at least 2 letters or numbers in the name');
      return false;
    }
    if (backendOn && free === false) {
      toast(slug + '.seek.app is taken. Try another name');
      return false;
    }
    return true;
  };

  // an email still being typed counts too
  const typedInvites = invite.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(isEmail);
  const inviteCount = new Set([...w.invites, ...typedInvites]).size;

  /** Create the workspace (unless a reload resumed after that), send the invites (none when skipped), open #general. */
  const submit = async (skip = false) => {
    const n = w.name.trim();
    if (!created && !detailsOk()) {
      setView('details');
      return;
    }
    const list = skip ? [] : [...new Set([...w.invites, ...typedInvites])];
    if (!backendOn) {
      update((d) => {
        d.session = 'in';
        d.setupDone = true;
        d.workspaces.C.ch = 'general';
        d.ws.step = undefined;
      });
      toast(`Workspace ${n || 'ready'}${list.length ? ` · ${list.length} invites sent` : ''}`);
      router.push(ROUTES.channels);
      return;
    }
    if (saving) return;
    setSaving(true);
    let newOrg: string | null = null;
    if (!created) {
      const { error: err, id } = await createOrganisation({ name: w.name, slug, tz: w.tz, size: w.size, use: w.use, accent, website: w.website ?? '', allowDomain: false });
      if (err || !id) {
        setSaving(false);
        toast(err || 'Couldn’t create the workspace. Try again');
        return;
      }
      newOrg = id;
      madeIt.current = true;
      // open the new workspace (not the one you came from, nor an agency you're a client of: those stay in the rail)
      preferOrg(id);
      preferClientView(null);
      // the new workspace's details may now replace the form's
      setMakingAnother(false);
      // if anything below fails, a retry only sends the invites
      ws((x) => {
        x.step = 'invite';
      });
    }
    // the owner's profile starts from their email; they can change it any time from their profile
    let acc = await currentAccount(true);
    if (acc && !acc.onboarded) {
      await saveProfile({ name: acc.name.trim() || acc.email.split('@')[0], title: '' });
      acc = await currentAccount(true);
    }
    const id = acc?.workspace?.id ?? newOrg;
    setSaving(false);
    update((d) => {
      if (acc) applyAccount(d, acc);
      d.workspaces.C.ch = 'general';
      d.ws.step = undefined;
      d.ws.invites = [];
    });
    // straight into #general; the logo and the invite emails finish in the background
    router.push(ROUTES.channels);
    toast(`Workspace ${n} is ready${id && list.length ? ` · sending ${list.length} invite${list.length === 1 ? '' : 's'}` : ''}`);
    if (newOrg && logoFile)
      void uploadLogo(newOrg, logoFile).then((r) => {
        if (r.error || !r.url) return toast((r.error ?? 'Couldn’t upload the logo') + '. You can add it later from Workspace settings');
        update((d) => {
          d.ws.logo = r.url!;
        });
      });
    if (id && list.length)
      void Promise.all(list.map((e) => sendInvite(id, e, { role }).then((r) => r.ok, () => false))).then((res) => {
        const failed = res.filter((ok) => !ok).length;
        toast(
          failed
            ? `${failed} invite email${failed === 1 ? '' : 's'} couldn’t be sent. Use Invite people to try again`
            : `${res.length} invite${res.length === 1 ? '' : 's'} sent`,
        );
      });
  };

  return (
    <AuthFrame
      wide
      team={setupTeam({
        name: w.name,
        you: s.me.name || s.email,
        photo: PEOPLE.AH?.photo ?? s.google?.picture ?? null,
        invites: [...new Set([...w.invites, ...typedInvites])],
      })}
      top={s.email ? <>Signed in as {s.email}</> : null}
    >
      {!inviting ? (
        <>
          <p className="acct-step">Step 2 of 3</p>
          <h1 ref={headRef} tabIndex={-1}>
            Set up your workspace
          </h1>
          <p className="sub">Name it and pick a few defaults. You can change all of this later in Workspace settings.</p>

          {!created && orgs.length > 0 && (
            <div className="card">
              <div className="ct">
                <b>Your team is already on Seek</b>
              </div>
              {orgs.map((o) => (
                <div key={o.id} className="trow" style={{ alignItems: 'center' }}>
                  <span className="joinorg">
                    <OrgMark name={o.name} logo={o.logo} size={36} />
                    <span>
                      <b>{o.name}</b>
                      <small>
                        {o.slug}.seek.app · {o.members} {o.members === 1 ? 'person' : 'people'} · anyone at @{domain} can join
                      </small>
                    </span>
                  </span>
                  <button type="button" className="btn sm pri" disabled={saving} onClick={() => void joinOrg(o.id, o.name)}>
                    Join
                  </button>
                </div>
              ))}
              <small style={{ color: 'var(--sb)' }}>Or create a new workspace below.</small>
            </div>
          )}

          {!created && (
            <>
              <div
                className="wslogo"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  pickLogo(e.dataTransfer.files?.[0]);
                }}
              >
                  <OrgMark name={w.name} logo={logo} size={40} color={accent} />
                  <div className="t">
                    <b>
                      Workspace logo <span>(optional)</span>
                    </b>
                    <small>PNG, JPG or WebP, up to 2 MB</small>
                  </div>
                  <div className="a">
                      <button type="button" className="btn sm" onClick={() => fileRef.current?.click()}>
                        {logo ? 'Change' : 'Upload logo'}
                      </button>
                      {logo && (
                        <button
                          type="button"
                          className="btn sm ghost"
                          onClick={() => {
                            setLogoFile(null);
                            setPreview(null);
                            ws((x) => {
                              x.logo = undefined;
                            });
                          }}
                        >
                          Remove
                        </button>
                      )}
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(e) => {
                      pickLogo(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
              </div>
                <div className="fld">
                  <label htmlFor="wsn">Workspace name</label>
                  <input
                    className="inp"
                    id="wsn"
                    placeholder="e.g. Convertt"
                    autoComplete="organization"
                    maxLength={50}
                    value={w.name}
                    onChange={(e) =>
                      ws((x) => {
                        x.name = e.target.value;
                      })
                    }
                  />
                  <em className="mono" style={{ color: free === false ? 'var(--red)' : free ? 'var(--ok)' : undefined }}>
                    {slug || 'your-team'}.seek.app
                    {backendOn && slug ? (!/^[a-z0-9]{2,40}$/.test(slug) ? ' · use at least 2 letters' : free === null ? ' · checking…' : free ? ' · available' : ' · taken, try another name') : ''}
                  </em>
                </div>
              <div className="grid2 wsrow2">
                <div className="fld">
                  <label htmlFor="wtz">Time zone</label>
                  <TimeZoneSelect
                    id="wtz"
                    value={w.tz}
                    onChange={(v) =>
                      ws((x) => {
                        x.tz = v;
                      })
                    }
                  />
                  <em>For working hours and Focus.</em>
                </div>
              <div className="fld">
                <label>Team size</label>
                <div className="chips seg">
                  {SIZES.map((z) => (
                    <button
                      key={z}
                      type="button"
                      aria-pressed={w.size === z}
                      className={'chip' + (w.size === z ? ' on' : '')}
                      onClick={() =>
                        ws((x) => {
                          x.size = z;
                        })
                      }
                    >
                      {z}
                    </button>
                  ))}
                </div>
                <em>Sets your starting defaults.</em>
              </div>
              </div>
            </>
          )}
          <button
            type="button"
            className="btn lg pri"
            disabled={saving}
            onClick={() => {
              if (detailsOk()) setView('invite');
            }}
          >
            Continue
          </button>
        </>
      ) : (
        <>
          {!created && (
            <button type="button" className="acct-back" onClick={() => setView('details')} disabled={saving}>
              <Ic n="back" size={14} /> Workspace details
            </button>
          )}
          <p className="acct-step">Step 3 of 3 · Invite your team</p>
          <h1 ref={headRef} tabIndex={-1}>
            Invite your team
          </h1>
          <p className="sub">
            {w.name.trim() ? `Bring your teammates into ${w.name.trim()}.` : 'Bring your teammates in.'} Each person gets an email invite.
          </p>
          <div className="fld">
            <label htmlFor="invIn">Email addresses</label>
            <div className="tagin auth-chips">
              {w.invites.map((e, i) => (
                <span key={e}>
                  <i className={'auth-av ' + toneFor(e)} aria-hidden="true">
                    {facesInitials(e)}
                  </i>
                  {e}
                  <button
                    type="button"
                    aria-label={'Remove ' + e}
                    onClick={() =>
                      ws((x) => {
                        x.invites.splice(i, 1);
                      })
                    }
                  >
                    <Ic n="close" size={16} />
                  </button>
                </span>
              ))}
              <input
                id="invIn"
                type="email"
                placeholder="Add email, press Enter"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                onPaste={(e) => {
                  const t = e.clipboardData.getData('text');
                  if (/[\s,;]/.test(t.trim())) {
                    e.preventDefault();
                    addInvites(t);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addInvites(invite);
                  }
                }}
                onBlur={() => invite.trim() && addInvites(invite)}
              />
            </div>
            <em>Separate with commas or paste a list.</em>
          </div>
          <div className="fld">
            <span className="cp-lbl" id="invRole">
              Role
            </span>
            <div className="chips seg auth-seg" role="group" aria-labelledby="invRole">
              {(
                [
                  ['member', 'Member'],
                  ['admin', 'Admin'],
                ] as const
              ).map(([k, l]) => (
                <button key={k} type="button" aria-pressed={role === k} className={'chip' + (role === k ? ' on' : '')} onClick={() => setRole(k)}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          <button type="button" className="btn lg pri" onClick={() => void submit()} disabled={saving}>
            {saving
              ? 'Setting up your workspace…'
              : inviteCount
                ? `Send ${inviteCount} invite${inviteCount === 1 ? '' : 's'}`
                : created
                  ? 'Continue to #general'
                  : 'Create workspace'}
          </button>
          <button type="button" className="btn lg" onClick={() => void submit(true)} disabled={saving}>
            Skip for now
          </button>
          <p className="fine">You can also invite people later.</p>
        </>
      )}
    </AuthFrame>
  );
}

/** This computer's time zone as a saved label, e.g. "Karachi (GMT+5)" (see lib/seek/zones.ts). */
const guessZone = () => guessZoneLabel();

/**
 * Welcome: where invite emails land (their Join button) and where everyone sets up their profile once, after
 * their first sign-in. Invited people then go straight into their team's #general; people who signed up on
 * their own go on to set up a workspace.
 *
 * Clients get their own version: the agency's name and logo, "<inviter> invited you to <space>", and their name on
 * the same screen. The invite's Join button signs them in with one click (token_hash, like team invites); older
 * client invites and copied invite links carry no one-time code, so those email a 6-digit code instead.
 */
export function WelcomePage() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const [phase, setPhase] = useState<'loading' | 'join' | 'code' | 'profile'>('loading');
  const [invite, setInvite] = useState<{ workspace: string; invitedBy: string; logo: string | null } | null>(null);
  const [hasWorkspace, setHasWorkspace] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [title, setTitle] = useState('');
  // this computer's time zone until your saved one loads
  const [tz, setTz] = useState('');
  useEffect(() => setTz((t) => t || guessZone()), []);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useCountdown();
  const token = useRef<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  // a client's invite: their agency, their space and who invited them (before sign-in when the link names the space)
  const [clientJoin, setClientJoin] = useState(false);
  const [cinv, setCinv] = useState<ClientInvite | null>(null);
  const [codeSent, setCodeSent] = useState(false);
  // the client chose to type the code from their invite email (no new email is sent)
  const [codeFromInvite, setCodeFromInvite] = useState(false);
  // the name typed on the client screen, read after sign-in finishes
  const nameRef = useRef('');
  nameRef.current = name;

  /** Emails a client a fresh 6-digit sign-in code (their link had none, or it expired). */
  const emailCode = async (to: string) => {
    if (!isEmail(to)) return;
    setBusy(true);
    const err = await sendCode(to);
    setBusy(false);
    const n = waitSeconds(err);
    if (n) setWait(n);
    else if (!err) setWait(RESEND_AFTER);
    if (err && !n) toast(err);
    setCodeSent(!err || !!n);
  };

  /** A client's name is saved to their profile, then their portal opens. */
  const finishClient = async (n: string, acc: Account) => {
    setBusy(true);
    const err = await saveProfile({ name: n, title: title.trim() || acc.title, timeZone: acc.timeZone || guessZone() });
    const fresh = err ? null : await currentAccount(true);
    setBusy(false);
    if (err || !fresh) {
      toast(err || 'Couldn’t save your name. Try again');
      setName(n);
      setPhase('profile');
      return;
    }
    update((d) => applyAccount(d, fresh));
    const sp = fresh.clientSpaces[0];
    toast(sp ? 'Welcome to ' + sp.name : 'Welcome');
    router.replace(ROUTES.clients);
  };

  /** Signed in: set up the profile, or carry on if that's already done. */
  const toProfile = async (acc: Account) => {
    if (!acc.workspace && !acc.clientSpaces.length) {
      router.replace(ROUTES.setup);
      return;
    }
    if (acc.onboarded) {
      router.replace(homeOf(acc));
      return;
    }
    const client = !acc.workspace ? acc.clientSpaces[0] : undefined;
    if (client) {
      // the agency and the space from the account, when the link didn't name them
      setCinv((c) => c ?? { space: client.name, project: client.project, agency: client.agency, agencyLogo: client.agencyLogo, agencyAccent: client.agencyAccent ?? null, invitedBy: client.invitedBy, name: '' });
      setClientJoin(true);
      setEmail(acc.email);
      // they typed their name on the invite screen: save it and open their space
      const typed = nameRef.current.trim();
      if (typed) {
        await finishClient(typed, acc);
        return;
      }
      setName(acc.name);
      setTitle(acc.title);
      setPhase('profile');
      return;
    }
    // someone on a team (even if also a client somewhere) sets up their profile for the team
    setClientJoin(false);
    setHasWorkspace(!!acc.workspace);
    if (acc.workspace) {
      const inv = await myInvite().catch(() => null);
      // joined with an invite link (no email invite): just the workspace
      setInvite({ workspace: inv?.workspace ?? acc.workspace.name, invitedBy: inv?.invitedBy ?? '', logo: acc.workspace.logo });
    } else setInvite(null);
    setEmail(acc.email);
    setName(acc.name);
    setTitle(acc.title);
    // your saved zone, else this computer's
    setTz(acc.timeZone || guessZone());
    setPhase('profile');
  };

  const started = useRef(false);
  useEffect(() => {
    // once only: the first run takes the one-time link out of the address bar
    if (started.current) return;
    started.current = true;
    (async () => {
      if (!backendOn) {
        setName(s.me.name);
        setTitle(s.me.title);
        setPhase('profile');
        return;
      }
      const q = new URLSearchParams(location.search);
      // an invite to someone who already has an account: open the workspace they were invited to
      const org = q.get('org');
      if (org) preferOrg(org);
      const em = (q.get('email') ?? '').trim();
      setEmail(em);
      const th = q.get('token_hash');
      const client = !!q.get('client');
      if (client) {
        setClientJoin(true);
        // the agency, the space and who invited them, before they sign in (only for an email invited to that space)
        void clientInviteInfo(q.get('space') ?? '', em)
          .then((info) => {
            if (!info) return;
            setCinv(info);
            setName((n) => n || info.name);
          })
          .catch(() => {});
      }
      if (client && !th) {
        const signedInAlready = await currentAccount().catch(() => null);
        if (!signedInAlready) {
          history.replaceState(null, '', location.pathname);
          setPhase('code');
          // an older client invite or a copied invite link has no one-time code: email a sign-in code now
          await emailCode(em);
          return;
        }
      }
      if (th) {
        // keep the one-time link out of the address bar and history
        token.current = th;
        history.replaceState(null, '', location.pathname);
        setPhase('join');
        return;
      }
      const acc = await currentAccount(!!org).catch(() => null);
      if (!acc) router.replace(ROUTES.signin);
      else {
        update((d) => applyAccount(d, acc));
        await toProfile(acc);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const signedIn = async (acc: Account) => {
    update((d) => applyAccount(d, acc));
    await toProfile(acc);
  };

  const needName = () => {
    if (clientJoin && !name.trim()) {
      toast('Enter your name');
      document.getElementById('cjn')?.focus();
      return true;
    }
    return false;
  };

  const join = async () => {
    if (busy || needName()) return;
    if (!token.current) {
      setPhase('code');
      return;
    }
    setBusy(true);
    const { error, account } = await acceptInviteLink(token.current);
    setBusy(false);
    if (!error && account) {
      await signedIn(account);
      return;
    }
    token.current = null;
    setPhase('code');
    if (clientJoin) {
      // the link was already used or has expired: a fresh code by email
      toast('That link has expired. We’re emailing you a new code');
      await emailCode(email.trim());
      return;
    }
    // the same email also has a 6-digit code, so no new email is needed
    toast('Enter the 6-digit code from your invite email');
  };

  const verify = async (typed?: string) => {
    const code = typed ?? [...(formRef.current?.querySelectorAll<HTMLInputElement>('.codes input') ?? [])].map((x) => x.value).join('');
    if (!isEmail(email.trim())) {
      toast('Enter the email address the invite was sent to');
      return;
    }
    if (code.length < 6) {
      toast('Enter all 6 digits');
      return;
    }
    if (busy || needName()) return;
    setBusy(true);
    const { error, account } = await verifyCode(email.trim(), code, 'invite');
    setBusy(false);
    if (error || !account) {
      toast(error || 'Couldn’t sign you in. Try again');
      return;
    }
    await signedIn(account);
  };

  const finish = async () => {
    const n = name.trim();
    if (!n) {
      toast('Enter your name');
      return;
    }
    if (busy) return;
    if (!backendOn) {
      setMe(n);
      update((d) => {
        d.me = { ...d.me, name: n, title: title.trim(), tz };
      });
      toast('Profile saved');
      router.push(ROUTES.channels);
      return;
    }
    if (clientJoin) {
      const acc = await currentAccount().catch(() => null);
      if (acc) await finishClient(n, acc);
      else router.replace(ROUTES.signin);
      return;
    }
    setBusy(true);
    const err = await saveProfile({ name: n, title: title.trim(), timeZone: tz });
    const acc = err ? null : await currentAccount(true);
    setBusy(false);
    if (err || !acc) {
      toast(err || 'Couldn’t save your profile. Try again');
      return;
    }
    update((d) => {
      applyAccount(d, acc);
      if (acc.workspace) d.workspaces.C.ch = 'general';
    });
    toast(invite ? `Welcome to ${invite.workspace}` : 'Profile saved');
    router.push(homeOf(acc));
  };

  const ws = invite?.workspace;

  // ---- the client's screen: their agency, who invited them, their name, then one button
  if (clientJoin) {
    const agency = cinv?.agency ?? '';
    const accent = usableAccent(cinv?.agencyAccent);
    const space = cinv?.space ?? '';
    const headline = cinv ? (cinv.invitedBy ? `${cinv.invitedBy} invited you to ${space}` : `You’re invited to ${space}`) : 'Welcome to your project space';
    // the agency's colour drives the primary button and its focus ring (as a token, so dark mode keeps it too)
    const btnStyle = accent ? ({ '--v': accent } as React.CSSProperties) : undefined;
    return (
      <AuthFrame
        colRef={formRef}
        top={email && phase === 'profile' ? <>Signed in as {email}</> : null}
        team={clientTeam({ agency, inviter: cinv?.invitedBy ?? '', space, name, logo: cinv?.agencyLogo })}
      >
            {phase === 'loading' ? (
              <p className="acct-loading" role="status">Loading…</p>
            ) : (
              <form
                className="acct-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (phase === 'join') void join();
                  else if (phase === 'code') void verify();
                  else void finish();
                }}
              >
                <div className="acct-org">
                  <OrgMark name={agency || space || 'S'} logo={cinv?.agencyLogo} size={32} color={accent ?? undefined} />
                  {agency && <b>{agency}</b>}
                </div>
                <h1>{headline}</h1>
                <p className="sub">
                  {phase === 'join'
                    ? 'Tell the team your name, then join. No password needed.'
                    : phase === 'profile'
                      ? 'Last step: how should the team address you?'
                      : codeFromInvite && !codeSent
                        ? 'Enter the 6-digit code from your invite email.'
                        : busy && !codeSent
                        ? 'Sending your sign-in code…'
                        : codeSent
                          ? 'Enter the 6-digit code we just emailed you' + (isEmail(email) ? ' at ' + email : '') + '.'
                          : 'Enter your email and we’ll send you a 6-digit sign-in code.'}
                </p>
                <div className="fld">
                  <label htmlFor="cjn">Your name</label>
                  <input id="cjn" className="inp" autoComplete="name" placeholder="e.g. Jane Doe" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoFocus={!name} />
                  <em>This is how {agency ? 'the ' + agency + ' team' : 'the team'} will see you.</em>
                </div>
                {phase === 'code' && (
                  <>
                    {!isEmail(email) && (
                      <div className="fld">
                        <label htmlFor="wem2">Your email</label>
                        <input id="wem2" className="inp" type="email" autoComplete="email" required aria-required="true" value={email} onChange={(e) => setEmail(e.target.value)} />
                      </div>
                    )}
                    <CodeInput onComplete={(c) => void verify(c)} label="Sign-in code" />
                  </>
                )}
                <button type="submit" className="btn lg pri" style={btnStyle} disabled={busy}>
                  {busy ? 'Opening…' : phase === 'join' && space ? `Join ${space}` : 'Open my space'}
                </button>
                {phase === 'join' && (
                  <p className="fine">
                    <button
                      type="button"
                      className="linkbtn"
                      onClick={() => {
                        setCodeFromInvite(true);
                        setPhase('code');
                      }}
                    >
                      Use the code from the email instead
                    </button>
                  </p>
                )}
                {phase === 'code' && isEmail(email) && <Resend email={email} wait={wait} setWait={setWait} />}
                {phase === 'code' && !codeSent && !codeFromInvite && !busy && (
                  <button type="button" className="btn lg" disabled={busy || !isEmail(email) || wait > 0} onClick={() => void emailCode(email.trim())}>
                    Email me a code
                  </button>
                )}
                {phase === 'code' && <p className="fine">No password needed. If the code isn’t there within a minute, check your spam folder.</p>}
              </form>
            )}
      </AuthFrame>
    );
  }

  return (
    <AuthFrame
      colRef={formRef}
      wide={phase === 'profile'}
      top={email && phase === 'profile' ? <>Signed in as {email}</> : null}
      team={phase === 'profile' ? welcomeTeam({ name, title, tz, photo: PEOPLE.AH?.photo ?? null, workspace: ws, sample: !backendOn }) : undefined}
    >
          {phase === 'loading' && <p className="acct-loading" role="status">Loading…</p>}

          {phase === 'join' && (
            <>
              <h1>You’re invited to Seek</h1>
              <p className="sub">
                Join your team on Seek
                {email ? (
                  <>
                    {' '}
                    as <b>{email}</b>
                  </>
                ) : null}
                . No password needed.
              </p>
              <button type="button" className="btn lg pri" onClick={join} disabled={busy}>
                {busy ? 'Joining…' : 'Join now'}
              </button>
              <p className="fine">
                Next, you’ll set up your profile. ·{' '}
                <button type="button" className="linkbtn" onClick={() => setPhase('code')}>
                  Use the code from the email instead
                </button>
              </p>
            </>
          )}

          {phase === 'code' && (
            <>
              <h1>Enter your code</h1>
              <p className="sub">Your invite email has a 6-digit code under the Join button. Enter it here.</p>
              {!isEmail(email) && (
                <div className="fld">
                  <label htmlFor="wem">Your email</label>
                  <input id="wem" className="inp" type="email" autoComplete="email" required aria-required="true" value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
              )}
              <CodeInput onComplete={(c) => void verify(c)} />
              <button type="button" className="btn lg pri" onClick={() => void verify()} disabled={busy}>
                {busy ? 'Checking…' : 'Join'}
              </button>
              {isEmail(email) && <Resend email={email} wait={wait} setWait={setWait} />}
            </>
          )}

          {phase === 'profile' && (
            <>
              {ws && (
                <div className="acct-org">
                  <OrgMark name={ws} logo={invite?.logo} size={32} />
                  <b>{ws}</b>
                </div>
              )}
              <p className="acct-step">Step 2 of {hasWorkspace ? 2 : 3}</p>
              <h1>Set up your profile</h1>
              <p className="sub">{invite ? `This is how you'll appear to ${invite.invitedBy || 'your teammates'} and the rest of ${invite.workspace}.` : 'This is how you’ll appear to your team.'}</p>
              <form
                style={{ display: 'contents' }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void finish();
                }}
              >
                <div className="fld">
                  <label htmlFor="pn">Full name</label>
                  <input id="pn" className="inp" autoComplete="name" placeholder="e.g. Momna Khan" value={name} onChange={(e) => setName(e.target.value)} autoFocus />
                </div>
                <div className="grid2">
                  <div className="fld">
                    <label htmlFor="pt">
                      What you do <span style={{ color: 'var(--sb)', fontWeight: 400 }}>(optional)</span>
                    </label>
                    <input id="pt" className="inp" autoComplete="organization-title" placeholder="e.g. Designer" value={title} onChange={(e) => setTitle(e.target.value)} />
                  </div>
                  <div className="fld">
                    <label htmlFor="ptz">Time zone</label>
                    <TimeZoneSelect id="ptz" value={tz} onChange={setTz} />
                  </div>
                </div>
                <button type="submit" className="btn lg pri" disabled={busy}>
                  {busy ? 'Saving…' : hasWorkspace ? `Continue to ${ws ?? 'your workspace'}` : 'Continue'}
                </button>
              </form>
              <p className="fine">Only people in your workspace can see your profile.</p>
            </>
          )}
    </AuthFrame>
  );
}

/**
 * Join with an invite link (/join?c=…): shows the workspace, then email → 6-digit code → join.
 * People who are already signed in join with one click. New people set up their profile next.
 */
export function JoinPage() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const [phase, setPhase] = useState<'loading' | 'bad' | 'join' | 'email' | 'code'>('loading');
  const [org, setOrg] = useState<{ name: string; logo: string | null; members: number } | null>(null);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useCountdown();
  const code = useRef('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const c = new URLSearchParams(location.search).get('c') ?? '';
      code.current = c;
      if (!backendOn) {
        setOrg({ name: s.ws.name || 'Convertt', logo: null, members: 4 });
        setPhase('email');
        return;
      }
      if (!c) {
        setPhase('bad');
        return;
      }
      const [info, acc] = await Promise.all([joinInfo(c).catch(() => null), currentAccount().catch(() => null)]);
      if (!info) {
        setPhase('bad');
        return;
      }
      setOrg(info);
      if (acc) {
        setEmail(acc.email);
        setPhase('join');
      } else setPhase('email');
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /** Signed in: join, then set up a profile (new people) or open the team's channels. */
  const joinNow = async () => {
    if (!backendOn) {
      update((d) => {
        d.session = 'profile';
      });
      router.push(ROUTES.welcome);
      return;
    }
    setBusy(true);
    const { error, account } = await joinByCode(code.current);
    setBusy(false);
    if (error || !account) {
      toast(error || 'Couldn’t join. Try again');
      if (error?.includes('isn’t valid')) setPhase('bad');
      return;
    }
    update((d) => {
      applyAccount(d, account);
      d.workspaces.C.ch = 'general';
    });
    if (account.onboarded) toast(`Welcome to ${org?.name ?? 'the team'}`);
    router.replace(account.onboarded ? ROUTES.channels : ROUTES.welcome);
  };

  const sendTo = async () => {
    const v = email.trim();
    if (!isEmail(v)) {
      toast('Enter a valid email');
      return;
    }
    if (backendOn) {
      setBusy(true);
      const err = await sendCode(v);
      setBusy(false);
      const n = waitSeconds(err);
      if (err && !n) {
        toast(err);
        return;
      }
      setWait(n || RESEND_AFTER);
      if (n) toast('We already sent you a code. Enter it below');
    }
    setPhase('code');
  };

  const verify = async (typed: string) => {
    if (!backendOn) {
      await joinNow();
      return;
    }
    if (busy) return;
    setBusy(true);
    const { error, account } = await verifyCode(email.trim(), typed);
    setBusy(false);
    if (error || !account) {
      toast(error || 'Couldn’t sign you in. Try again');
      return;
    }
    await joinNow();
  };

  const name = org?.name ?? 'your team';
  const orgCard = org && (
    <div className="acct-org">
      <OrgMark name={org.name} logo={org.logo} size={32} />
      <span>
        <b>{org.name}</b>
        <small>
          {org.members} {org.members === 1 ? 'person' : 'people'} on Seek
        </small>
      </span>
    </div>
  );

  return (
    <AuthFrame
      team={phase === 'bad' ? undefined : joinTeam({ name: org?.name ?? '', logo: org?.logo ?? null, members: org?.members ?? 1 })}
      top={phase === 'join' && email ? <>Signed in as {email}</> : null}
    >
          {phase === 'loading' && <p className="acct-loading" role="status">Loading…</p>}

          {phase === 'bad' && (
            <>
              <h1>This invite link doesn’t work</h1>
              <p className="sub">The invite link is wrong or has been reset. Ask your team for a new one.</p>
              <button type="button" className="btn lg" onClick={() => router.push(ROUTES.signin)}>
                Sign in
              </button>
            </>
          )}

          {phase === 'join' && (
            <>
              {orgCard}
              <h1>Join {name}</h1>
              <p className="sub">
                You’re signed in as <b>{email}</b>.
              </p>
              <button type="button" className="btn lg pri" onClick={joinNow} disabled={busy}>
                {busy ? 'Joining…' : `Join ${name}`}
              </button>
            </>
          )}

          {phase === 'email' && (
            <form
              style={{ display: 'contents' }}
              onSubmit={(e) => {
                e.preventDefault();
                void sendTo();
              }}
            >
              {orgCard}
              <h1>Join {name}</h1>
              <p className="sub">Enter your email and we’ll send you a 6-digit code to confirm it’s you.</p>
              <div className="fld">
                <label htmlFor="jem">Work email</label>
                <input id="jem" className="inp" type="email" autoComplete="email" required aria-required="true" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus />
              </div>
              <button type="submit" className="btn lg pri" disabled={busy}>
                {busy ? 'Sending code…' : 'Continue'}
              </button>
              <p className="fine">Next, you’ll set up your profile.</p>
            </form>
          )}

          {phase === 'code' && (
            <>
              <button type="button" className="acct-back" onClick={() => setPhase('email')}>
                <Ic n="back" size={14} /> Change email
              </button>
              <h1>Check your email</h1>
              <p className="sub">
                Enter the 6-digit code we sent to <b>{email}</b>. You’ll join as soon as it’s right.
              </p>
              <CodeInput onComplete={(c) => void verify(c)} />
              <p className="acct-status" aria-live="polite">{busy ? 'Checking…' : ''}</p>
              <Resend email={email} wait={wait} setWait={setWait} />
            </>
          )}
    </AuthFrame>
  );
}
