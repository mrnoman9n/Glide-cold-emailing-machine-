import React, { useEffect, useState } from 'react';
import { BookOpen, Plus, RefreshCw, Search, Trash2, Upload, X } from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type { KnowledgeEntry } from '../types.ts';
import { EmptyState, PageHeader, ui } from './ui/Primitives.tsx';

const CATEGORIES = [
  'positioning',
  'services',
  'offers',
  'ideal_customers',
  'value_propositions',
  'tone_of_voice',
  'sales_strategy',
  'objections',
  'case_studies',
];

export function KnowledgeBasePage() {
  const [entries, setEntries] = useState<KnowledgeEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<KnowledgeEntry | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('services');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<Array<{ chunk_text: string; similarity: number }>>([]);
  const [searching, setSearching] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ entries: KnowledgeEntry[] }>('/api/knowledge');
      setEntries(res.entries);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openAdd = () => {
    setEditing(null);
    setTitle('');
    setCategory('services');
    setContent('');
    setShowModal(true);
  };

  const openEdit = (e: KnowledgeEntry) => {
    setEditing(e);
    setTitle(e.title);
    setCategory(e.category);
    setContent(e.content);
    setShowModal(true);
  };

  const handleSave = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      if (editing) {
        await apiFetch(`/api/knowledge/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title, category, content }),
        });
        setBanner(`Updated & re-indexed "${title}".`);
      } else {
        await apiFetch('/api/knowledge', {
          method: 'POST',
          body: JSON.stringify({ title, category, content }),
        });
        setBanner(`Added & indexed "${title}".`);
      }
      setShowModal(false);
      await load();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadDoc = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      const text = String(reader.result || '').trim();
      if (!text) return;
      setTitle(file.name.replace(/\.(txt|md|csv)$/i, ''));
      setContent(text);
      setShowModal(true);
    };
    reader.readAsText(file);
  };

  const handleReindex = async (id: string) => {
    setBanner(null);
    try {
      const res = await apiFetch<{ chunks: number }>(`/api/knowledge/${id}/reindex`, { method: 'POST' });
      setBanner(`Embedded ${res.chunks} semantic vector chunk(s) using gemini-embedding-2.`);
      await load();
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Reindexing failed.');
    }
  };

  const handleDelete = async (id: string) => {
    await apiFetch(`/api/knowledge/${id}`, { method: 'DELETE' });
    await load();
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const res = await apiFetch<{ results: Array<{ chunk_text: string; similarity: number }> }>(
        '/api/knowledge/search',
        {
          method: 'POST',
          body: JSON.stringify({ query: searchQuery }),
        }
      );
      setSearchResults(res.results);
    } catch (err) {
      setBanner(err instanceof Error ? err.message : 'Semantic search failed.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI Knowledge Base"
        description="Workspace offers, value propositions, objection handling, and case studies retrieved semantically before writing emails."
        actions={
          <>
            <label className={`${ui.btnSecondary} cursor-pointer`}>
              <Upload className="w-3.5 h-3.5" />
              <span>Upload .txt / .md</span>
              <input
                type="file"
                accept=".txt,.md"
                className="hidden"
                onChange={(e) => e.target.files?.[0] && handleUploadDoc(e.target.files[0])}
              />
            </label>
            <button type="button" onClick={openAdd} className={ui.btnPrimary}>
              <Plus className="w-3.5 h-3.5" />
              <span>Add Knowledge</span>
            </button>
          </>
        }
      />

      {banner && (
        <div className={`${ui.card} px-4 py-2.5 text-xs text-[#0F172A] dark:text-slate-200 flex items-center justify-between`}>
          <span>{banner}</span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Semantic Retrieval Sandbox */}
      <div className={`${ui.card} p-5 space-y-3`}>
        <div className="text-xs font-semibold text-[#0F172A] dark:text-white">
          Semantic Vector Retrieval Tester (pgvector / gemini-embedding-2)
        </div>
        <form onSubmit={handleSemanticSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-[#575353] dark:text-slate-500 absolute left-3 top-2.5" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Test what the Copywriter Agent retrieves, e.g. 'HVAC emergency calls after 5pm'"
              className={`${ui.input} pl-9`}
            />
          </div>
          <button type="submit" disabled={searching} className={ui.btnSecondary}>
            {searching ? 'Searching...' : 'Test Retrieval'}
          </button>
        </form>
        {searchResults.length > 0 && (
          <div className={`${ui.tableDivider} pt-2`}>
            {searchResults.map((r, i) => (
              <div key={i} className="py-2.5 text-xs space-y-1">
                <div className="font-mono text-[11px] text-[#2671F9] tabular-nums">
                  Similarity: {(r.similarity * 100).toFixed(1)}%
                </div>
                <p className="text-[#575353] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">{r.chunk_text}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Knowledge Entries */}
      <div className={`${ui.card} ${ui.tableDivider}`}>
        {loading ? (
          <div className="p-6 text-xs text-[#575353] dark:text-slate-400">Loading knowledge base...</div>
        ) : entries.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title="No knowledge entries yet"
            description="Add your company offers, positioning, and case studies so the AI Copywriter stays grounded in real capabilities."
            actionLabel="Add Knowledge"
            onAction={openAdd}
          />
        ) : (
          entries.map((entry) => (
            <div key={entry.id} className="p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-1.5 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#2671F9] shrink-0" />
                  <h3 className="text-sm font-semibold text-[#0F172A] dark:text-white">{entry.title}</h3>
                  <span className="text-xs text-[#575353]/50 dark:text-slate-500">·</span>
                  <span className="text-xs text-[#575353] dark:text-slate-400 capitalize">
                    {entry.category.replace(/_/g, ' ')}
                  </span>
                  <span className="text-xs text-[#575353]/50 dark:text-slate-500">·</span>
                  <span
                    className={`text-xs font-mono ${
                      entry.status === 'indexed' ? 'text-[#0F766E] dark:text-emerald-400' : 'text-[#FEA00A]'
                    }`}
                  >
                    {entry.status === 'indexed' ? `${entry.chunk_count} vectors` : 'Pending embedding'}
                  </span>
                </div>
                <p className="text-xs text-[#575353] dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                  {entry.content}
                </p>
              </div>
              <div className="flex items-center gap-3 text-xs shrink-0">
                <button
                  type="button"
                  onClick={() => handleReindex(entry.id)}
                  className="text-[#2671F9] hover:underline inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Re-embed</span>
                </button>
                <button
                  type="button"
                  onClick={() => openEdit(entry)}
                  className="text-[#575353] dark:text-slate-300 hover:text-[#0F172A] dark:hover:text-white"
                >
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(entry.id)}
                  className="text-[#575353] dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
          <div className={`${ui.card} w-full max-w-xl p-6 space-y-4`}>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#0F172A] dark:text-white font-display">
                {editing ? 'Edit Knowledge Entry' : 'Add Knowledge Entry'}
              </h2>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-[#575353] dark:text-slate-400 hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Title *</label>
                <input required value={title} onChange={(e) => setTitle(e.target.value)} className={ui.input} />
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Category</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className={`${ui.input} capitalize`}>
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[#575353] dark:text-slate-400 mb-1">Content *</label>
                <textarea
                  required
                  rows={8}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className={`${ui.input} leading-relaxed`}
                />
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowModal(false)} className={ui.btnSecondary}>
                  Cancel
                </button>
                <button type="submit" disabled={saving} className={ui.btnPrimary}>
                  {saving ? 'Saving & Embedding...' : 'Save & Index'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
