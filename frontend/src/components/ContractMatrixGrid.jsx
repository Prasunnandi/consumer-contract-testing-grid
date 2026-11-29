import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  XCircle,
  AlertCircle,
  Clock,
  ShieldCheck,
  ShieldAlert,
  Search,
  Filter,
  Layers,
  ArrowRight,
  ExternalLink,
  ChevronRight,
  RefreshCw,
  Info
} from 'lucide-react';

const DEFAULT_SERVICES = [
  'web-client',
  'mobile-app',
  'order-service',
  'payment-gateway',
  'inventory-service',
  'notification-worker',
  'reporting-api'
];

const DEFAULT_CONTRACTS = [
  {
    id: 'ct-101',
    consumer: 'web-client',
    consumerVersion: 'v2.14.0',
    provider: 'order-service',
    providerVersion: 'v3.2.1',
    status: 'VERIFIED',
    environment: 'PRODUCTION',
    lastVerified: '2026-11-28 14:22:00',
    endpoint: 'POST /api/v1/orders',
    schemaVersion: 'Pact v4',
    breakingChanges: 0,
    canDeploy: true
  },
  {
    id: 'ct-102',
    consumer: 'web-client',
    consumerVersion: 'v2.14.0',
    provider: 'payment-gateway',
    providerVersion: 'v4.0.0',
    status: 'VERIFIED',
    environment: 'PRODUCTION',
    lastVerified: '2026-11-28 15:10:00',
    endpoint: 'POST /api/v1/charge',
    schemaVersion: 'Pact v4',
    breakingChanges: 0,
    canDeploy: true
  },
  {
    id: 'ct-103',
    consumer: 'mobile-app',
    consumerVersion: 'v1.8.3',
    provider: 'order-service',
    providerVersion: 'v3.2.1',
    status: 'FAILED',
    environment: 'STAGING',
    lastVerified: '2026-11-29 06:45:12',
    endpoint: 'GET /api/v1/orders/:id',
    schemaVersion: 'Pact v4',
    breakingChanges: 2,
    breakingSummary: "Field 'delivery_estimate_epoch' removed from payload response",
    canDeploy: false
  },
  {
    id: 'ct-104',
    consumer: 'mobile-app',
    consumerVersion: 'v1.8.3',
    provider: 'notification-worker',
    providerVersion: 'v1.1.0',
    status: 'VERIFIED',
    environment: 'PRODUCTION',
    lastVerified: '2026-11-27 19:30:00',
    endpoint: 'POST /v1/push-tokens',
    schemaVersion: 'Pact v4',
    breakingChanges: 0,
    canDeploy: true
  },
  {
    id: 'ct-105',
    consumer: 'order-service',
    consumerVersion: 'v3.2.1',
    provider: 'inventory-service',
    providerVersion: 'v2.0.5',
    status: 'VERIFIED',
    environment: 'PRODUCTION',
    lastVerified: '2026-11-28 18:00:00',
    endpoint: 'POST /api/v2/reserve-stock',
    schemaVersion: 'Pact v4',
    breakingChanges: 0,
    canDeploy: true
  },
  {
    id: 'ct-106',
    consumer: 'order-service',
    consumerVersion: 'v3.2.1',
    provider: 'payment-gateway',
    providerVersion: 'v4.0.0',
    status: 'VERIFIED',
    environment: 'PRODUCTION',
    lastVerified: '2026-11-28 15:10:00',
    endpoint: 'POST /api/v1/settlements',
    schemaVersion: 'Pact v4',
    breakingChanges: 0,
    canDeploy: true
  },
  {
    id: 'ct-107',
    consumer: 'order-service',
    consumerVersion: 'v3.2.1',
    provider: 'reporting-api',
    providerVersion: 'v1.0.2',
    status: 'PENDING',
    environment: 'CANARY',
    lastVerified: '2026-11-29 05:12:00',
    endpoint: 'POST /events/order-placed',
    schemaVersion: 'Pact v4',
    breakingChanges: 0,
    canDeploy: false
  },
  {
    id: 'ct-108',
    consumer: 'inventory-service',
    consumerVersion: 'v2.0.5',
    provider: 'notification-worker',
    providerVersion: 'v1.1.0',
    status: 'VERIFIED',
    environment: 'PRODUCTION',
    lastVerified: '2026-11-26 12:00:00',
    endpoint: 'POST /v1/low-stock-alert',
    schemaVersion: 'Pact v4',
    breakingChanges: 0,
    canDeploy: true
  }
];

export default function ContractMatrixGrid({
  contracts = DEFAULT_CONTRACTS,
  services = DEFAULT_SERVICES,
  onSelectContract,
  onTriggerVerification
}) {
  const [selectedEnvironment, setSelectedEnvironment] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCellContract, setActiveCellContract] = useState(null);

  // Filtered contracts
  const filteredContracts = useMemo(() => {
    return contracts.filter(c => {
      const matchEnv = selectedEnvironment === 'ALL' || c.environment === selectedEnvironment;
      const matchStatus = selectedStatus === 'ALL' || c.status === selectedStatus;
      const matchSearch = !searchQuery || 
        c.consumer.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.provider.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (c.endpoint && c.endpoint.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchEnv && matchStatus && matchSearch;
    });
  }, [contracts, selectedEnvironment, selectedStatus, searchQuery]);

  // Lookup map: `${consumer}->${provider}` -> Contract
  const contractMap = useMemo(() => {
    const map = new Map();
    for (const c of filteredContracts) {
      map.set(`${c.consumer}->${c.provider}`, c);
    }
    return map;
  }, [filteredContracts]);

  // Stats calculation
  const stats = useMemo(() => {
    const total = contracts.length;
    const verified = contracts.filter(c => c.status === 'VERIFIED').length;
    const failed = contracts.filter(c => c.status === 'FAILED').length;
    const pending = contracts.filter(c => c.status === 'PENDING').length;
    const deployReady = contracts.every(c => c.environment !== 'PRODUCTION' || c.canDeploy);
    return { total, verified, failed, pending, deployReady };
  }, [contracts]);

  const handleCellClick = (contract) => {
    if (!contract) return;
    setActiveCellContract(contract);
    if (onSelectContract) {
      onSelectContract(contract);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6 text-slate-100">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-cyan-500/10 border border-cyan-500/20 rounded-xl text-cyan-400">
              <Layers className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white flex items-center space-x-2">
                <span>Consumer-Producer Compatibility Matrix</span>
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-mono font-normal">
                  Pact v4 Spec
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Multi-service bidirectional contract verification status and release compatibility grid
              </p>
            </div>
          </div>
        </div>

        {/* Global Deployability Banner */}
        <div className={`px-4 py-2 rounded-xl border flex items-center space-x-2 text-xs font-medium ${
          stats.failed > 0 
            ? 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
        }`}>
          {stats.failed > 0 ? (
            <>
              <ShieldAlert className="w-4 h-4 text-rose-400 animate-pulse" />
              <span>Can-I-Deploy: <strong className="font-semibold text-rose-300">BLOCKED</strong> ({stats.failed} breaking contracts)</span>
            </>
          ) : (
            <>
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Can-I-Deploy: <strong className="font-semibold text-emerald-300">SAFE TO DEPLOY</strong> ({stats.verified} verified)</span>
            </>
          )}
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center space-x-2 bg-slate-950/60 border border-slate-800 px-3 py-1.5 rounded-xl flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            type="text"
            placeholder="Search service, endpoint or version..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="bg-transparent border-none outline-none text-slate-200 placeholder-slate-500 w-full text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Environment filter */}
          <div className="flex items-center space-x-1 bg-slate-950/60 border border-slate-800 p-1 rounded-xl">
            {['ALL', 'PRODUCTION', 'STAGING', 'CANARY'].map(env => (
              <button
                key={env}
                onClick={() => setSelectedEnvironment(env)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  selectedEnvironment === env 
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40' 
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {env}
              </button>
            ))}
          </div>

          {/* Status filter */}
          <div className="flex items-center space-x-1 bg-slate-950/60 border border-slate-800 p-1 rounded-xl">
            {['ALL', 'VERIFIED', 'FAILED', 'PENDING'].map(st => (
              <button
                key={st}
                onClick={() => setSelectedStatus(st)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                  selectedStatus === st 
                    ? 'bg-slate-800 text-white border border-slate-700' 
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 2D Matrix Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950/40">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/80">
              <th className="p-3 font-semibold text-slate-400 uppercase tracking-wider text-[10px] sticky left-0 bg-slate-900/90 z-10">
                Consumer \ Producer
              </th>
              {services.map(prod => (
                <th key={prod} className="p-3 font-mono font-medium text-slate-300 text-[11px] min-w-[140px] text-center border-l border-slate-800/60">
                  <span className="truncate block max-w-[130px] mx-auto" title={prod}>
                    {prod}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {services.map(cons => (
              <tr key={cons} className="hover:bg-slate-800/20 transition-colors">
                <td className="p-3 font-mono font-medium text-slate-300 text-[11px] sticky left-0 bg-slate-900/90 z-10 border-r border-slate-800/60">
                  <div className="flex items-center space-x-1.5">
                    <span className="w-2 h-2 rounded-full bg-cyan-400/80" />
                    <span className="truncate max-w-[140px]" title={cons}>{cons}</span>
                  </div>
                </td>

                {services.map(prod => {
                  if (cons === prod) {
                    return (
                      <td key={prod} className="p-2 text-center bg-slate-950/80 border-l border-slate-800/40">
                        <span className="text-slate-700 font-mono text-[11px]">—</span>
                      </td>
                    );
                  }

                  const contract = contractMap.get(`${cons}->${prod}`);
                  if (!contract) {
                    return (
                      <td key={prod} className="p-2 text-center border-l border-slate-800/40 hover:bg-slate-800/30">
                        <span className="text-slate-600 font-mono text-[10px]">None</span>
                      </td>
                    );
                  }

                  const isVerified = contract.status === 'VERIFIED';
                  const isFailed = contract.status === 'FAILED';
                  const isPending = contract.status === 'PENDING';
                  const isSelected = activeCellContract?.id === contract.id;

                  return (
                    <td
                      key={prod}
                      onClick={() => handleCellClick(contract)}
                      className={`p-2 border-l border-slate-800/40 cursor-pointer transition-all duration-150 relative ${
                        isSelected 
                          ? 'ring-2 ring-cyan-400 bg-slate-800/80' 
                          : 'hover:bg-slate-800/50'
                      }`}
                    >
                      <div className={`p-2 rounded-lg border text-center flex flex-col items-center justify-center space-y-1 ${
                        isVerified
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : isFailed
                          ? 'bg-rose-500/15 border-rose-500/40 text-rose-300 animate-pulse'
                          : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                      }`}>
                        <div className="flex items-center space-x-1 text-[11px] font-semibold">
                          {isVerified && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />}
                          {isFailed && <XCircle className="w-3.5 h-3.5 text-rose-400" />}
                          {isPending && <Clock className="w-3.5 h-3.5 text-amber-400" />}
                          <span>{contract.status}</span>
                        </div>
                        <div className="text-[9px] font-mono text-slate-400 flex items-center space-x-1">
                          <span>{contract.consumerVersion}</span>
                          <ArrowRight className="w-2.5 h-2.5" />
                          <span>{contract.providerVersion}</span>
                        </div>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Selected Contract Inspection Panel */}
      {activeCellContract && (
        <div className="p-4 rounded-xl border border-slate-800 bg-slate-950/80 space-y-3 animate-in fade-in duration-200">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <div className="flex items-center space-x-2">
              <span className="font-mono text-xs font-semibold text-cyan-400">{activeCellContract.id}</span>
              <span className="text-slate-500">|</span>
              <span className="text-xs font-medium text-white">{activeCellContract.endpoint}</span>
            </div>
            <div className="flex items-center space-x-2">
              <span className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded-full border ${
                activeCellContract.status === 'VERIFIED'
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
              }`}>
                {activeCellContract.status}
              </span>
              <span className="text-[10px] text-slate-400 bg-slate-800 px-2 py-0.5 rounded">
                Env: {activeCellContract.environment}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/80">
              <div className="text-slate-400 text-[10px]">Consumer</div>
              <div className="font-mono font-medium text-slate-200 mt-0.5">{activeCellContract.consumer}</div>
              <div className="text-slate-500 text-[10px] font-mono">{activeCellContract.consumerVersion}</div>
            </div>

            <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/80">
              <div className="text-slate-400 text-[10px]">Provider</div>
              <div className="font-mono font-medium text-slate-200 mt-0.5">{activeCellContract.provider}</div>
              <div className="text-slate-500 text-[10px] font-mono">{activeCellContract.providerVersion}</div>
            </div>

            <div className="bg-slate-900/60 p-2.5 rounded-lg border border-slate-800/80">
              <div className="text-slate-400 text-[10px]">Last Verification Run</div>
              <div className="text-slate-200 font-mono text-[11px] mt-0.5">{activeCellContract.lastVerified}</div>
              <div className="text-slate-500 text-[10px]">Schema: {activeCellContract.schemaVersion}</div>
            </div>
          </div>

          {activeCellContract.breakingChanges > 0 && (
            <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-lg text-xs text-rose-300 flex items-start space-x-2">
              <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
              <div>
                <strong className="font-semibold">Breaking Schema Change Detected:</strong>
                <p className="mt-0.5 text-rose-300/90 font-mono text-[11px]">{activeCellContract.breakingSummary}</p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Legend & Summary */}
      <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-800">
        <div className="flex items-center space-x-4">
          <span className="font-medium text-slate-300">Matrix Legend:</span>
          <span className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-emerald-500/80" />
            <span>Verified</span>
          </span>
          <span className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-rose-500/80" />
            <span>Failed / Breaking Diff</span>
          </span>
          <span className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-amber-500/80" />
            <span>Pending Verification</span>
          </span>
          <span className="flex items-center space-x-1">
            <span className="w-2.5 h-2.5 rounded bg-slate-700" />
            <span>No Direct Interaction</span>
          </span>
        </div>

        <div className="text-slate-500">
          Showing {filteredContracts.length} of {contracts.length} active consumer pacts
        </div>
      </div>
    </div>
  );
}
