import React, { useEffect, useState } from 'react';
import { History, Play, RotateCcw, Save } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { AgentWithConfig } from '../types.ts';

const GEMINI_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Fast Research & Classification)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite (Ultra-Low Latency)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Complex Reasoning & Copywriting — Paid Key)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (Deep Reasoning — Paid Key)' },
];

export function AgentStudioPage() {
  const [agents, setAgents] = useState<AgentWithConfig[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [model, setModel] = useState('gemini-4-hydrogen');
  const [instructions, setInstructions] = useState('');
  const [thinkingLevel, setThinkingLevel] = useState<'LOW' | 'MEDIUM' | 'HIGH'>('LOW');
  const [temperature, setTemperature] = useState(0.4);
  const [isEnabled, setIsEnabled] = useState(true);
  const [changeNote, setChangeNote] = useState('');

  const [testInput, setTestInput] = useState('Prospect: Peak HVAC & Plumbing in Austin, TX. Offers 24/7 emergency AC repair via contact form only.');
  const [testOutput, setTestOutput] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const load = async (keepSelected?: string) => {
    const res = await apiFetch<{ agents: AgentWithConfig[] }>('/api/agents');
    setAgents(res.agents);
    const chosen = res.agents.find((a) => a.id === (keepSelected || activeId)) || res.agents[0];
    if (chosen) {
      setActiveId(chosen.id);
      syncForm(chosen);
    }
  };

  const syncForm = (agent: AgentWithConfig) => {
    setModel(agent.config.model);
    setInstructions(agent.config.system_instructions);
    setThinkingLevel(agent.config.thinking_level || 'LOW');
    setTemperature(agent.config.temperature);
    setIsEnabled(agent.is_enabled);
    setChangeNote('');
    setTestOutput('');
  };

  useEffect(() => {
    load();
  }, []);

  const currentAgent = agents.find((a) => a.id === activeId);

  const handleSelectAgent = (a: AgentWithConfig) => {
    setActiveId(a.id);
    syncForm(a);
    setBanner(null);
  };

  const handleSave = async () => {
    if (!currentAgent) return;
    setSaving(true);
    setBanner(null);
    try {
      const res = await apiFetch<{ agents: AgentWithConfig[] }>(`/api/agents/${currentAgent.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          is_enabled: isEnabled,
          model,
          system_instructions: instructions,
          temperature,
          thinking_level: thinkingLevel,
          change_note: changeNote || 'Updated prompt instructions',
        }),
      });
      setAgents(res.agents);
      const updated = res.agents.find((a) => a.id === currentAgent.id);
      if (updated) syncForm(updated);
      setBanner(`Saved ${currentAgent.name} (version ${updated?.config.active_version}).`);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    if (!currentAgent) return;
    setTesting(true);
    setTestOutput('');
    try {
      const res = await apiFetch<{ output: string }>(`/api/agents/${currentAgent.id}/test`, {
        method: 'POST',
        body: JSON.stringify({
          model,
          system_instructions: instructions,
          thinking_level: thinkingLevel,
          testInput,
        }),
      });
      setTestOutput(res.output);
    } catch (err) {
      setTestOutput(`Error: ${err instanceof Error ? err.message : 'Test failed.'}`);
    } finally {
      setTesting(false);
    }
  };

  const restoreVersion = (v: AgentWithConfig['versions'][number]) => {
    setModel(v.model);
    setInstructions(v.system_instructions);
    setTemperature(v.temperature);
    setChangeNote(`Restored from v${v.version_number}`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-white tracking-tight">AI Agent Studio</h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Edit system prompts, Gemini models, reasoning depth, and version history for all 5 autonomous agents directly from the database.
        </p>
      </div>

      {/* Agent Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#0B101E] border border-slate-800/80 rounded-lg">
        {agents.map((a) => (
          <button
            key={a.id}
            onClick={() => handleSelectAgent(a)}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              activeId === a.id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {a.name}
          </button>
        ))}
      </div>

      {banner && (
        <div className="text-xs px-4 py-2.5 rounded-lg border border-emerald-500/30 bg-emerald-950/30 text-emerald-300">
          {banner}
        </div>
      )}

      {currentAgent && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Prompt & Model Editor */}
          <div className="lg:col-span-2 bg-[#0B101E] border border-slate-800/80 rounded-lg p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800/70">
              <div>
                <h2 className="text-sm font-semibold text-white">{currentAgent.name}</h2>
                <p className="text-slate-400 mt-0.5">{currentAgent.description}</p>
              </div>
              <label className="flex items-center gap-2 text-slate-200 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={isEnabled}
                  onChange={(e) => setIsEnabled(e.target.checked)}
                />
                <span>{isEnabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-slate-400 mb-1">Gemini Model</label>
                <select
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
                >
                  {GEMINI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Reasoning Depth</label>
                <select
                  value={thinkingLevel}
                  onChange={(e) => setThinkingLevel(e.target.value as 'LOW' | 'MEDIUM' | 'HIGH')}
                  className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
                >
                  <option value="LOW">LOW (Fast)</option>
                  <option value="MEDIUM">MEDIUM (Balanced)</option>
                  <option value="HIGH">HIGH (Deep Reasoning)</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-slate-400">System Instructions (Prompt)</label>
                <span className="font-mono text-[11px] text-slate-500">
                  Active v{currentAgent.config.active_version}
                </span>
              </div>
              <textarea
                rows={13}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value)}
                className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3.5 py-3 text-slate-100 font-mono text-[12px] leading-relaxed focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <input
                value={changeNote}
                onChange={(e) => setChangeNote(e.target.value)}
                placeholder="Version change note (e.g. 'Tightened CTA to 1 question')"
                className="flex-1 min-w-[200px] bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-white"
              />
              <button
                onClick={handleSave}
                disabled={saving}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-medium rounded-lg inline-flex items-center gap-2 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save New Version'}</span>
              </button>
            </div>
          </div>

          {/* Right Column: Live Test Sandbox + Version History */}
          <div className="space-y-6">
            <div className="bg-[#0B101E] border border-slate-800/80 rounded-lg p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-white">Live Prompt Sandbox</h3>
              <textarea
                rows={4}
                value={testInput}
                onChange={(e) => setTestInput(e.target.value)}
                className="w-full bg-[#060913] border border-slate-800 rounded-lg px-3 py-2 text-slate-200"
                placeholder="Enter test prospect or email reply payload..."
              />
              <button
                onClick={handleTest}
                disabled={testing}
                className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-white font-medium rounded-lg inline-flex items-center justify-center gap-2"
              >
                <Play className="w-3.5 h-3.5 text-blue-400" />
                <span>{testing ? 'Running Gemini...' : 'Run Test Prompt'}</span>
              </button>
              {testOutput && (
                <div className="bg-[#060913] border border-slate-800 rounded-lg p-3 max-h-60 overflow-y-auto text-slate-300 whitespace-pre-wrap leading-relaxed">
                  {testOutput}
                </div>
              )}
            </div>

            <div className="bg-[#0B101E] border border-slate-800/80 rounded-lg p-5 space-y-3 text-xs">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-slate-400" />
                <h3 className="text-sm font-semibold text-white">Prompt Version History</h3>
              </div>
              <div className="divide-y divide-slate-800/60 max-h-64 overflow-y-auto">
                {currentAgent.versions.map((v) => (
                  <div key={v.id} className="py-2.5 flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-slate-200">
                        v{v.version_number} · {v.model}
                      </div>
                      <div className="text-slate-400 mt-0.5">{v.change_note}</div>
                      <div className="text-[11px] text-slate-500">
                        {v.created_by} · {new Date(v.created_at).toLocaleDateString()}
                      </div>
                    </div>
                    <button
                      onClick={() => restoreVersion(v)}
                      className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-1 shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Load</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
