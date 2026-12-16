/**
 * Everyone else on a live board: their cursors (with the tool they're
 * holding), what they have selected, the text box they're typing in, and a
 * frame when you're following someone's view.
 */
import { memo, useEffect, useRef, useState } from 'react';
import { elementBounds } from '../core/geometry';
import { useApp } from '../core/store';
import type { GlyphElement, Tool, Viewport } from '../core/types';
import { I } from '../ui/icons';
import { useCollab, type Peer } from './state';

export const TOOL_NAMES: Record<Tool, string> = {
  select: 'Select',
  hand: 'Pan',
  text: 'Text',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  arrow: 'Arrow',
  line: 'Line',
  draw: 'Pen',
  highlighter: 'Highlighter',
  eraser: 'Eraser',
};

export function ToolIcon({ tool }: { tool: Tool }) {
  const Icon = I[tool];
  return <Icon />;
}

/** Where the pointer's hot spot is, per tool, so the shape sits right on the point. */
function CursorShape({ tool, color }: { tool: Tool; color: string }) {
  if (tool === 'draw' || tool === 'highlighter') {
    return (
      <svg className="g-peer-shape pen" width="22" height="22" viewBox="0 0 22 22" aria-hidden>
        <path d="M2 20l1.6-5.2L15.5 2.9a2 2 0 012.8 0l.8.8a2 2 0 010 2.8L7.2 18.4z" fill={color} stroke="white" strokeWidth="1.4" strokeLinejoin="round" />
        {tool === 'highlighter' && <path d="M2 20l1.6-5.2 3.6 3.6z" fill="white" opacity="0.9" />}
      </svg>
    );
  }
  if (tool === 'eraser') {
    return (
      <svg className="g-peer-shape centered" width="22" height="22" viewBox="0 0 22 22" aria-hidden>
        <circle cx="11" cy="11" r="8" fill="none" stroke="white" strokeWidth="3.6" />
        <circle cx="11" cy="11" r="8" fill="none" stroke={color} strokeWidth="2" />
      </svg>
    );
  }
  if (tool === 'text') {
    return (
      <svg className="g-peer-shape centered" width="14" height="22" viewBox="0 0 14 22" aria-hidden>
        <path d="M3 2.5h8M3 19.5h8M7 2.5v17" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" />
        <path d="M3 2.5h8M3 19.5h8M7 2.5v17" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  if (tool === 'rectangle' || tool === 'ellipse' || tool === 'arrow' || tool === 'line') {
    return (
      <svg className="g-peer-shape centered" width="22" height="22" viewBox="0 0 22 22" aria-hidden>
        <path d="M11 2v18M2 11h18" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" />
        <path d="M11 2v18M2 11h18" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg className="g-peer-shape" width="20" height="22" viewBox="0 0 20 22" aria-hidden>
      <path d="M2.5 2l14.5 8-6.4 1.6L7.2 18z" fill={color} stroke="white" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

const Cursor = memo(function Cursor({ peer, v }: { peer: Peer; v: Viewport }) {
  // The tool's name shows for a moment whenever they pick up a different tool.
  const [showTool, setShowTool] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setShowTool(true);
    const t = setTimeout(() => setShowTool(false), 1600);
    return () => clearTimeout(t);
  }, [peer.tool]);
  if (!peer.cursor) return null;
  const x = peer.cursor.x * v.zoom + v.x;
  const y = peer.cursor.y * v.zoom + v.y;
  return (
    <div className="g-peer-cursor" style={{ transform: `translate(${x}px, ${y}px)`, ['--peer' as string]: peer.color }} data-peer={peer.name} data-tool={peer.tool}>
      <CursorShape tool={peer.tool} color={peer.color} />
      <div className={`g-peer-tag${showTool ? ' show-tool' : ''}`}>
        <span className="g-peer-tool" title={TOOL_NAMES[peer.tool]}>
          <ToolIcon tool={peer.tool} />
        </span>
        <span className="g-peer-name">{peer.name}</span>
        <span className="g-peer-toolname">{TOOL_NAMES[peer.tool]}</span>
        {peer.editing && (
          <span className="g-peer-typing" aria-label="typing">
            <i />
            <i />
            <i />
          </span>
        )}
      </div>
    </div>
  );
});

function Selections({ peer, elements, v }: { peer: Peer; elements: Map<string, GlyphElement>; v: Viewport }) {
  const ids = peer.editing ? [...new Set([...peer.selection, peer.editing])] : peer.selection;
  if (!ids.length) return null;
  return (
    <>
      {ids.map((id) => {
        const el = elements.get(id);
        if (!el) return null;
        const b = elementBounds(el);
        const pad = 4;
        return (
          <div
            key={id}
            className={`g-peer-sel${peer.editing === id ? ' typing' : ''}`}
            style={{
              left: b.x * v.zoom + v.x - pad,
              top: b.y * v.zoom + v.y - pad,
              width: b.width * v.zoom + pad * 2,
              height: b.height * v.zoom + pad * 2,
              ['--peer' as string]: peer.color,
            }}
          />
        );
      })}
    </>
  );
}

export function Presence() {
  const peers = useCollab((s) => s.peers);
  const live = useCollab((s) => s.status !== 'off');
  const following = useCollab((s) => (s.following === null ? null : (s.peers.find((p) => p.clientId === s.following) ?? null)));
  const v = useApp((s) => s.viewport);
  const moving = useApp((s) => s.moving);
  const elements = useApp((s) => s.elements);
  if (!live || (!peers.length && !following)) return null;
  const byId = new Map(elements.map((e) => [e.id, e]));
  return (
    <div className={`g-presence${moving ? ' moving' : ''}`} aria-hidden>
      {peers.map((p) => (
        <Selections key={`s${p.clientId}`} peer={p} elements={byId} v={v} />
      ))}
      {peers.map((p) => (
        <Cursor key={p.clientId} peer={p} v={v} />
      ))}
      {following && <div className="g-follow-frame" style={{ ['--peer' as string]: following.color }} />}
    </div>
  );
}
