import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  Info,
  Loader2,
  Mail,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
  XCircle,
} from 'lucide-react';

import { apiClient } from '../lib/api-client';
import {
  DiscoveredSupplier,
  DiscoverySession,
  DiscoverySessionStatus,
  DiscoveryUsage,
  PurchaseRequest,
} from '../types/procurement';

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface SupplierIntelligenceProps {
  purchaseRequest: PurchaseRequest;
  onImported: (supplierId: string) => void;
  onViewSupplier?: (supplierId: string) => void;
  onClose: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sourceTypeBadge(type: string) {
  switch (type) {
    case 'b2b_directory_listing':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-purple-100 text-purple-700">
          <Tag className="w-3 h-3" /> B2B Directory
        </span>
      );
    case 'industry_association':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-blue-100 text-blue-700">
          <ShieldCheck className="w-3 h-3" /> Association
        </span>
      );
    case 'direct_company_website':
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-green-100 text-green-700">
          <Globe className="w-3 h-3" /> Company Site
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-600">
          <Globe className="w-3 h-3" /> Unknown
        </span>
      );
  }
}

function dataQualityBadge(quality: string) {
  if (quality === 'unverified_claim')
    return <span className="text-xs text-amber-600 font-medium">(Supplier claim — not verified)</span>;
  if (quality === 'independently_verified')
    return <span className="text-xs text-green-600 font-medium">(Independently verified)</span>;
  return <span className="text-xs text-gray-400">(AI-extracted)</span>;
}

function confidenceDot(confidence: string) {
  const color =
    confidence === 'high' ? 'bg-green-500' : confidence === 'medium' ? 'bg-yellow-500' : 'bg-red-400';
  return <span className={`inline-block w-2 h-2 rounded-full ${color} flex-shrink-0`} />;
}

function statusIcon(status: DiscoverySessionStatus) {
  switch (status) {
    case 'queued':
      return <Clock className="w-4 h-4 text-gray-400" />;
    case 'running':
      return <Loader2 className="w-4 h-4 text-blue-500 animate-spin" />;
    case 'completed':
      return <CheckCircle2 className="w-4 h-4 text-green-500" />;
    case 'partial_failure':
      return <AlertTriangle className="w-4 h-4 text-amber-500" />;
    case 'failed':
      return <XCircle className="w-4 h-4 text-red-500" />;
    default:
      return null;
  }
}

function statusLabel(status: DiscoverySessionStatus) {
  switch (status) {
    case 'queued':     return 'Queued';
    case 'running':    return 'Searching…';
    case 'completed':  return 'Completed';
    case 'partial_failure': return 'Completed with errors';
    case 'failed':     return 'Failed';
    default:           return status;
  }
}

// ---------------------------------------------------------------------------
// Candidate card
// ---------------------------------------------------------------------------

function CandidateCard({
  candidate,
  isImporting = false,
  errorMessage = null,
  onImport,
  onReject,
  onViewSupplier,
}: {
  candidate: DiscoveredSupplier;
  isImporting?: boolean;
  errorMessage?: string | null;
  onImport: (c: DiscoveredSupplier) => void;
  onReject: (c: DiscoveredSupplier) => void;
  onViewSupplier?: (supplierId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const busy = candidate.import_status === 'imported' || candidate.import_status === 'rejected';

  const scrapeOk = candidate.scrape_status === 'ok';
  const displayName =
    candidate.company_name || candidate.source_title || candidate.source_domain;

  return (
    <div
      className={`border rounded-lg bg-white overflow-hidden transition-shadow ${
        candidate.import_status === 'imported'
          ? 'border-green-200 bg-green-50/50'
          : candidate.import_status === 'rejected'
          ? 'border-gray-200 opacity-60'
          : errorMessage
          ? 'border-red-300 hover:shadow-md'
          : 'border-gray-200 hover:shadow-md'
      }`}
    >
      {/* Header row */}
      <div className="p-4">
        <div className="flex items-start gap-3">
          {/* Avatar */}
          <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0">
            <Building2 className="w-5 h-5 text-blue-600" />
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-gray-900 truncate">{displayName}</span>
              {candidate.country && (
                <span className="text-xs text-gray-500">· {candidate.country}</span>
              )}
              {candidate.is_duplicate && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-amber-100 text-amber-700">
                  <AlertTriangle className="w-3 h-3" /> May already be in your supplier list
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {sourceTypeBadge(candidate.source_type)}
              {candidate.import_status === 'imported' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-green-100 text-green-700 font-medium">
                  <CheckCircle2 className="w-3.5 h-3.5 text-green-600" /> Imported as Pending
                </span>
              )}
              {candidate.import_status === 'rejected' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-gray-100 text-gray-500">
                  <X className="w-3 h-3" /> Rejected
                </span>
              )}
              {!scrapeOk && candidate.scrape_status !== 'pending' && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs bg-red-100 text-red-600">
                  <AlertTriangle className="w-3 h-3" />
                  {candidate.scrape_status === 'blocked' ? 'URL Blocked' : 'Scrape failed'}
                </span>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 flex-shrink-0">
            {candidate.import_status === 'pending_review' && (
              <>
                <button
                  type="button"
                  onClick={() => onImport(candidate)}
                  disabled={isImporting}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-xs cursor-pointer"
                >
                  {isImporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Importing…</span>
                    </>
                  ) : (
                    <span>Import</span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => onReject(candidate)}
                  disabled={isImporting}
                  className="px-3 py-1.5 text-sm font-medium border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  Reject
                </button>
              </>
            )}

            {candidate.import_status === 'imported' && candidate.imported_supplier_id && (
              <button
                type="button"
                onClick={() => onViewSupplier?.(candidate.imported_supplier_id!)}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-green-700 text-white rounded-lg hover:bg-green-800 transition-colors shadow-xs cursor-pointer"
              >
                <span>View Supplier</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="p-1.5 text-gray-400 hover:text-gray-600 transition-colors cursor-pointer"
              title="Toggle details"
            >
              {expanded ? (
                <ChevronDown className="w-4 h-4" />
              ) : (
                <ChevronRight className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>

        {/* Inline error if import failed */}
        {errorMessage && (
          <div className="mt-2.5 p-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-1.5 animate-in fade-in duration-150">
            <AlertTriangle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
            <div className="flex-1">
              <span className="font-medium">Import failed:</span> {errorMessage}
            </div>
          </div>
        )}

        {/* Quick info line */}
        <div className="flex items-center gap-4 mt-3 flex-wrap text-sm text-gray-600">
          {candidate.contact_email && (
            <span className="flex items-center gap-1">
              <Mail className="w-3.5 h-3.5" />
              <a href={`mailto:${candidate.contact_email}`} className="hover:underline">
                {candidate.contact_email}
              </a>
              {dataQualityBadge(candidate.data_quality['contact_email'] || 'extracted')}
            </span>
          )}
          {candidate.contact_phone && (
            <span className="flex items-center gap-1">
              <Phone className="w-3.5 h-3.5" /> {candidate.contact_phone}
            </span>
          )}
          {(candidate.website || candidate.source_url) && (
            <a
              href={candidate.website || candidate.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-blue-600 hover:underline"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              {candidate.source_domain}
            </a>
          )}
        </div>
      </div>

      {/* Expanded details */}
      {expanded && (
        <div className="border-t border-gray-100 px-4 py-3 space-y-3 bg-gray-50">
          {candidate.description && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Description</p>
              <p className="text-sm text-gray-700">{candidate.description}</p>
              {dataQualityBadge(candidate.data_quality['description'] || 'extracted')}
            </div>
          )}

          {candidate.certifications && candidate.certifications.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">
                Certifications{' '}
                <span className="text-amber-600 font-normal normal-case">
                  (Supplier claims — verify independently before awarding)
                </span>
              </p>
              <div className="flex flex-wrap gap-1">
                {candidate.certifications.map((cert, i) => (
                  <span key={i} className="px-2 py-0.5 rounded text-xs bg-amber-50 text-amber-700 border border-amber-200">
                    {cert}
                  </span>
                ))}
              </div>
            </div>
          )}

          {candidate.indicative_pricing && (
            <div>
              <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">
                Indicative Pricing{' '}
                <span className="text-amber-600 font-normal normal-case">
                  (Not a formal quotation)
                </span>
              </p>
              <p className="text-sm text-gray-700">{candidate.indicative_pricing}</p>
            </div>
          )}

          {/* Field-level provenance */}
          {Object.keys(candidate.source_evidence).length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-gray-400 hover:text-gray-600 flex items-center gap-1">
                <Info className="w-3 h-3" /> Field provenance
              </summary>
              <div className="mt-2 space-y-1">
                {Object.entries(candidate.source_evidence).map(([field, ev]) => (
                  <div key={field} className="flex items-start gap-2">
                    {confidenceDot(ev.confidence)}
                    <span className="text-gray-500 w-32 flex-shrink-0">{field}</span>
                    <span className="text-gray-700">{ev.extraction_method}</span>
                    {ev.source_url && (
                      <a
                        href={ev.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-500 hover:underline flex items-center gap-0.5"
                      >
                        source <ArrowUpRight className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Source URL */}
          <div className="flex items-center gap-2 text-xs text-gray-400">
            <span>Source:</span>
            <a
              href={candidate.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-blue-400 hover:underline truncate"
            >
              {candidate.source_url}
            </a>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export const SupplierIntelligencePanel: React.FC<SupplierIntelligenceProps> = ({
  purchaseRequest,
  onImported,
  onViewSupplier,
  onClose,
}) => {
  const [sessions, setSessions] = useState<DiscoverySession[]>([]);
  const [candidates, setCandidates] = useState<DiscoveredSupplier[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [activeSessionStatus, setActiveSessionStatus] = useState<DiscoverySessionStatus | null>(null);
  const [activeSteps, setActiveSteps] = useState<any[]>([]);
  const [activeErrorMessage, setActiveErrorMessage] = useState<string | null>(null);
  const [usage, setUsage] = useState<DiscoveryUsage | null>(null);

  const [loading, setLoading] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<{ supplierId: string; message: string } | null>(null);
  const [candidateErrorMap, setCandidateErrorMap] = useState<Record<string, string | null>>({});
  const [importingId, setImportingId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);

  const pollRef = useRef<NodeJS.Timeout | null>(null);
  const pollCountRef = useRef<number>(0);

  // --------------- fetch usage & session list ---------------

  const fetchUsage = useCallback(async () => {
    try {
      const data = await apiClient<DiscoveryUsage>('/api/supplier-intelligence/usage');
      setUsage(data);
    } catch {
      // non-critical — usage bar stays hidden
    }
  }, []);

  const fetchSessions = useCallback(async () => {
    try {
      const data = await apiClient<DiscoverySession[]>('/api/supplier-intelligence/sessions');
      // Filter to sessions for this PR
      const prSessions = data.filter(s => s.purchase_request_id === purchaseRequest.id);
      setSessions(prSessions);
      return prSessions;
    } catch (err: any) {
      setError(err?.message || 'Failed to load discovery sessions');
      return [];
    }
  }, [purchaseRequest.id]);

  const fetchCandidates = useCallback(async (sessionId: string) => {
    try {
      const data = await apiClient<DiscoveredSupplier[]>(
        `/api/supplier-intelligence/candidates?session_id=${sessionId}`
      );
      setCandidates(data);
    } catch (err: any) {
      setError(err?.message || 'Failed to load candidates');
    }
  }, []);

  // --------------- polling ---------------

  const pollStatus = useCallback(async (sessionId: string) => {
    pollCountRef.current += 1;
    if (pollCountRef.current > 75) {
      // ~3.75 minutes timeout
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      setError('Discovery is taking longer than expected. Please check back shortly.');
      return;
    }

    try {
      const status = await apiClient<{
        status: DiscoverySessionStatus;
        candidates_found: number;
        steps_completed?: any[];
        error_message?: string;
      }>(
        `/api/supplier-intelligence/sessions/${sessionId}/status`
      );
      setActiveSessionStatus(status.status);
      if (status.steps_completed) {
        setActiveSteps(status.steps_completed);
      }
      if (status.error_message) {
        setActiveErrorMessage(status.error_message);
      }

      // If candidates have been discovered during active search, refresh them
      if (status.candidates_found > 0) {
        fetchCandidates(sessionId);
      }

      if (status.status !== 'queued' && status.status !== 'running') {
        // Done — stop polling and fetch final candidates
        if (pollRef.current) {
          clearInterval(pollRef.current);
          pollRef.current = null;
        }
        await fetchCandidates(sessionId);
        await fetchSessions();
        await fetchUsage();
      }
    } catch {
      // transient — keep polling
    }
  }, [fetchCandidates, fetchSessions, fetchUsage]);

  const startPolling = useCallback((sessionId: string) => {
    pollCountRef.current = 0;
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(() => pollStatus(sessionId), 3000);
  }, [pollStatus]);

  // --------------- initial load ---------------

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchSessions(), fetchUsage()]).then(([prSessions]) => {
      // Resume polling if there's an in-progress session
      const inProgress = prSessions.find(
        s => s.status === 'queued' || s.status === 'running'
      );
      if (inProgress) {
        setActiveSessionId(inProgress.id);
        setActiveSessionStatus(inProgress.status);
        setActiveSteps(inProgress.steps_completed || []);
        setActiveErrorMessage(inProgress.error_message || null);
        fetchCandidates(inProgress.id);
        startPolling(inProgress.id);
      } else if (prSessions.length > 0) {
        const latest = prSessions[0];
        setActiveSessionId(latest.id);
        setActiveSessionStatus(latest.status);
        setActiveSteps(latest.steps_completed || []);
        setActiveErrorMessage(latest.error_message || null);
        fetchCandidates(latest.id);
      }
    }).finally(() => setLoading(false));

    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [fetchSessions, fetchUsage, fetchCandidates, startPolling]);

  // --------------- start new session ---------------

  const handleStartDiscovery = async () => {
    setStarting(true);
    setError(null);
    try {
      const session = await apiClient<{ session_id: string; status: DiscoverySessionStatus }>(
        '/api/supplier-intelligence/sessions',
        {
          method: 'POST',
          body: { purchase_request_id: purchaseRequest.id },
        }
      );
      setActiveSessionId(session.session_id);
      setActiveSessionStatus(session.status);
      setActiveSteps([]);
      setActiveErrorMessage(null);
      setCandidates([]);
      await fetchSessions();
      startPolling(session.session_id);
    } catch (err: any) {
      setError(err?.message || 'Failed to start supplier discovery');
    } finally {
      setStarting(false);
    }
  };

  // --------------- import ---------------

  const handleImport = async (candidate: DiscoveredSupplier) => {
    setImportingId(candidate.id);
    setCandidateErrorMap(prev => ({ ...prev, [candidate.id]: null }));
    setError(null);
    try {
      const result = await apiClient<{
        supplier_id: string;
        already_existed: boolean;
        message: string;
        supplier_name?: string;
      }>(
        `/api/supplier-intelligence/candidates/${candidate.id}/import`,
        { method: 'POST', body: {} }
      );

      // Only update candidate status upon confirmed backend success
      setCandidates(prev => prev.map(c => c.id === candidate.id ? {
        ...c,
        import_status: 'imported',
        imported_supplier_id: result.supplier_id,
      } : c));

      // Display clear success confirmation toast
      setSuccessToast({
        supplierId: result.supplier_id,
        message: 'Supplier imported successfully. You can review it in Suppliers.',
      });

      // Refresh candidates list from backend for complete sync
      if (activeSessionId) await fetchCandidates(activeSessionId);
      await fetchSessions();
      onImported(result.supplier_id);
    } catch (err: any) {
      // On failure: keep the candidate visible and display the actual error
      const msg = err?.message || 'Failed to import supplier candidate. Please try again.';
      setError(msg);
      setCandidateErrorMap(prev => ({ ...prev, [candidate.id]: msg }));
    } finally {
      setImportingId(null);
    }
  };

  // --------------- reject ---------------

  const handleReject = async (candidate: DiscoveredSupplier) => {
    setRejectingId(candidate.id);
    try {
      await apiClient(
        `/api/supplier-intelligence/candidates/${candidate.id}/reject`,
        { method: 'PATCH' }
      );
      if (activeSessionId) await fetchCandidates(activeSessionId);
    } catch (err: any) {
      setError(err?.message || 'Failed to reject candidate');
    } finally {
      setRejectingId(null);
    }
  };

  // --------------- session switcher ---------------

  const switchSession = async (sessionId: string) => {
    const session = sessions.find(s => s.id === sessionId);
    if (!session) return;
    setActiveSessionId(sessionId);
    setActiveSessionStatus(session.status);
    setActiveSteps(session.steps_completed || []);
    setActiveErrorMessage(session.error_message || null);
    setCandidates([]);
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (session.status === 'queued' || session.status === 'running') {
      startPolling(sessionId);
    } else {
      await fetchCandidates(sessionId);
    }
  };

  const isInProgress =
    activeSessionStatus === 'queued' || activeSessionStatus === 'running';

  const pendingCandidates = candidates.filter(c => c.import_status === 'pending_review' && c.scrape_status === 'ok');
  const otherCandidates = candidates.filter(c => c.import_status !== 'pending_review' || c.scrape_status !== 'ok');

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-end">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/20 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Panel */}
      <div className="relative w-full max-w-2xl h-full bg-white shadow-2xl flex flex-col overflow-hidden">
        {/* ---- Header ---- */}
        <div className="border-b border-gray-200 px-6 py-4 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-blue-600" />
              <h2 className="text-lg font-semibold text-gray-900">Find Suppliers</h2>
            </div>
            <p className="text-sm text-gray-500 mt-0.5 truncate max-w-sm">
              {purchaseRequest.title}
              {purchaseRequest.category ? ` · ${purchaseRequest.category}` : ''}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* ---- Usage bar ---- */}
        {usage && (
          <div className="px-6 py-2 border-b border-gray-100 bg-gray-50">
            <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
              <span>Sessions this month</span>
              <span>
                {usage.sessions_count} / {usage.sessions_limit}
              </span>
            </div>
            <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-500 rounded-full transition-all"
                style={{
                  width: `${Math.min(100, (usage.sessions_count / usage.sessions_limit) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* ---- Body ---- */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
            </div>
          ) : (
            <div className="p-6 space-y-6">
              {/* Error banner */}
              {error && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
                  <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                  <span>{error}</span>
                  <button onClick={() => setError(null)} className="ml-auto">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Success confirmation toast */}
              {successToast && (
                <div className="flex items-center justify-between gap-3 p-3.5 bg-green-50 border border-green-200 rounded-lg text-sm text-green-900 shadow-sm animate-in fade-in duration-150">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2 className="w-5 h-5 text-green-600 shrink-0" />
                    <span className="font-medium truncate">{successToast.message}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (onViewSupplier) {
                          onViewSupplier(successToast.supplierId);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-700 hover:bg-green-800 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                    >
                      <span>View Supplier</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSuccessToast(null)}
                      className="p-1 text-green-600 hover:text-green-800 rounded transition-colors cursor-pointer"
                      title="Dismiss"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {/* How it works note */}
              {sessions.length === 0 && !isInProgress && (
                <div className="rounded-lg border border-blue-100 bg-blue-50 p-4 text-sm text-blue-800">
                  <div className="flex items-start gap-2">
                    <Info className="w-4 h-4 mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="font-medium">How supplier discovery works</p>
                      <ul className="mt-1 space-y-1 list-disc list-inside text-blue-700">
                        <li>Searches the web using your Purchase Request details</li>
                        <li>Scrapes matching supplier websites for contact info</li>
                        <li>Uses AI to extract structured supplier profiles</li>
                        <li>Takes ~30–60 seconds to complete</li>
                        <li>Imported suppliers enter as <strong>Pending</strong> — review before RFQ dispatch</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {/* Previous sessions picker */}
              {sessions.length > 1 && (
                <div>
                  <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                    Discovery runs
                  </label>
                  <div className="mt-1 flex flex-wrap gap-2">
                    {sessions.map(s => (
                      <button
                        key={s.id}
                        onClick={() => switchSession(s.id)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border transition-colors ${
                          s.id === activeSessionId
                            ? 'border-blue-500 bg-blue-50 text-blue-700'
                            : 'border-gray-200 text-gray-600 hover:border-gray-300 hover:bg-gray-50'
                        }`}
                      >
                        {statusIcon(s.status)}
                        <span>{new Date(s.created_at).toLocaleDateString()}</span>
                        {s.candidates_found > 0 && (
                          <span className="text-xs text-gray-400">({s.candidates_found})</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Active session status */}
              {activeSessionId && activeSessionStatus && (
                <div
                  className={`flex flex-col gap-2 p-3.5 rounded-lg border ${
                    activeSessionStatus === 'completed'
                      ? 'border-green-200 bg-green-50'
                      : activeSessionStatus === 'partial_failure'
                      ? 'border-amber-200 bg-amber-50'
                      : activeSessionStatus === 'failed'
                      ? 'border-red-200 bg-red-50'
                      : 'border-blue-200 bg-blue-50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {statusIcon(activeSessionStatus)}
                    <span className="text-sm font-semibold text-gray-800">
                      {statusLabel(activeSessionStatus)}
                    </span>
                    {activeSessionStatus === 'completed' && (
                      <span className="text-sm text-green-700 ml-auto font-medium">
                        {candidates.filter(c => c.scrape_status === 'ok').length} verified candidates
                      </span>
                    )}
                  </div>

                  {/* Progress details during active search/scrape */}
                  {isInProgress && (
                    <div className="text-xs text-gray-600 mt-0.5 space-y-1">
                      {activeSteps.length === 0 ? (
                        <p className="flex items-center gap-1.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                          Initiating web search across industrial directories and supplier portals…
                        </p>
                      ) : (
                        (() => {
                          const searchStep = activeSteps.find(s => s.step === 'search');
                          const scrapeSteps = activeSteps.filter(s => s.step === 'scrape');
                          const latestScrape = scrapeSteps[scrapeSteps.length - 1];
                          return (
                            <div className="space-y-1">
                              {searchStep && (
                                <p className="text-blue-800 font-medium">
                                  ✓ Identified {searchStep.result_count} supplier sources via Olostep search
                                </p>
                              )}
                              {latestScrape && (
                                <p className="flex items-center gap-1.5 text-blue-700">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-500" />
                                  Analyzing candidate website {scrapeSteps.length} of 5: {latestScrape.company_name || latestScrape.url}
                                </p>
                              )}
                            </div>
                          );
                        })()
                      )}
                    </div>
                  )}

                  {/* Partial failure notice */}
                  {activeSessionStatus === 'partial_failure' && (
                    <p className="text-xs text-amber-800 mt-1">
                      Some websites were unreachable or blocked, but valid supplier profiles were successfully extracted below.
                    </p>
                  )}

                  {/* Failure detail */}
                  {activeSessionStatus === 'failed' && (
                    <p className="text-xs text-red-700 mt-1">
                      {activeErrorMessage || sessions.find(s => s.id === activeSessionId)?.error_message || 'Discovery could not find or extract suppliers for this request.'}
                    </p>
                  )}
                </div>
              )}

              {/* Search query */}
              {sessions.find(s => s.id === activeSessionId)?.search_query && (
                <div className="text-xs text-gray-400 flex items-start gap-1">
                  <Search className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  <span className="italic">
                    Query: "{sessions.find(s => s.id === activeSessionId)!.search_query}"
                  </span>
                </div>
              )}

              {/* Candidate list — pending review */}
              {pendingCandidates.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-gray-700">
                    Candidates — {pendingCandidates.length} to review
                  </h3>
                  {pendingCandidates.map(c => (
                    <CandidateCard
                      key={c.id}
                      candidate={
                        importingId === c.id || rejectingId === c.id
                          ? { ...c }
                          : c
                      }
                      isImporting={importingId === c.id}
                      errorMessage={candidateErrorMap[c.id]}
                      onImport={handleImport}
                      onReject={handleReject}
                      onViewSupplier={onViewSupplier}
                    />
                  ))}
                </div>
              )}

              {/* Other candidates (imported/rejected/failed) */}
              {otherCandidates.length > 0 && (
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-gray-500">
                    Other results ({otherCandidates.length})
                  </h3>
                  {otherCandidates.map(c => (
                    <CandidateCard
                      key={c.id}
                      candidate={c}
                      isImporting={importingId === c.id}
                      errorMessage={candidateErrorMap[c.id]}
                      onImport={handleImport}
                      onReject={handleReject}
                      onViewSupplier={onViewSupplier}
                    />
                  ))}
                </div>
              )}

              {/* Empty state when session done but no results */}
              {activeSessionId &&
                activeSessionStatus &&
                !isInProgress &&
                candidates.length === 0 && (
                  <div className="text-center py-12 text-gray-500">
                    <Search className="w-10 h-10 text-gray-300 mx-auto mb-3" />
                    <p className="font-medium">No candidates found</p>
                    <p className="text-sm mt-1">
                      Try starting a new search — results depend on Olostep search coverage.
                    </p>
                  </div>
                )}
            </div>
          )}
        </div>

        {/* ---- Footer — Start / Re-run ---- */}
        <div className="border-t border-gray-200 px-6 py-4 bg-gray-50">
          <button
            onClick={handleStartDiscovery}
            disabled={starting || isInProgress || (usage?.sessions_remaining === 0)}
            className={`w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg font-medium text-sm transition-colors ${
              starting || isInProgress || usage?.sessions_remaining === 0
                ? 'bg-gray-100 text-gray-400 cursor-not-allowed'
                : 'bg-blue-600 text-white hover:bg-blue-700'
            }`}
          >
            {starting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Starting discovery…
              </>
            ) : isInProgress ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Discovery in progress…
              </>
            ) : sessions.length > 0 ? (
              <>
                <RefreshCw className="w-4 h-4" />
                Run new search
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Find Suppliers with AI
              </>
            )}
          </button>
          {usage?.sessions_remaining === 0 && (
            <p className="text-xs text-center text-red-500 mt-2">
              Monthly session limit reached. Resets next month.
            </p>
          )}
          <p className="text-xs text-center text-gray-400 mt-2">
            Powered by Olostep web search · ~8–10 credits per search
          </p>
        </div>
      </div>
    </div>
  );
};
