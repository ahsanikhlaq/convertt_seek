'use client';

import { testEmail } from '@/lib/seek/push';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { backendOn, removeAvatar, saveProfile, signInMethods, signOut, signOutOthers, uploadAvatar } from '@/lib/seek/backend';
import { PEOPLE, THEMES, type Mode } from '@/lib/seek/data';
import { density, enterSends, msgSize, setDensity, setEnterSends, setMsgSize, setShowPreviews, showPreviews, type Density, type MsgSize } from '@/lib/seek/prefs';
import { ROUTES } from '@/lib/seek/routes';
import { setMe, useSeek } from '@/lib/seek/store';
import { ConfirmDialog } from '../Dialogs';
import { PauseSelect } from '../PauseSelect';
import { AlsoNotify, ChannelExceptions, DesktopBanners, DevicePush, Keywords, ReplyReminders, Schedule, WhatToNotify } from '../NotifySettings';
import { usePopovers } from '../Popovers';
import { ClientRail, MainHeader, Shell } from '../Shell';
import { SoundSettings } from '../SoundSettings';
import { Avatar, Seg, Switch, Tile, type TileTint } from '../ui';
import { Ic, StatusMark, type IconKey } from '../icons';

/**
 * Account settings: everything about you that isn't in the quick profile panel, laid out like a desktop app's
 * preferences (a section list on the left, grouped setting rows on the right; a scrolling strip on phones).
 * Most settings are saved to your account (they follow you to other devices); "Messages & media" are per device.
 */
const TABS = [
  ['profile', 'Profile', 'Your name, photo and working hours, as teammates see them.', 'user'],
  ['notifications', 'Notifications', 'What notifies you, keywords, schedule and sounds.', 'bell'],
  ['messages', 'Messages & media', 'How the message box and pictures behave on this device.', 'message'],
  ['appearance', 'Appearance', 'Light or dark, and your colours.', 'palette'],
  ['region', 'Language & region', 'Your time zone, for your local time and reminders.', 'globe'],
  ['security', 'Account & security', 'How you sign in, and the devices you are signed in on.', 'lock'],
] as const;
type Tab = (typeof TABS)[number][0];

/** The section list's groups, as in a desktop app's preferences sidebar. */
const NAV_GROUPS: [string, Tab[]][] = [
  ['Account', ['profile']],
  ['Preferences', ['notifications', 'messages', 'appearance', 'region']],
  ['Privacy & security', ['security']],
];

/** A group of settings (macOS-style inset grouped list): a small label, then a rounded card of rows. */
function Group({ title, desc, children, pad }: { title?: string; desc?: React.ReactNode; children: React.ReactNode; pad?: boolean }) {
  return (
    <section className="sgrp">
      {title && (
        <header>
          <h3>{title}</h3>
          {desc && <p>{desc}</p>}
        </header>
      )}
      <div className={'sbox' + (pad ? ' pad' : '')}>{children}</div>
    </section>
  );
}

/** One setting: icon tile, label and helper on the left, the control on the right (stacked on narrow screens). */
function Row({ label, hint, htmlFor, children, wide, icon, tint }: { label: React.ReactNode; hint?: React.ReactNode; htmlFor?: string; children?: React.ReactNode; wide?: boolean; icon?: IconKey; tint?: TileTint }) {
  return (
    <div className={'srow' + (wide ? ' wide' : '')}>
      {icon && <Tile n={icon} t={tint} />}
      <div className="srow-l">
        {htmlFor ? <label htmlFor={htmlFor}>{label}</label> : <b>{label}</b>}
        {hint && <small>{hint}</small>}
      </div>
      {children && <div className="srow-c">{children}</div>}
    </div>
  );
}

export function AccountPage() {
  const { s, setUI } = useSeek();
  const router = useRouter();
  const q = useSearchParams();
  const tab = (TABS.find((t) => t[0] === q.get('tab'))?.[0] ?? 'profile') as Tab;
  const cur = TABS.find((t) => t[0] === tab)!;
  const go = (t: Tab) => {
    router.replace(ROUTES.account + '?tab=' + t, { scroll: false });
    setUI({ sideOpen: false });
  };
  // keep the open section in view on narrow screens, where the list becomes a sideways strip
  useEffect(() => {
    document.querySelector('.set-nav [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    document.querySelector('.setpg')?.scrollTo({ top: 0 });
    document.querySelector('.set-main')?.scrollTo({ top: 0 });
  }, [tab]);
  // arrow keys move between sections, as in any tab list
  const onKey = (e: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t[0] === tab);
    const next = TABS[(i + step + TABS.length) % TABS.length][0];
    go(next);
    document.getElementById('at-' + next)?.focus();
  };
  return (
    <Shell active="account" side={null} wide rail={s.session === 'client' ? <ClientRail /> : undefined}>
      <MainHeader
        className="dkh"
        title={
          <span className="mtl">
            <Ic n="settings" size={16} />
            Account settings
          </span>
        }
        sub={cur[1]}
      />
      <div className="pg setpg">
        <div className="set">
          <aside className="set-side">
            <div className="set-me">
              <Avatar k="AH" size={32} />
              <span>
                <b>{s.me.name}</b>
                <small>{s.me.email}</small>
              </span>
            </div>
            <nav className="set-nav" role="tablist" aria-label="Account settings" aria-orientation="vertical" onKeyDown={onKey}>
              {NAV_GROUPS.map(([g, keys]) => (
                <div key={g} className="set-ng" role="presentation">
                  <span className="set-glbl" aria-hidden="true">
                    {g}
                  </span>
                  {keys.map((k) => {
                    const [, l, , icon] = TABS.find((t) => t[0] === k)!;
                    return (
                      <button
                        key={k}
                        type="button"
                        role="tab"
                        id={'at-' + k}
                        aria-selected={tab === k}
                        aria-controls="acct-panel"
                        tabIndex={tab === k ? 0 : -1}
                        className={tab === k ? 'on' : ''}
                        onClick={() => go(k)}
                      >
                        <Ic n={icon} size={16} />
                        <span>{l}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
          </aside>
          <div className="set-main acct" role="tabpanel" id="acct-panel" aria-labelledby={'at-' + tab} aria-describedby="acct-desc">
            <p className="set-desc" id="acct-desc">
              {cur[2]}
            </p>
            {tab === 'profile' && <ProfileTab />}
            {tab === 'notifications' && <NotificationsTab />}
            {tab === 'messages' && <MessagesTab />}
            {tab === 'appearance' && <AppearanceTab />}
            {tab === 'region' && <RegionTab />}
            {tab === 'security' && <SecurityTab />}
          </div>
        </div>
      </div>
    </Shell>
  );
}

function ProfileTab() {
  const { s, update, toast } = useSeek();
  const [name, setName] = useState(s.me.name);
  const [title, setTitle] = useState(s.me.title);
  const [pronouns, setPronouns] = useState(s.me.pronouns ?? '');
  const [hours, setHours] = useState(s.me.workHours ?? '09:00–18:00');
  const [busy, setBusy] = useState(false);
  const photoIn = useRef<HTMLInputElement>(null);
  const hasPhoto = !!PEOPLE.AH?.photo;
  const changed = name !== s.me.name || title !== s.me.title || pronouns !== (s.me.pronouns ?? '') || hours !== (s.me.workHours ?? '09:00–18:00');
  const discard = () => {
    setName(s.me.name);
    setTitle(s.me.title);
    setPronouns(s.me.pronouns ?? '');
    setHours(s.me.workHours ?? '09:00–18:00');
  };

  const photo = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type) || f.size > 5 * 1024 * 1024) return toast('Choose a PNG, JPG or WebP image up to 5 MB');
    setBusy(true);
    const r = await uploadAvatar(f);
    setBusy(false);
    if (r.error || !r.url) return toast(r.error ?? 'Couldn’t upload the photo');
    PEOPLE.AH = { ...PEOPLE.AH, photo: r.url };
    update(() => {});
    toast('Photo updated');
  };
  const dropPhoto = async () => {
    setBusy(true);
    const err = await removeAvatar();
    setBusy(false);
    if (err) return toast(err);
    PEOPLE.AH = { ...PEOPLE.AH, photo: undefined };
    update(() => {});
    toast('Photo removed');
  };
  const save = async () => {
    const n = name.trim() || s.me.name;
    const ti = title.trim();
    if (backendOn) {
      setBusy(true);
      const err = await saveProfile({ name: n, title: ti, pronouns: pronouns.trim(), workHours: hours.trim() || '09:00–18:00', onboarded: true });
      setBusy(false);
      if (err) return toast(err);
    }
    setMe(n);
    update((d) => {
      d.me.name = n;
      d.me.title = ti;
      d.me.pronouns = pronouns.trim();
      d.me.workHours = hours.trim() || '09:00–18:00';
    });
    toast('Profile saved');
  };

  return (
    <>
      <Group>
        <div className="srow sphoto">
          <Avatar k="AH" size={72} />
          <div className="srow-l">
            <b>{s.me.name}</b>
            {s.me.title && <span className="sp-title">{s.me.title}</span>}
            <span className="sp-st">
              <StatusMark k={s.status.k} />
              {s.status.t}
            </span>
            <small>Profile photo · {backendOn ? 'PNG, JPG or WebP, up to 5 MB.' : 'Photos need a signed-in account.'}</small>
          </div>
          {backendOn && (
            <div className="srow-c">
              {hasPhoto && (
                <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void dropPhoto()}>
                  Remove
                </button>
              )}
              <button type="button" className="btn sm" disabled={busy} onClick={() => photoIn.current?.click()}>
                {hasPhoto ? 'Change photo' : 'Upload photo'}
              </button>
            </div>
          )}
          <input
            ref={photoIn}
            type="file"
            hidden
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              void photo(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </Group>
      <Group title="About you" desc="Shown on your profile card and next to your messages.">
        <Row label="Display name" htmlFor="ac-n" icon="user" tint="blue">
          <input className="inp" id="ac-n" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </Row>
        <Row label="Title" htmlFor="ac-t" icon="bookmark" tint="v">
          <input className="inp" id="ac-t" maxLength={80} placeholder="e.g. Account lead" value={title} onChange={(e) => setTitle(e.target.value)} />
        </Row>
        <Row label="Pronouns" htmlFor="ac-p" icon="smile" tint="pink">
          <input className="inp" id="ac-p" maxLength={30} placeholder="e.g. she/her" value={pronouns} onChange={(e) => setPronouns(e.target.value)} />
        </Row>
        <Row label="Working hours" htmlFor="ac-h" hint="Shown to teammates, so they know when you'll reply." icon="clock" tint="green">
          <input className="inp" id="ac-h" maxLength={40} value={hours} onChange={(e) => setHours(e.target.value)} />
        </Row>
      </Group>
      <div className={'set-save' + (changed ? ' dirty' : '')}>
        <span role="status">{busy ? 'Saving…' : changed ? 'You have unsaved changes' : 'All changes saved'}</span>
        {/* Save and Discard show only once something has changed */}
        {changed && (
          <>
            <button type="button" className="btn ghost" disabled={busy} onClick={discard}>
              Discard
            </button>
            <button type="button" className="btn pri" disabled={busy} onClick={() => void save()}>
              Save changes
            </button>
          </>
        )}
      </div>
    </>
  );
}

function NotificationsTab() {
  const { s, update, toast } = useSeek();
  const [email, setEmail] = useState<'instant' | 'daily' | 'off'>(s.me.notifyEmail ?? 'instant');
  const saveEmail = async (v: typeof email) => {
    setEmail(v);
    if (backendOn) {
      const err = await saveProfile({ name: s.me.name, title: s.me.title, notifyEmail: v, onboarded: true });
      if (err) return toast(err);
    }
    update((d) => {
      d.me.notifyEmail = v;
    });
    toast('Email notifications saved');
  };
  return (
    <>
      <Group>
        <PauseSelect id="ac-pause" variant="row" />
      </Group>
      <Group title="Notify me about" pad>
        <WhatToNotify />
      </Group>
      <Group title="Also notify me about">
        <AlsoNotify />
      </Group>
      <Group title="Keywords" pad>
        <Keywords />
      </Group>
      <Group title="Notification schedule">
        <Schedule />
      </Group>
      {backendOn && (
        <Group title="Phone and desktop">
          <DevicePush />
        </Group>
      )}
      <Group title="Desktop notifications">
        <DesktopBanners />
      </Group>
      <Group title="Sound" pad>
        <SoundSettings bare />
      </Group>
      {s.session === 'in' && (
        <Group title="Channel-specific notifications" desc="Exceptions to your default for single channels. You can also change it with the bell in the channel header." pad>
          <ChannelExceptions />
        </Group>
      )}
      <Group title="Email">
        <Row
          label="Email me about notifications"
          htmlFor="ac-e"
          icon="mail"
          tint="blue"
          hint={<>Sent to {s.me.email}, only for direct messages, mentions, replies and client messages you haven’t read. Several at once come as one email. Paused and outside your schedule: no email.</>}
        >
          <select id="ac-e" className="inp" value={email} onChange={(e) => void saveEmail(e.target.value as typeof email)}>
            <option value="instant">When I’m away (unread for 10 minutes)</option>
            <option value="daily">Once a day (a summary at 9:00)</option>
            <option value="off">Never</option>
          </select>
        </Row>
        <ReplyReminders />
        {backendOn && (
          <Row label="Test email" hint="Check that emails reach your inbox." icon="send" tint="grey">
            <button
              type="button"
              className="btn sm"
              onClick={async () => {
                toast('Sending…');
                const r = await testEmail();
                toast(r.error ?? 'Test email sent to ' + r.to + '. Check your inbox (and spam)');
              }}
            >
              <Ic n="mail" size={14} /> Send a test email
            </button>
          </Row>
        )}
      </Group>
    </>
  );
}

function MessagesTab() {
  const { toast } = useSeek();
  const [enter, setEnter] = useState(true);
  const [prev, setPrev] = useState(true);
  useEffect(() => {
    setEnter(enterSends());
    setPrev(showPreviews());
  }, []);
  return (
    <Group title="On this device">
      <Row
        label="When I press Enter"
        htmlFor="ac-enter"
        icon="keyboard"
        tint="grey"
        hint={
          enter ? (
            <>
              <kbd>Shift</kbd> + <kbd>Enter</kbd> starts a new line
            </>
          ) : (
            <>
              <kbd>Ctrl/⌘</kbd> + <kbd>Enter</kbd> sends
            </>
          )
        }
      >
        <select
          id="ac-enter"
          className="inp"
          value={enter ? 'send' : 'line'}
          onChange={(e) => {
            const on = e.target.value === 'send';
            setEnter(on);
            setEnterSends(on);
            toast(on ? 'Enter sends your message' : 'Ctrl/⌘ + Enter sends your message');
          }}
        >
          <option value="send">Send the message (Shift + Enter for a new line)</option>
          <option value="line">Start a new line (Ctrl/⌘ + Enter sends)</option>
        </select>
      </Row>
      <Row label="Show picture previews" hint="Off: pictures show as file cards you click to open." icon="image" tint="teal">
        <Switch
          on={prev}
          label="Show picture previews"
          onClick={() => {
            setPrev(!prev);
            setShowPreviews(!prev);
            toast(prev ? 'Picture previews off' : 'Picture previews on');
          }}
        />
      </Row>
    </Group>
  );
}

/** A tiny drawing of the app window in light or dark (half of each for System). */
function MiniWindow({ mode }: { mode: Mode }) {
  return (
    <span className={'thm-win ' + mode} aria-hidden="true">
      <span className="thm-bar">
        <i />
        <i />
        <i />
      </span>
      <span className="thm-body">
        <span className="thm-side" />
        <span className="thm-main">
          <i />
          <i />
          <i className="acc" />
        </span>
      </span>
    </span>
  );
}

const MODES: [Mode, string][] = [
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['system', 'System'],
];

function AppearanceTab() {
  const { s, update, toast } = useSeek();
  const pop = usePopovers();
  const [size, setSize] = useState<MsgSize>('m');
  const [dens, setDens] = useState<Density>('comfy');
  useEffect(() => {
    setSize(msgSize());
    setDens(density());
  }, []);
  const setMode = (k: Mode) => {
    update((d) => {
      d.mode = k;
    });
    toast(k === 'system' ? 'Appearance follows your device' : k === 'dark' ? 'Dark mode on' : 'Light mode on');
  };
  // the theme picker is a radio group: arrow keys move between Light, Dark and System
  const modeKeys = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = Math.max(0, MODES.findIndex((m) => m[0] === s.mode));
    const next = MODES[(i + step + MODES.length) % MODES.length][0];
    setMode(next);
    e.currentTarget.querySelector<HTMLButtonElement>(`[data-m="${next}"]`)?.focus();
  };
  return (
    <>
      <Group title="Theme">
        <div className="thm-pick" role="radiogroup" aria-label="Appearance" onKeyDown={modeKeys}>
          {MODES.map(([k, l]) => (
            <button key={k} type="button" role="radio" data-m={k} aria-checked={s.mode === k} tabIndex={s.mode === k ? 0 : -1} className={'thm' + (s.mode === k ? ' on' : '')} onClick={() => s.mode !== k && setMode(k)}>
              <MiniWindow mode={k} />
              <span className="thm-l">{l}</span>
            </button>
          ))}
        </div>
      </Group>
      <Group title="Colours" desc="Saved to your account, so they follow you to other devices.">
        <Row label="Accent colour" hint="Buttons, highlights and links." icon="palette" tint="v">
          <div className="sw-acc" role="radiogroup" aria-label="Accent colour">
            {THEMES.acc.map(([n, h]) => (
              <button
                key={h}
                type="button"
                role="radio"
                aria-checked={s.theme.acc === h}
                aria-label={n}
                title={n}
                className={s.theme.acc === h ? 'on' : undefined}
                style={{ background: h }}
                onClick={() =>
                  update((d) => {
                    d.theme = { ...d.theme, acc: h };
                  })
                }
              />
            ))}
          </div>
        </Row>
        <Row label="Theme & branding" hint="Sidebar and page colours, or your own." icon="system" tint="pink">
          <button type="button" className="btn sm" onClick={(e) => pop.toggleTheme(e.currentTarget)}>
            Customise…
          </button>
        </Row>
      </Group>
      <Group title="Messages on this device">
        <Row label="Text size" hint="Messages and the message box." icon="type" tint="blue">
          <Seg<MsgSize>
            label="Text size"
            value={size}
            options={[
              ['s', 'Small'],
              ['m', 'Default'],
              ['l', 'Large'],
            ]}
            onPick={(v) => {
              setSize(v);
              setMsgSize(v);
            }}
          />
        </Row>
        <Row label="Density" hint="Compact fits more messages on screen." icon="list" tint="grey">
          <Seg<Density>
            label="Density"
            value={dens}
            options={[
              ['comfy', 'Comfortable'],
              ['compact', 'Compact'],
            ]}
            onPick={(v) => {
              setDens(v);
              setDensity(v);
            }}
          />
        </Row>
      </Group>
    </>
  );
}

const zones = (): string[] => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  } catch {
    return [];
  }
};

function RegionTab() {
  const { s, update, toast } = useSeek();
  const here = typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : '';
  const list = zones();
  const all = list.includes(s.me.tz) || !s.me.tz ? list : [s.me.tz, ...list];
  const [tz, setTz] = useState(s.me.tz || here);
  const save = async (v: string) => {
    setTz(v);
    if (backendOn) {
      const err = await saveProfile({ name: s.me.name, title: s.me.title, timeZone: v, onboarded: true });
      if (err) return toast(err);
    }
    update((d) => {
      d.me.tz = v;
    });
    toast('Time zone saved');
  };
  const time = (() => {
    try {
      return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: tz });
    } catch {
      return '';
    }
  })();
  return (
    <Group>
      <Row icon="globe" tint="blue" label="Time zone" htmlFor="ac-tz" hint={(time ? 'It’s ' + time + ' for you. ' : '') + 'Teammates see your local time, and reminders and scheduled messages use it.'}>
        {all.length ? (
          <select id="ac-tz" className="inp" value={tz} onChange={(e) => void save(e.target.value)}>
            {all.map((z) => (
              <option key={z} value={z}>
                {z.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        ) : (
          <input id="ac-tz" className="inp" value={tz} onChange={(e) => setTz(e.target.value)} onBlur={() => void save(tz)} />
        )}
      </Row>
      {here && here !== tz && (
        <Row icon="monitor" tint="grey" label="This computer's time zone" hint={here.replace(/_/g, ' ')}>
          <button type="button" className="btn sm" onClick={() => void save(here)}>
            Use it
          </button>
        </Row>
      )}
    </Group>
  );
}

function SecurityTab() {
  const { s, update, toast } = useSeek();
  const router = useRouter();
  const [methods, setMethods] = useState<string[] | null>(null);
  const [confirm, setConfirm] = useState<'others' | null>(null);
  useEffect(() => {
    if (backendOn) void signInMethods().then(setMethods);
  }, []);
  const out = async () => {
    if (backendOn) await signOut();
    update((d) => {
      d.session = 'out';
    });
    router.push(ROUTES.signin);
    toast('Signed out');
  };
  return (
    <>
      <Group title="Sign-in">
        <Row label="Email" icon="mail" tint="blue">
          <span className="sval">{s.me.email}</span>
        </Row>
        <Row label="Signs in with" icon="shield" tint="green">
          <span className="sval">{backendOn ? (methods ? methods.join(' or ') || 'Email code' : '…') : 'Email code'}</span>
        </Row>
        <Row label="Password" icon="lock" tint="grey" hint="Seek emails you a 6-digit code, so there's no password to steal.">
          <span className="sval">None</span>
        </Row>
      </Group>
      <Group title="Devices" desc="Lost a laptop or used a shared computer? Sign out everywhere except here.">
        {backendOn && (
          <Row label="Other devices" icon="monitor" tint="amber" hint="Every other browser and app will need a new email code.">
            <button type="button" className="btn sm" onClick={() => setConfirm('others')}>
              Sign out of other devices
            </button>
          </Row>
        )}
        <Row label="This device" icon="back" tint="red" hint="Sign out of Seek here.">
          <button type="button" className="btn sm danger" onClick={() => void out()}>
            Sign out
          </button>
        </Row>
      </Group>
      {confirm === 'others' && (
        <ConfirmDialog
          title="Sign out of other devices?"
          body="Every other browser and app signed in as you will need a new email code. You stay signed in here."
          confirm="Sign out others"
          onCancel={() => setConfirm(null)}
          onConfirm={async () => {
            setConfirm(null);
            const err = await signOutOthers();
            toast(err ?? 'Signed out of your other devices');
          }}
        />
      )}
    </>
  );
}
