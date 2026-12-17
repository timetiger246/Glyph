/**
 * Live collaboration UI: the Share button and the faces of everyone on the
 * board (top right), the share/join dialog, and the "following" banner.
 */
import { useEffect, useRef, useState } from 'react';
import { joinWithCode, setMyColor, setMyName, startSharing, stopSharing, toggleFollow } from '../collab/session';
import { formatCode, inviteLink, normalizeCode } from '../collab/protocol';
import { PEER_COLORS, setCollab, useCollab, type Peer } from '../collab/state';
import { TOOL_NAMES, ToolIcon } from '../collab/Presence';
import { setState, toast, useApp } from '../core/store';
import { Modal } from './Dialogs';
import { I } from './icons';

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const s = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : (parts[0] ?? '?')[0];
  return s.toUpperCase();
}

function Avatar({ name, color, size = 26 }: { name: string; color: string; size?: number }) {
  return (
    <span className="g-avatar" style={{ background: color, width: size, height: size, fontSize: size * 0.4 }} aria-hidden>
      {initials(name)}
    </span>
  );
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`);
  } catch {
    toast(`Couldn’t copy. Select the ${what.toLowerCase()} and copy it yourself.`);
  }
}

// ---------------------------------------------------------------------------
// Top bar
// ---------------------------------------------------------------------------

function Facepile() {
  const peers = useCollab((s) => s.peers);
  const following = useCollab((s) => s.following);
  if (!peers.length) return null;
  const shown = peers.slice(0, 4);
  return (
    <div className="g-facepile" role="group" aria-label="People on this board">
      {shown.map((p) => (
        <button
          key={p.clientId}
          className={`g-face${following === p.clientId ? ' on' : ''}`}
          style={{ ['--peer' as string]: p.color }}
          onClick={() => toggleFollow(p.clientId)}
          aria-label={`${following === p.clientId ? 'Stop following' : 'Follow'} ${p.name}`}
          aria-pressed={following === p.clientId}
        >
          <Avatar name={p.name} color={p.color} />
          <span className="g-face-tool">
            <ToolIcon tool={p.tool} />
          </span>
          <span className="g-tip" role="tooltip">
            {p.name}
            {p.host && ' (host)'} · {p.editing ? 'typing' : TOOL_NAMES[p.tool]}
            <br />
            <span className="g-muted">{following === p.clientId ? 'Click to stop following' : 'Click to follow their view'}</span>
          </span>
        </button>
      ))}
      {peers.length > shown.length && (
        <button className="g-face more" onClick={() => setState({ dialog: 'share' })} aria-label={`${peers.length - shown.length} more people`}>
          +{peers.length - shown.length}
        </button>
      )}
    </div>
  );
}

export function ShareButton() {
  const status = useCollab((s) => s.status);
  const live = status !== 'off';
  return (
    <>
      <Facepile />
      <button
        className={`g-share-btn${live ? ' live' : ''}${status === 'offline' || status === 'connecting' ? ' waiting' : ''}`}
        onClick={() => setState({ dialog: 'share' })}
        aria-label={live ? 'Live session' : 'Share or join a board'}
      >
        {live ? <span className="g-live-dot" aria-hidden /> : <I.people />}
        <span>{!live ? 'Share' : status === 'connected' ? 'Live' : status === 'connecting' ? 'Connecting' : 'Reconnecting'}</span>
      </button>
    </>
  );
}

/** Shown while following someone: their colour frames the screen. */
export function FollowBanner() {
  const p = useCollab((s) => (s.following === null ? null : (s.peers.find((x) => x.clientId === s.following) ?? null)));
  if (!p) return null;
  return (
    <div className="g-ui g-follow-banner" style={{ ['--peer' as string]: p.color }}>
      <I.eye />
      <span>
        Following <b>{p.name}</b>
      </span>
      <button onClick={() => setCollab({ following: null })}>Stop</button>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

function NameRow() {
  const me = useCollab((s) => s.me);
  const [draft, setDraft] = useState(me.name);
  useEffect(() => setDraft(me.name), [me.name]);
  return (
    <div className="g-share-me">
      <Avatar name={draft || me.name} color={me.color} size={34} />
      <label className="g-field grow">
        <span>Your name (others see it on your cursor)</span>
        <input
          className="g-input"
          value={draft}
          maxLength={32}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => setMyName(draft)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <div className="g-share-colors" role="radiogroup" aria-label="Your colour">
        {PEER_COLORS.map((c) => (
          <button key={c} role="radio" aria-checked={me.color === c} aria-label={`Colour ${c}`} className={me.color === c ? 'on' : ''} style={{ background: c }} onClick={() => setMyColor(c)} />
        ))}
      </div>
    </div>
  );
}

function PersonRow({ p, following }: { p: Peer; following: boolean }) {
  return (
    <li className="g-person">
      <Avatar name={p.name} color={p.color} />
      <span className="g-person-name">
        {p.name}
        {p.host && <span className="g-muted"> · host</span>}
      </span>
      <span className="g-person-tool">
        <ToolIcon tool={p.tool} />
        {p.editing ? 'Typing' : TOOL_NAMES[p.tool]}
      </span>
      <button className="g-secondary sm" onClick={() => toggleFollow(p.clientId)}>
        {following ? 'Unfollow' : 'Follow'}
      </button>
    </li>
  );
}

function LivePanel() {
  const code = useCollab((s) => s.code)!;
  const host = useCollab((s) => s.host);
  const status = useCollab((s) => s.status);
  const peers = useCollab((s) => s.peers);
  const following = useCollab((s) => s.following);
  const link = inviteLink(code);
  return (
    <div className="g-share">
      <div className={`g-share-status ${status}`}>
        <span className="g-live-dot" aria-hidden />
        {status === 'connected'
          ? peers.length
            ? `Live with ${peers.length} ${peers.length === 1 ? 'other person' : 'others'}`
            : 'Live. Waiting for people to join'
          : status === 'connecting'
            ? 'Connecting…'
            : 'Connection lost. Reconnecting… Your edits are kept and sent when it’s back.'}
      </div>
      <div className="g-share-code">
        <span className="g-field-label">Invite code</span>
        <button className="g-code" onClick={() => copy(formatCode(code), 'Code')} aria-label={`Copy code ${formatCode(code)}`}>
          {formatCode(code)}
          <I.copy />
        </button>
      </div>
      <div className="g-field">
        <span>Invite link</span>
        <div className="g-link-row">
          <input className="g-input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invite link" />
          <button className="g-primary" onClick={() => copy(link, 'Link')}>
            <I.link />
            Copy link
          </button>
        </div>
      </div>
      <p className="g-muted g-share-note">Anyone with the code or link can see and edit this board while it’s live.</p>
      {peers.length > 0 && (
        <div className="g-field">
          <span>On this board</span>
          <ul className="g-people">
            {peers.map((p) => (
              <PersonRow key={p.clientId} p={p} following={following === p.clientId} />
            ))}
          </ul>
        </div>
      )}
      <NameRow />
      <div className="g-export-actions">
        <button className="g-secondary g-danger" onClick={() => (stopSharing(), setState({ dialog: null }))}>
          {host ? 'End session for everyone' : 'Leave live board'}
        </button>
      </div>
    </div>
  );
}

function StartPanel() {
  const pending = useCollab((s) => s.pendingJoin);
  const joining = useCollab((s) => s.joining);
  const error = useCollab((s) => s.joinError);
  const title = useApp((s) => s.title);
  const [code, setCode] = useState(pending ? formatCode(pending) : '');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (pending) setCode(formatCode(pending));
  }, [pending]);
  useEffect(() => () => setCollab({ joinError: null }), []);
  const join = () => joinWithCode(code);
  const valid = !!normalizeCode(code);
  const joinBlock = (
    <form
      className="g-field"
      onSubmit={(e) => {
        e.preventDefault();
        join();
      }}
    >
      <span>{pending ? 'You’ve been invited to a live board' : 'Join someone’s board'}</span>
      <div className="g-link-row">
        <input
          ref={inputRef}
          className={`g-input g-code-input${error ? ' bad' : ''}`}
          value={code}
          placeholder="ABCD-EFGH"
          spellCheck={false}
          autoCapitalize="characters"
          autoComplete="off"
          aria-label="Invite code"
          onChange={(e) => {
            setCode(e.target.value);
            if (error) setCollab({ joinError: null });
          }}
        />
        <button className={pending ? 'g-primary' : 'g-secondary'} type="submit" disabled={!valid || joining}>
          {joining ? 'Joining…' : 'Join'}
        </button>
      </div>
      {error && (
        <span className="g-share-error" role="alert">
          {error}
        </span>
      )}
      {!error && <span className="g-muted g-share-note">Paste a code or an invite link. The board opens as a new board in your list.</span>}
    </form>
  );
  return (
    <div className="g-share">
      {pending && joinBlock}
      <NameRow />
      {!pending && (
        <>
          <div className="g-share-start">
            <div>
              <b>Work on “{title}” together</b>
              <p className="g-muted">Get a code and a link. Everyone who joins edits this board live and sees each other’s cursors and tools.</p>
            </div>
            <button className="g-primary" onClick={() => startSharing()}>
              <I.people />
              Start live session
            </button>
          </div>
          <div className="g-or">
            <span>or</span>
          </div>
          {joinBlock}
        </>
      )}
    </div>
  );
}

export function ShareDialog() {
  const live = useCollab((s) => s.status !== 'off');
  const pending = useCollab((s) => s.pendingJoin);
  const close = () => {
    setCollab({ pendingJoin: null });
    setState({ dialog: null });
  };
  return (
    <Modal title={live ? 'Live board' : pending ? 'Join a live board' : 'Share or join'} onClose={close}>
      {live ? <LivePanel /> : <StartPanel />}
    </Modal>
  );
}
