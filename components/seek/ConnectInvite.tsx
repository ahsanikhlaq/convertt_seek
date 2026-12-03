'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Building2, UserPlus } from 'lucide-react';
import { backendOn, currentAccount, sendInvite } from '@/lib/seek/backend';
import {
  activeShareLink,
  createShareLink,
  expiresLabel,
  INVITE_DAYS,
  listChannelInvites,
  revokeShareLink,
  type ShareLink,
  NOTE_MAX,
  resendChannelInvite,
  revokeChannelInvite,
  sendChannelInvites,
  type ChannelInvite,
  type SendResult,
} from '@/lib/seek/connect';
import { isEmail } from '@/lib/seek/format';
import { useSeek } from '@/lib/seek/store';
import { Modal, useConfirm } from './Dialogs';
import { copyText } from './InviteDialog';
import { Ic } from './icons';

/**
 * Add people to a project channel (a client space), step for step like Slack Connect, in Seek's colours:
 *   1. Add people to #channel: emails as chips ("Invite <email>" as you type)
 *   2. This person looks new: are they from an external organization (invite to just this channel) or yours
 *      (a teammate invite to the workspace, then done)
 *   3. Channel permissions: Post and invite, or Only post
 *   4. Ready to invite? An optional note and a preview of the email they'll get
 *   5. Done: who was invited, and what each can do
 * From step 1, "Share link" opens the channel's share link instead (one per channel, 14 days, like Slack Connect):
 * create it (the team picks its permission), copy it, replace it or turn it off.
 * A client who may "post and invite" gets the same dialog without steps 2 and 3: they invite their own coworkers,
 * who may invite too. Sending goes through lib/seek/connect.ts (simulated in demo mode).
 */

type Step = 'add' | 'org' | 'perm' | 'ready' | 'done' | 'link';
type TeamResult = { email: string; ok: boolean; message: string };

const MAX_PEOPLE = 20; // the seek-invite function takes up to 20 emails per send
const plural = (n: number) => (n === 1 ? 'person' : 'people');
const permLabel = (canInvite: boolean) => (canInvite ? 'Can post & invite' : 'Can only post');

/** Lucide icons Seek's icon set (./icons) doesn't carry, drawn the same way (stroke 1.8, class "lic"). */
export function AddPeopleIc({ size = 16 }: { size?: number }) {
  return <UserPlus size={size} strokeWidth={1.8} className="lic" aria-hidden="true" />;
}
function BuildingIc({ size = 16 }: { size?: number }) {
  return <Building2 size={size} strokeWidth={1.8} className="lic" aria-hidden="true" />;
}

/** WCAG contrast of white text on a hex colour (same rule as the email: the agency colour only when readable). */
function whiteContrast(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * ch(n >> 16) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
  return 1.05 / (l + 0.05);
}
const buttonColour = (hex: string | null | undefined) => (hex && /^#[0-9a-fA-F]{6}$/.test(hex) && whiteContrast(hex) >= 4.5 ? hex : '');

export function ConnectInvite({
  spaceId,
  handle,
  agency,
  agencyLogo,
  client,
  onClose,
  onSent,
  onManage,
  onSkip,
}: {
  spaceId: string;
  /** the channel's handle, without the "#" */
  handle: string;
  /** the agency that owns the channel (its name is in the email) */
  agency: string;
  agencyLogo?: string | null;
  /** a client inviting their own coworkers: no organization or permission steps, and they may invite too */
  client?: boolean;
  onClose: () => void;
  /** after invitations went out (to reload the channel's invitations) */
  onSent?: (results: SendResult[]) => void;
  /** "Manage invitations" on the last step (the People tab's invitations) */
  onManage?: () => void;
  /** shows "Skip for now" on the first step (right after a channel is created) */
  onSkip?: () => void;
}) {
  const { s, toast } = useSeek();
  const [step, setStep] = useState<Step>('add');
  const [emails, setEmails] = useState<string[]>([]);
  const [q, setQ] = useState('');
  const [org, setOrg] = useState<'external' | 'ours'>('external');
  const [canInvite, setCanInvite] = useState(true);
  const [note, setNote] = useState('');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<SendResult[] | null>(null);
  const [teamResults, setTeamResults] = useState<TeamResult[] | null>(null);
  // share link: the active one (undefined while loading), the URL just created (only known right then), its permission
  const [link, setLink] = useState<ShareLink | null | undefined>(undefined);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [linkInvite, setLinkInvite] = useState(true);
  const linkInput = useRef<HTMLInputElement>(null);
  const [ask, confirmDialog] = useConfirm();
  const uid = useId();
  const body = useRef<HTMLDivElement>(null);
  const doneBtn = useRef<HTMLButtonElement>(null);

  const me = s.me.name.trim() || (s.me.email || s.email || '').split('@')[0] || 'Someone';
  const myEmail = (s.me.email || s.email || '').toLowerCase();
  const typed = q.trim().toLowerCase();
  const suggest = isEmail(typed) && !emails.includes(typed) ? typed : null;
  const title = client ? `Invite your coworkers to #${handle}` : `Add people to #${handle}`;

  // each step starts on its first field (the Modal only focuses the first one when it opens)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (step === 'done') doneBtn.current?.focus();
    else {
      // the chosen radio first (Back keeps your choice), else the first field
      const el = body.current?.querySelector<HTMLElement>('input:checked') ?? body.current?.querySelector<HTMLElement>('input, textarea, button');
      el?.focus();
    }
  }, [step]);

  /** Adds every valid email in the text as a chip; anything else stays in the box. */
  const addFrom = (raw: string, loud = false) => {
    const parts = raw.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
    if (!parts.length) return;
    const bad = parts.filter((x) => !isEmail(x));
    const good = [...new Set(parts.filter((x) => isEmail(x) && !emails.includes(x)))];
    const room = MAX_PEOPLE - emails.length;
    if (good.length > room) toast(`Up to ${MAX_PEOPLE} people at a time`);
    if (good.length && room > 0) setEmails([...emails, ...good.slice(0, room)]);
    if (bad.length && loud) toast('Type a full email address, like james@acme.com');
    setQ(bad.join(' '));
  };

  // ---------------------------------------------------------------- share link
  const openLink = () => {
    setLink(undefined);
    setLinkUrl(null);
    setStep('link');
    void activeShareLink(spaceId).then((l) => {
      setLink(l);
      if (l) setLinkInvite(l.canInvite);
      // the step's fields only appear once this is known
      requestAnimationFrame(() => body.current?.querySelector<HTMLElement>('input:checked, button')?.focus());
    });
  };

  const makeLink = async () => {
    if (busy) return;
    setBusy(true);
    const r = await createShareLink(spaceId, client ? true : linkInvite);
    const l = r.url ? await activeShareLink(spaceId) : null;
    setBusy(false);
    if (!r.url) {
      toast(r.error ?? 'Couldn’t create the link. Try again');
      return;
    }
    setLinkUrl(r.url);
    setLink(l ?? { id: '', canInvite: client ? true : linkInvite, expiresAt: new Date(Date.now() + INVITE_DAYS * 864e5).toISOString(), uses: 0, createdBy: null });
    requestAnimationFrame(() => linkInput.current?.select());
  };

  const copyLink = async () => {
    if (!linkUrl) return;
    toast((await copyText(linkUrl)) ? 'Link copied' : 'Couldn’t copy the link. Select it and copy it yourself');
  };

  const deactivateLink = async () => {
    if (busy) return;
    if (!(await ask({ title: 'Deactivate link?', body: 'People who haven’t joined yet can’t use it any more.', confirm: 'Deactivate', danger: true }))) return;
    setBusy(true);
    const err = await revokeShareLink(spaceId);
    setBusy(false);
    if (err) {
      toast(err);
      return;
    }
    setLink(null);
    setLinkUrl(null);
    toast('Link deactivated');
  };

  const back = () => setStep(step === 'link' ? 'add' : step === 'org' ? 'add' : step === 'perm' ? 'org' : step === 'ready' ? (client ? 'add' : 'perm') : 'add');

  /** "Your organization": a teammate invite to the workspace for each email, then the last step. */
  const inviteTeammates = async () => {
    setBusy(true);
    let out: TeamResult[];
    if (!backendOn) {
      await new Promise((r) => setTimeout(r, 400));
      out = emails.map((email) => ({ email, ok: true, message: '' }));
    } else {
      const ws = s.orgId ?? (await currentAccount())?.workspace?.id ?? null;
      if (!ws) {
        setBusy(false);
        toast('Couldn’t find your workspace. Reload and try again');
        return;
      }
      out = [];
      for (const email of emails) {
        const r = await sendInvite(ws, email);
        out.push({ email, ok: r.ok, message: r.message });
      }
    }
    setBusy(false);
    setTeamResults(out);
    setStep('done');
  };

  const send = async () => {
    if (busy || !emails.length) return;
    setBusy(true);
    const r = await sendChannelInvites(spaceId, emails, client ? true : canInvite, note.trim().slice(0, NOTE_MAX));
    setBusy(false);
    if (r.error && !r.results.length) {
      toast(r.error);
      return;
    }
    setResults(r.results);
    setStep('done');
    onSent?.(r.results);
  };

  const next = () => {
    if (step === 'add') {
      if (!emails.length) return;
      setStep(client ? 'ready' : 'org');
    } else if (step === 'org') {
      if (org === 'ours') void inviteTeammates();
      else setStep('perm');
    } else if (step === 'perm') setStep('ready');
    else if (step === 'ready') void send();
  };

  // ---------------------------------------------------------------- the steps
  let content: React.ReactNode;
  let footer: React.ReactNode;
  const backBtn = (
    <button type="button" className="btn" onClick={back} disabled={busy}>
      Back
    </button>
  );

  if (step === 'add') {
    const listId = uid + '-list';
    content = (
      <div className="mb cx">
        <div className="fld">
          <label htmlFor={uid + '-q'} className="sr-only">
            Email addresses
          </label>
          <div className="tagin cx-tagin" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
            {emails.map((e) => (
              <span key={e} className="cx-chip">
                <Ic n="send" size={13} />
                {e}
                <button type="button" aria-label={'Remove ' + e} onClick={() => setEmails(emails.filter((x) => x !== e))}>
                  <Ic n="close" size={14} />
                </button>
              </span>
            ))}
            <input
              id={uid + '-q'}
              type="text"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              role="combobox"
              aria-expanded={!!suggest}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={suggest ? listId + '-0' : undefined}
              aria-describedby={uid + '-hint'}
              placeholder={emails.length ? '' : client ? 'ex. james@yourcompany.com' : 'ex. Nathalie, or james@acme.com'}
              value={q}
              onChange={(e) => {
                const v = e.target.value;
                // a comma, semicolon or space after an email makes it a chip, like pressing Enter
                if (/[,;\s]$/.test(v) && v.trim()) addFrom(v);
                else setQ(v);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (q.trim()) addFrom(q, true);
                  else if (emails.length) next();
                } else if (e.key === 'Backspace' && !q && emails.length) setEmails(emails.slice(0, -1));
              }}
              onPaste={(e) => {
                const t = e.clipboardData.getData('text');
                if (/[\s,;]/.test(t.trim())) {
                  e.preventDefault();
                  addFrom(q + ' ' + t);
                }
              }}
            />
          </div>
          <div id={listId} role="listbox" aria-label="Suggestions" className="cx-sug">
            {suggest && (
              <div
                id={listId + '-0'}
                role="option"
                aria-selected="true"
                className="cx-opt"
                // keeps focus in the box, so Enter and typing carry on
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => addFrom(suggest)}
              >
                <span className="cx-opt-ic">
                  <Ic n="send" size={15} />
                </span>
                <span>
                  Invite <b>{suggest}</b>
                </span>
              </div>
            )}
            {!suggest && typed && !isEmail(typed) && !emails.includes(typed) && (
              <div className="cx-opt dim" aria-hidden="true">
                <span className="cx-opt-ic">
                  <Ic n="mail" size={15} />
                </span>
                <span>Type their full email address to invite them</span>
              </div>
            )}
          </div>
        </div>
        <p id={uid + '-hint'} className="cx-foot">
          {client ? (
            <>Type your coworkers’ email addresses above. They’ll join #{handle} with you.</>
          ) : (
            <>
              <b>Working with a client?</b> Simply type their email above.
            </>
          )}
        </p>
      </div>
    );
    footer = (
      <>
        {onSkip && (
          <button type="button" className="btn ghost cx-skip" onClick={onSkip}>
            Skip for now
          </button>
        )}
        {/* the agency only: a client's link would replace the one the agency shared */}
        {!client && (
          <button type="button" className="btn cx-link-open" onClick={openLink}>
            <Ic n="link" size={15} /> Share link
          </button>
        )}
        <button type="button" className="btn pri" disabled={!emails.length} onClick={next}>
          Add
        </button>
      </>
    );
  } else if (step === 'link') {
    const uses = link?.uses ?? 0;
    content = (
      <div className="mb cx">
        <p className="cx-foot">Anyone with the link can join this channel after confirming their email. It works for {INVITE_DAYS} days.</p>
        {link === undefined ? (
          <p className="cx-foot" role="status">
            Checking for an active link…
          </p>
        ) : linkUrl && link ? (
          <div className="cx-link-box">
            <div className="fld">
              <label htmlFor={uid + '-url'}>Link to #{handle}</label>
              <div className="cx-link-row">
                <input ref={linkInput} id={uid + '-url'} className="inp cx-link-url" type="text" readOnly value={linkUrl} onFocus={(e) => e.currentTarget.select()} />
                <button type="button" className="btn pri" onClick={() => void copyLink()}>
                  <Ic n="copy" size={15} /> Copy link
                </button>
              </div>
            </div>
            <p className="cx-link-meta">
              <Ic n="clock" size={14} /> {expiresLabel(link.expiresAt)} · {permLabel(link.canInvite)}
            </p>
            <p className="cx-link-meta mu">Copy it now: for your security it’s only shown once. You can always create a new one.</p>
            <button type="button" className="linkbtn cx-link-off" onClick={() => void deactivateLink()} disabled={busy}>
              Deactivate link
            </button>
          </div>
        ) : (
          <>
            {link && (
              <div className="cx-link-box">
                <p className="cx-link-state" aria-live="polite">
                  <span className="cx-link-dot" aria-hidden="true" />
                  A link is active · {expiresLabel(link.expiresAt).toLowerCase()} · {uses ? `used ${uses} time${uses === 1 ? '' : 's'}` : 'not used yet'}
                </p>
                <p className="cx-link-meta mu">Creating a new link replaces it: the old one stops working.</p>
                <button type="button" className="linkbtn cx-link-off" onClick={() => void deactivateLink()} disabled={busy}>
                  Deactivate
                </button>
              </div>
            )}
            {!client && (
              <fieldset className="cx-perms">
                <legend>People who join with this link can:</legend>
                <label className={'cx-perm' + (linkInvite ? ' on' : '')}>
                  <input type="radio" name={uid + '-lperm'} checked={linkInvite} onChange={() => setLinkInvite(true)} />
                  <span>
                    <b>Post and invite</b>
                    <small>Includes full access to the channel, and they can invite their coworkers.</small>
                  </span>
                </label>
                <label className={'cx-perm' + (!linkInvite ? ' on' : '')}>
                  <input type="radio" name={uid + '-lperm'} checked={!linkInvite} onChange={() => setLinkInvite(false)} />
                  <span>
                    <b>Only post</b>
                    <small>They can’t invite their coworkers.</small>
                  </span>
                </label>
              </fieldset>
            )}
          </>
        )}
      </div>
    );
    footer = (
      <>
        {backBtn}
        {linkUrl ? (
          <button type="button" className="btn pri" onClick={onClose}>
            Done
          </button>
        ) : (
          <button type="button" className="btn pri" disabled={busy || link === undefined} onClick={() => void makeLink()}>
            {busy ? 'Creating…' : link ? 'Create new link' : 'Create link'}
          </button>
        )}
      </>
    );
  } else if (step === 'org') {
    content = (
      <div className="mb cx">
        <div>
          <p className="cx-lead">{emails.length === 1 ? 'This person looks new:' : 'These people look new:'}</p>
          <ul className="cx-emails">
            {emails.map((e) => (
              <li key={e}>
                <span className="av cx-ini" aria-hidden="true">
                  {e[0]?.toUpperCase()}
                </span>
                {e}
              </li>
            ))}
          </ul>
        </div>
        <fieldset className="cx-cards">
          <legend>Are they from…</legend>
          <label className={'cx-card' + (org === 'external' ? ' on' : '')}>
            <OrgPicture external />
            <span className="cx-card-t">
              <input type="radio" name={uid + '-org'} checked={org === 'external'} onChange={() => setOrg('external')} />
              <span>
                <b>An external organization</b>
                <small>Send an invitation to just this channel.</small>
              </span>
            </span>
          </label>
          <label className={'cx-card' + (org === 'ours' ? ' on' : '')}>
            <OrgPicture />
            <span className="cx-card-t">
              <input type="radio" name={uid + '-org'} checked={org === 'ours'} onChange={() => setOrg('ours')} />
              <span>
                <b>Your organization</b>
                <small>Add them directly to {agency}</small>
              </span>
            </span>
          </label>
        </fieldset>
      </div>
    );
    footer = (
      <>
        {backBtn}
        <button type="button" className="btn pri" disabled={busy} onClick={next}>
          {busy ? 'Inviting…' : 'Next'}
        </button>
      </>
    );
  } else if (step === 'perm') {
    content = (
      <div className="mb cx">
        <p className="cx-lead">
          {emails.length === 1 ? (
            <>
              <b>{emails[0]}</b> is from an external organization that isn’t in this channel yet, so you need to set permissions.
            </>
          ) : (
            <>These people are from an external organization that isn’t in this channel yet, so you need to set permissions.</>
          )}
        </p>
        <fieldset className="cx-perms">
          <legend>External people from this organization can:</legend>
          <label className={'cx-perm' + (canInvite ? ' on' : '')}>
            <input type="radio" name={uid + '-perm'} checked={canInvite} onChange={() => setCanInvite(true)} />
            <span>
              <b>Post and invite</b>
              <small>Includes full access to the channel. After you’re done collaborating, they’ll keep a copy of the channel history.</small>
            </span>
          </label>
          <label className={'cx-perm' + (!canInvite ? ' on' : '')}>
            <input type="radio" name={uid + '-perm'} checked={!canInvite} onChange={() => setCanInvite(false)} />
            <span>
              <b>Only post</b>
              <small>They can’t invite their coworkers.</small>
            </span>
          </label>
        </fieldset>
      </div>
    );
    footer = (
      <>
        {backBtn}
        <button type="button" className="btn pri" onClick={next}>
          Next
        </button>
      </>
    );
  } else if (step === 'ready') {
    const left = NOTE_MAX - note.length;
    content = (
      <div className="mb cx">
        <div className="cx-from">
          <span className="cx-from-ic">
            <BuildingIc size={18} />
          </span>
          <span>
            <b>{client ? 'From your company:' : 'From another company:'}</b> {emails.join(', ')}
          </span>
        </div>
        <div className="fld">
          <label htmlFor={uid + '-note'}>
            Add a note <span className="cx-opt-l">(optional)</span>
          </label>
          <div className="cx-note">
            <textarea
              id={uid + '-note'}
              className="inp"
              rows={3}
              maxLength={NOTE_MAX}
              placeholder="Ex. Let’s use this channel for…"
              aria-describedby={uid + '-left'}
              value={note}
              onChange={(e) => setNote(e.target.value.slice(0, NOTE_MAX))}
            />
            <span id={uid + '-left'} className={'cx-count' + (left < 40 ? ' low' : '')}>
              <span className="sr-only">Characters left: </span>
              {left}
            </span>
          </div>
        </div>
        <button type="button" className="linkbtn cx-prev-t" aria-expanded={preview} onClick={() => setPreview((p) => !p)}>
          <Ic n={preview ? 'caret' : 'chevron'} size={14} /> {preview ? 'Hide email preview' : 'Show email preview'}
        </button>
        {preview && (
          <EmailPreview
            inviter={me}
            inviterEmail={myEmail}
            agency={agency}
            logo={agencyLogo && /^https:\/\//.test(agencyLogo) ? agencyLogo : ''}
            accent={buttonColour(s.ws.accent)}
            handle={handle}
            note={note.trim()}
            to={emails}
          />
        )}
      </div>
    );
    footer = (
      <>
        {backBtn}
        <button type="button" className="btn pri" disabled={busy} onClick={next}>
          {busy ? 'Sending…' : 'Send Invitation'}
        </button>
      </>
    );
  } else {
    // done: the channel invitations, or the teammate invites ("Your organization")
    const team = !!teamResults;
    const sent = team ? teamResults!.filter((r) => r.ok).length : (results ?? []).filter((r) => r.status === 'sent').length;
    content = (
      <div className="mb cx cx-done">
        <Envelope failed={!sent} />
        <h3 className="cx-done-h" aria-live="polite">
          {sent
            ? `You’ve invited ${sent} ${plural(sent)} to ${team ? agency : '#' + handle}`
            : team
              ? 'Nobody was invited'
              : 'No invitations were sent'}
        </h3>
        <ul className="cx-res">
          {team
            ? teamResults!.map((r) => (
                <li key={r.email}>
                  <span className="av cx-ini" aria-hidden="true">
                    {r.email[0]?.toUpperCase()}
                  </span>
                  <span className="x">
                    <b>{r.email}</b>
                    <small className={r.ok ? '' : 'bad'}>{r.ok ? `Invited to ${agency}` : r.message}</small>
                  </span>
                </li>
              ))
            : (results ?? []).map((r) => (
                <li key={r.email}>
                  <span className="av cx-ini" aria-hidden="true">
                    {r.email[0]?.toUpperCase()}
                  </span>
                  <span className="x">
                    <b>{r.email}</b>
                    <small className={r.status === 'sent' ? '' : r.status === 'failed' ? 'bad' : 'mu'}>
                      {r.status === 'sent'
                        ? permLabel(client ? true : canInvite)
                        : r.status === 'member'
                          ? 'Already in this channel'
                          : r.status === 'team'
                            ? client
                              ? `Is on the ${agency} team`
                              : 'Is on your team'
                            : r.status === 'self'
                              ? 'That’s you'
                              : 'Not sent' + (r.error ? ': ' + r.error : '')}
                    </small>
                  </span>
                </li>
              ))}
        </ul>
        {!team && (results ?? []).some((r) => r.status === 'failed' && r.id) && (
          <p className="cx-done-note">The invitation is saved. Once the email problem is fixed, press Resend under Manage invitations; nobody has to type the address again.</p>
        )}
      </div>
    );
    footer = (
      <>
        {!team && onManage && (
          <button type="button" className="linkbtn cx-manage" onClick={onManage}>
            Manage invitations
          </button>
        )}
        <button ref={doneBtn} type="button" className="btn pri" onClick={onClose}>
          Done
        </button>
      </>
    );
  }

  return (
    <Modal
      title={step === 'perm' ? 'Channel permissions' : step === 'ready' ? 'Ready to invite?' : step === 'link' ? `Share a link to #${handle}` : title}
      icon={
        <span className="cx-mk" aria-hidden="true">
          {step === 'perm' ? <Ic n="shield" size={16} /> : step === 'ready' ? <Ic n="send" size={16} /> : step === 'link' ? <Ic n="link" size={16} /> : <AddPeopleIc size={16} />}
        </span>
      }
      onClose={onClose}
      width={560}
      footer={footer}
    >
      <div ref={body} className="cx-step">
        {content}
      </div>
      {confirmDialog}
    </Modal>
  );
}

/** The two "Are they from…" pictures: two companies meeting in one channel, or one company. */
function OrgPicture({ external }: { external?: boolean }) {
  return (
    <svg className="cx-pic" viewBox="0 0 200 84" aria-hidden="true" focusable="false">
      <rect x="0" y="0" width="200" height="84" rx="10" className="cx-pic-bg" />
      {external ? (
        <>
          <g className="cx-pic-a">
            <rect x="30" y="26" width="40" height="40" rx="6" />
            <path d="M40 38h6M54 38h6M40 48h6M54 48h6M46 66v-8h8v8" />
          </g>
          <g className="cx-pic-b">
            <rect x="130" y="20" width="40" height="46" rx="6" />
            <path d="M140 32h6M154 32h6M140 42h6M154 42h6M146 66v-8h8v8" />
          </g>
          <path className="cx-pic-l" d="M76 46h48" strokeDasharray="4 5" />
          <circle className="cx-pic-dot" cx="100" cy="46" r="9" />
          <text x="100" y="50.5" textAnchor="middle" className="cx-pic-h">
            #
          </text>
        </>
      ) : (
        <g className="cx-pic-a">
          <rect x="72" y="16" width="56" height="52" rx="7" />
          <path d="M84 30h8M108 30h8M84 42h8M108 42h8M96 68v-10h8v10" />
        </g>
      )}
    </svg>
  );
}

/** The last step's picture: an envelope on its way (green tick), or, when nothing was sent, a red "!" and no motion lines. */
function Envelope({ failed }: { failed?: boolean }) {
  return (
    <svg className="cx-env" viewBox="0 0 160 100" aria-hidden="true" focusable="false">
      <circle cx="80" cy="52" r="46" className="cx-env-bg" />
      <rect x="42" y="30" width="76" height="50" rx="6" className="cx-env-b" />
      <path d="M44 33l36 26 36-26" className="cx-env-f" />
      <path d="M44 78l26-20M116 78l-26-20" className="cx-env-f" />
      {failed ? (
        <>
          <circle cx="116" cy="32" r="12" className="cx-env-bad" />
          <path d="M116 25v9M116 38.5v.5" className="cx-env-ck" />
        </>
      ) : (
        <>
          <circle cx="116" cy="32" r="12" className="cx-env-ok" />
          <path d="M110.5 32.5l4 4 7-8" className="cx-env-ck" />
          <path d="M18 40h14M12 52h18M20 64h10" className="cx-env-m" />
        </>
      )}
    </svg>
  );
}

/** The invitation email as the invited person sees it (mirrors inviteEmail() in supabase/functions/seek-invite). */
function EmailPreview({
  inviter,
  inviterEmail,
  agency,
  logo,
  accent,
  handle,
  note,
  to,
}: {
  inviter: string;
  inviterEmail: string;
  agency: string;
  logo: string;
  accent: string;
  handle: string;
  note: string;
  to: string[];
}) {
  const btn = accent || '#4b154a';
  return (
    <section className="cx-mail" aria-label="Email preview">
      <div className="cx-mail-hd">
        <b>The team at {agency} wants to work together</b>
        <small>
          <span>To:</span> {to.join(', ')}
        </small>
        <small>
          <span>Subject:</span> {inviter} invited you to work together in Seek
        </small>
      </div>
      <div className="cx-mail-b">
        <div className="cx-mail-brand">
          <i>S</i>
          <span>
            <b>seek</b>
            <small>by Convertt</small>
          </span>
        </div>
        <div className="cx-mail-mark">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {logo ? <img src={logo} alt="" /> : <span style={{ background: btn }}>{(agency.trim()[0] ?? 'S').toUpperCase()}</span>}
        </div>
        <h4>
          <em>{inviter}</em> from <em>{agency}</em> invited you to work together
        </h4>
        <ul>
          <li>
            <i>#</i>
            <span>
              You’ll be working in <b>#{handle}</b>
            </span>
          </li>
          <li>
            <i>&#10148;</i>
            <span>
              Invited by <span className="lnk">{inviterEmail || 'you'}</span> from <span className="lnk">{agency}</span>
            </span>
          </li>
          {note && (
            <li>
              <i />
              <blockquote>{note}</blockquote>
            </li>
          )}
        </ul>
        <div className="cx-mail-cta">
          <span style={{ background: btn }}>ACCEPT INVITATION</span>
        </div>
        <p>
          Free and no setup required.
          <br />
          This invitation expires in <b>{INVITE_DAYS} days</b>.
        </p>
        <hr />
        <small className="cx-mail-ft">
          Seek is where {agency} and its clients work together: messages, files, approvals and calls in one channel.
          <br />
          This invitation was sent to {to[0] ?? 'them'}. If you weren’t expecting it, you can ignore this email.
          <br />
          Seek by Convertt
        </small>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- a channel's invitations

/** A channel's invitations, newest first; null while loading. Reloads when `dep` changes (e.g. people joined). */
export function useChannelInvites(spaceId: string | null, dep?: unknown) {
  const [got, setGot] = useState<{ space: string; list: ChannelInvite[] } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!spaceId) return;
    let alive = true;
    void listChannelInvites(spaceId).then((list) => alive && setGot({ space: spaceId, list }));
    return () => {
      alive = false;
    };
  }, [spaceId, dep, tick]);
  // another channel's list never shows while this one loads
  return { list: got && got.space === spaceId ? got.list : null, reload: () => setTick((t) => t + 1) };
}

const STATUS: Record<ChannelInvite['status'], string> = { pending: 'Pending', accepted: 'Accepted', expired: 'Expired', revoked: 'Cancelled' };

/** The People tab's "Invitations" card: who was invited, what they can do, and Resend / Revoke while pending. */
export function ChannelInvitations({ list, reload, onAdd, client, id }: { list: ChannelInvite[] | null; reload: () => void; onAdd?: () => void; client: string; id?: string }) {
  const { toast } = useSeek();
  const [ask, confirmDialog] = useConfirm();
  const [busy, setBusy] = useState<string | null>(null);
  const open = (list ?? []).filter((i) => i.status === 'pending').length;
  return (
    <div className="card cx-inv" id={id}>
      <div className="ct">
        <b>Invitations</b>
        {open > 0 && <span className="tag gold">{open} pending</span>}
        {onAdd && (
          <button type="button" className="btn sm" onClick={onAdd}>
            <AddPeopleIc size={14} /> Add people
          </button>
        )}
      </div>
      {!list ? (
        <small style={{ color: 'var(--sb)' }}>Loading…</small>
      ) : !list.length ? (
        <small style={{ color: 'var(--mu)' }}>No invitations yet. Press Add people and type the email of someone at {client}: they get an invitation to just this channel.</small>
      ) : (
        list.map((i) => (
          <div key={i.id} className="trow cx-irow">
            <span className="av cx-ini" aria-hidden="true">
              {i.email[0]?.toUpperCase()}
            </span>
            <div>
              <b>{i.email}</b>
              <small>
                {permLabel(i.canInvite)} ·{' '}
                <span className={'cx-st ' + i.status}>{i.status === 'pending' ? `${STATUS.pending} · ${expiresLabel(i.expiresAt)}` : STATUS[i.status]}</span>
              </small>
            </div>
            {i.status === 'pending' && (
              <span className="cx-iact">
                <button
                  type="button"
                  className="btn sm"
                  disabled={busy === i.id}
                  onClick={async () => {
                    setBusy(i.id);
                    const err = await resendChannelInvite(i.id);
                    setBusy(null);
                    toast(err ?? `Invitation sent again to ${i.email}. The new link works for ${INVITE_DAYS} days`);
                    reload();
                  }}
                >
                  Resend
                </button>
                <button
                  type="button"
                  className="btn sm ghost danger"
                  disabled={busy === i.id}
                  onClick={async () => {
                    if (!(await ask({ title: 'Revoke invitation?', body: 'The link in their email stops working.', confirm: 'Revoke', danger: true }))) return;
                    setBusy(i.id);
                    const err = await revokeChannelInvite(i.id);
                    setBusy(null);
                    toast(err ?? `Invitation to ${i.email} revoked`);
                    reload();
                  }}
                >
                  Revoke
                </button>
              </span>
            )}
          </div>
        ))
      )}
      {confirmDialog}
    </div>
  );
}

// ---------------------------------------------------------------- the "Only visible to you" nudge in Client chat

const DRAFT = 'Hi [Name] - just leaving this here for when you join. This is where we can…';

/**
 * After inviting someone, like Slack: a note only you see in the channel suggesting a first message, so the partner
 * finds something waiting when they arrive. Dismissed per channel on this device.
 */
export function ConnectHint({ spaceId }: { spaceId: string }) {
  const { toast } = useSeek();
  const key = 'seek:connect-hint:' + spaceId;
  // hidden until we know it wasn't dismissed, so a closed note never flashes
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    let gone = false;
    try {
      gone = localStorage.getItem(key) === '1';
    } catch {}
    setHidden(gone);
  }, [key]);
  if (hidden) return null;
  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(key, '1');
    } catch {}
  };
  /** Puts the draft in the composer below. The composer keeps its own text, so the value is set the way typing
   * would (the native setter plus an input event); if no composer is found, the draft is copied instead. */
  const fillDraft = async () => {
    const ta = document.querySelector<HTMLTextAreaElement>('.main .comp textarea');
    const set = ta ? Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set : undefined;
    if (ta && set) {
      set.call(ta, DRAFT);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
      const at = DRAFT.indexOf('[Name]');
      ta.setSelectionRange(at, at + 6);
      return;
    }
    toast((await copyText(DRAFT)) ? 'Draft copied. Paste it in the message box' : 'Couldn’t copy the draft');
  };
  return (
    <div className="cx-hint" role="note">
      <div className="cx-hint-h">
        <Ic n="eye" size={13} />
        <span>Only visible to you</span>
        <button type="button" className="hint-x" aria-label="Dismiss this note" title="Dismiss" onClick={dismiss}>
          <Ic n="close" size={14} />
        </button>
      </div>
      <p>Send a message now so your partner can jump right in and start collaborating the moment they arrive.</p>
      <blockquote>{DRAFT}</blockquote>
      <div>
        <button type="button" className="btn sm" onClick={() => void fillDraft()}>
          <Ic n="edit" size={14} /> Use this draft
        </button>
      </div>
    </div>
  );
}
