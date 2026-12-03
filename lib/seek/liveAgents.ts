'use client';

import { sb } from './backend';

/**
 * AI agent settings (backend mode): each agent's on/off and permission level, Pause all AI, and the agent log.
 * Only admins change them (the database checks). The agents run on the server (seek-ai, on the Gemini API).
 * Seek has two agents: the Away assistant and the Summariser ("Catch up"). Rows the database may still hold for
 * agents that were removed are ignored.
 */

export type AgentKey = 'away_assistant' | 'summariser';
export const isAgentKey = (k: string): k is AgentKey => k === 'away_assistant' || k === 'summariser';
export type Level = 'suggest' | 'ask' | 'act';

export const LEVELS: [Level, string, string][] = [
  ['suggest', 'Suggest only', 'Shows a suggestion; a person acts.'],
  ['ask', 'Asks before acting', 'Prepares the action; a person approves.'],
  ['act', 'Acts', 'Acts on its own inside the rules, and logs it.'],
];
export const levelName = (l: Level) => LEVELS.find((x) => x[0] === l)?.[1] ?? l;

/** The two agents, with their defaults. Client-visible ones never act on their own. */
export const AGENTS: { key: AgentKey; name: string; does: string; level: Level; client: boolean; on: boolean }[] = [
  { key: 'away_assistant', name: 'Away assistant', does: 'Replies in channels when nobody on the team is around, from what you teach it, or says when you’ll be back.', level: 'ask', client: true, on: true },
  { key: 'summariser', name: 'Summariser', does: 'Catch up on any channel, DM or client space with a short summary, only for you.', level: 'suggest', client: false, on: true },
];

export type AgentState = { enabled: boolean; level: Level };
/** How many of the newest activity entries agentLog loads. */
export const LOG_LIMIT = 100;
export type LogEntry = { id: number; agent: string; at: string; action: string; conv: string | null; sources: string[] };

export async function loadAgents(ws: string): Promise<{ settings: Map<AgentKey, AgentState>; paused: boolean; pausedBy: string | null } | null> {
  const [{ data: rows, error }, { data: w }] = await Promise.all([
    sb().from('agent_settings').select('agent, enabled, level').eq('workspace_id', ws),
    sb().from('workspaces').select('ai_paused, ai_paused_by').eq('id', ws).maybeSingle(),
  ]);
  if (error) return null;
  const settings = new Map<AgentKey, AgentState>();
  for (const a of AGENTS) settings.set(a.key, { enabled: a.on, level: a.level });
  // old rows for removed agents are skipped
  for (const r of (rows ?? []) as { agent: string; enabled: boolean; level: Level }[]) if (isAgentKey(r.agent)) settings.set(r.agent, { enabled: r.enabled, level: r.level });
  const ww = w as { ai_paused: boolean; ai_paused_by: string | null } | null;
  return { settings, paused: !!ww?.ai_paused, pausedBy: ww?.ai_paused_by ?? null };
}

export async function setAgent(ws: string, agent: AgentKey, enabled: boolean, level: Level) {
  const { error } = await sb().rpc('set_agent', { p_ws: ws, p_agent: agent, p_enabled: enabled, p_level: level });
  return error ? (/admins/.test(error.message) ? 'Only admins can change agents' : 'Couldn’t save. Check your connection') : null;
}

/** What the assistant knows: instructions (tone, what to say) and knowledge (facts, FAQs). */
export async function loadTraining(ws: string, agent: AgentKey): Promise<{ instructions: string; knowledge: string }> {
  const { data } = await sb().from('agent_settings').select('instructions, knowledge').eq('workspace_id', ws).eq('agent', agent).maybeSingle();
  const d = data as { instructions?: string; knowledge?: string } | null;
  return { instructions: d?.instructions ?? '', knowledge: d?.knowledge ?? '' };
}

export async function saveTraining(ws: string, agent: AgentKey, instructions: string, knowledge: string) {
  const { error } = await sb().rpc('set_agent_training', { p_ws: ws, p_agent: agent, p_instructions: instructions, p_knowledge: knowledge });
  return error ? (/admins/.test(error.message) ? 'Only admins can teach agents' : 'Couldn’t save. Check your connection') : null;
}

/** Agents that are running now. */
export const RUNNING: AgentKey[] = ['away_assistant', 'summariser'];

/** Try the assistant with (unsaved) instructions and knowledge: the reply comes back here; nothing is posted. Admins. */
export async function previewAssistant(ws: string, question: string, instructions: string, knowledge: string): Promise<{ text?: string; error?: string }> {
  const { data, error } = await sb().functions.invoke('seek-ai', { body: { action: 'preview', ws, question, instructions, knowledge } });
  if (error) {
    try {
      const j = await (error as { context?: Response }).context?.json();
      if (j?.error) return { error: j.error };
    } catch {}
    return { error: 'The assistant couldn’t answer. Try again shortly' };
  }
  if (data?.error) return { error: data.error };
  return { text: String(data?.text ?? '') };
}

export async function setAiPaused(ws: string, paused: boolean) {
  const { error } = await sb().rpc('set_ai_paused', { p_ws: ws, p_paused: paused });
  return error ? (/admins/.test(error.message) ? 'Only admins can pause AI' : 'Couldn’t save. Check your connection') : null;
}

export async function agentLog(ws: string, agent: AgentKey | 'all' | null): Promise<LogEntry[] | null> {
  let q = sb().from('agent_log').select('id, agent, at, action, conv, sources').eq('workspace_id', ws);
  if (agent && agent !== 'all') q = q.in('agent', [agent, 'all']);
  const { data, error } = await q.order('at', { ascending: false }).limit(LOG_LIMIT);
  if (error) return null;
  return ((data ?? []) as { id: number; agent: string; at: string; action: string; conv: string | null; sources: unknown }[]).map((r) => ({
    ...r,
    sources: Array.isArray(r.sources) ? (r.sources as unknown[]).map(String) : [],
  }));
}
