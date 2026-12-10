import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Archive,
  Database,
  Eye,
  Mail,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  UserX,
  Users,
} from 'lucide-react';
import type { OrderRecord, RegisteredUser } from '../utils/storage';
import type { CustomerMessage } from '../utils/supabaseCms';
import {
  type SupportRequestRecord,
  adminDeleteCustomerMessage,
} from '../utils/supabaseOrders';
import {
  type DataDeletionRequestRecord,
  adminArchiveOrder,
  adminDeleteCustomerAccount,
  adminDeleteSupportRequest,
  adminDeleteTestOrder,
  adminListDeletionRequests,
  adminUpdateDeletionRequest,
} from '../utils/siteHub';

type DataMgmtSection = 'CUSTOMERS' | 'ORDERS' | 'MESSAGES' | 'SUPPORT' | 'DELETIONS';

interface AdminDataManagementPanelProps {
  customers: RegisteredUser[];
  orders: OrderRecord[];
  messages: CustomerMessage[];
  supportRequests: SupportRequestRecord[];
  currentAdminEmail?: string | null;
  onReloadCustomers: () => Promise<void>;
  onReloadOrders: () => Promise<void>;
  onReloadMessages: () => Promise<void>;
  onReloadSupportRequests: () => Promise<void>;
  onAdminOrdersUpdated?: () => Promise<void> | void;
}

export const AdminDataManagementPanel: React.FC<AdminDataManagementPanelProps> = ({
  customers,
  orders,
  messages,
  supportRequests,
  currentAdminEmail,
  onReloadCustomers,
  onReloadOrders,
  onReloadMessages,
  onReloadSupportRequests,
  onAdminOrdersUpdated,
}) => {
  const [section, setSection] = useState<DataMgmtSection>('CUSTOMERS');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderArchiveFilter, setOrderArchiveFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [inspectRecord, setInspectRecord] = useState<{ title: string; payload: unknown } | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    key: string;
    label: string;
    warning: string;
    run: () => Promise<void>;
  } | null>(null);

  const [deletionRequests, setDeletionRequests] = useState<DataDeletionRequestRecord[]>([]);
  const [deletionsLoading, setDeletionsLoading] = useState(false);
  const [deletionNotes, setDeletionNotes] = useState<Record<string, string>>({});
  const [deletionStatuses, setDeletionStatuses] = useState<Record<string, DataDeletionRequestRecord['status']>>({});

  const loadDeletionRequests = useCallback(async () => {
    setDeletionsLoading(true);
    const res = await adminListDeletionRequests();
    setDeletionsLoading(false);
    if (!res.ok) {
      setError(res.error || 'Failed to load data deletion requests.');
      return;
    }
    setDeletionRequests(res.requests || []);
  }, []);

  useEffect(() => {
    void loadDeletionRequests();
  }, [loadDeletionRequests]);

  const q = searchQuery.trim().toLowerCase();

  const filteredCustomers = useMemo(() => {
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        (c.userId || '').toLowerCase().includes(q),
    );
  }, [customers, q]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (orderArchiveFilter === 'ACTIVE' && o.archivedAt) return false;
      if (orderArchiveFilter === 'ARCHIVED' && !o.archivedAt) return false;
      if (!q) return true;
      return (
        o.id.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerEmail.toLowerCase().includes(q) ||
        o.status.toLowerCase().includes(q)
      );
    });
  }, [orders, orderArchiveFilter, q]);

  const customerById = useMemo(() => {
    const map = new Map<string, RegisteredUser>();
    for (const c of customers) {
      if (c.userId) map.set(c.userId, c);
    }
    return map;
  }, [customers]);

  const filteredMessages = useMemo(() => {
    if (!q) return messages;
    return messages.filter((m) => {
      const rec = customerById.get(m.recipientUserId);
      return (
        m.subject.toLowerCase().includes(q) ||
        m.body.toLowerCase().includes(q) ||
        m.recipientUserId.toLowerCase().includes(q) ||
        (rec?.email || '').toLowerCase().includes(q) ||
        (rec?.name || '').toLowerCase().includes(q)
      );
    });
  }, [messages, customerById, q]);

  const filteredSupport = useMemo(() => {
    if (!q) return supportRequests;
    return supportRequests.filter(
      (sr) =>
        sr.ticketCode.toLowerCase().includes(q) ||
        sr.requesterName.toLowerCase().includes(q) ||
        sr.requesterEmail.toLowerCase().includes(q) ||
        sr.topic.toLowerCase().includes(q) ||
        sr.message.toLowerCase().includes(q),
    );
  }, [supportRequests, q]);

  const filteredDeletions = useMemo(() => {
    if (!q) return deletionRequests;
    return deletionRequests.filter(
      (d) =>
        d.request_code.toLowerCase().includes(q) ||
        d.requester_name.toLowerCase().includes(q) ||
        d.requester_email.toLowerCase().includes(q) ||
        (d.reason || '').toLowerCase().includes(q),
    );
  }, [deletionRequests, q]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(''), 4000);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="lbl text-[var(--cobalt)] inline-flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5" />
            <span>Admin Data Management &amp; Retention Desk</span>
          </div>
          <p className="text-[12.5px] text-[var(--muted)] m-0 mt-0.5 max-w-2xl">
            Inspect, search, archive, or delete non-protected records with explicit confirmation. Verified admin accounts cannot be deleted here; paid orders are archived rather than permanently erased.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setError('');
            void onReloadCustomers();
            void onReloadOrders();
            void onReloadMessages();
            void onReloadSupportRequests();
            void loadDeletionRequests();
          }}
          className="h-8 px-3 border border-[var(--cobalt)] text-[var(--cobalt)] bg-transparent lbl text-[9.5px] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--cobalt)] hover:text-white transition-colors"
        >
          <RefreshCw className={`w-3 h-3 ${deletionsLoading ? 'animate-spin' : ''}`} />
          <span>Sync All Datasets</span>
        </button>
      </div>

      {/* Sub-navigation tabs (no pills) */}
      <div className="flex flex-wrap border border-[var(--rule)] bg-[var(--sheet)]">
        {(
          [
            { id: 'CUSTOMERS', label: `Customers (${customers.length})`, icon: Users },
            { id: 'ORDERS', label: `Orders (${orders.length})`, icon: ShoppingBag },
            { id: 'MESSAGES', label: `Messages (${messages.length})`, icon: Mail },
            { id: 'SUPPORT', label: `Support (${supportRequests.length})`, icon: AlertCircle },
            { id: 'DELETIONS', label: `Deletion Requests (${deletionRequests.length})`, icon: UserX },
          ] as const
        ).map((tabItem) => {
          const Icon = tabItem.icon;
          const active = section === tabItem.id;
          return (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => {
                setSection(tabItem.id);
                setConfirmAction(null);
              }}
              className={`h-9 px-3.5 lbl text-[9.5px] border-0 border-r border-[var(--rule-soft)] inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--cobalt)] text-white'
                  : 'bg-transparent text-[var(--ink)] hover:bg-[var(--paper)]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tabItem.label}</span>
            </button>
          );
        })}
      </div>

      {/* Search & Orders archive filter */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by name, email, order ID, code, or keyword..."
            aria-label="Search records"
            className="w-full h-9 pl-9 pr-3 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] focus:border-[var(--cobalt)] focus:outline-none"
          />
        </div>
        {section === 'ORDERS' && (
          <select
            value={orderArchiveFilter}
            onChange={(e) => setOrderArchiveFilter(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
            aria-label="Filter active or archived orders"
            className="h-9 px-3 bg-[var(--paper)] border border-[var(--rule-soft)] lbl text-[9.5px]"
          >
            <option value="ALL">All Orders ({orders.length})</option>
            <option value="ACTIVE">Active Only</option>
            <option value="ARCHIVED">Archived Only</option>
          </select>
        )}
      </div>

      {error && (
        <div
          role="alert"
          className="p-3 bg-[var(--sheet)] border border-[var(--vermilion)] text-[12px] text-[var(--vermilion)]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="p-3 bg-[var(--sheet)] border border-[var(--cobalt)] text-[12px] text-[var(--cobalt)]"
        >
          {notice}
        </div>
      )}

      {/* Inline Explicit Confirmation Dialog */}
      {confirmAction && (
        <div
          role="alertdialog"
          aria-label="Confirm destructive action"
          className="p-4 bg-[var(--sheet)] border border-[var(--vermilion)] space-y-3"
        >
          <div className="lbl text-[10px] text-[var(--vermilion)]">
            Confirmation Required · {confirmAction.label}
          </div>
          <p className="text-[12.5px] text-[var(--ink)] m-0">{confirmAction.warning}</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={Boolean(busyKey)}
              onClick={async () => {
                setError('');
                setBusyKey(confirmAction.key);
                await confirmAction.run();
                setBusyKey(null);
                setConfirmAction(null);
              }}
              className="h-8 px-4 bg-[var(--vermilion)] text-white border-0 lbl text-[9.5px] cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60"
            >
              {busyKey === confirmAction.key ? 'Processing...' : 'Confirm Action'}
            </button>
            <button
              type="button"
              disabled={Boolean(busyKey)}
              onClick={() => setConfirmAction(null)}
              className="box lbl"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Inspect Record Drawer/Panel */}
      {inspectRecord && (
        <div className="p-4 bg-[var(--paper)] border border-[var(--cobalt)] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="lbl text-[10px] text-[var(--cobalt)]">{inspectRecord.title}</span>
            <button type="button" onClick={() => setInspectRecord(null)} className="box lbl">
              Close Inspect
            </button>
          </div>
          <pre className="m-0 p-3 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[11px] font-mono overflow-x-auto max-h-60">
            {JSON.stringify(inspectRecord.payload, null, 2)}
          </pre>
        </div>
      )}

      {/* CUSTOMERS */}
      {section === 'CUSTOMERS' && (
        <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
          {filteredCustomers.length === 0 ? (
            <p className="p-4 text-[12.5px] text-[var(--muted)] m-0">No matching customer accounts.</p>
          ) : (
            filteredCustomers.map((u) => {
              const isSelfOrAdmin =
                Boolean(u.isAdminAccount) ||
                (Boolean(currentAdminEmail) &&
                  u.email.toLowerCase() === String(currentAdminEmail).toLowerCase());
              const key = u.userId || u.email;
              return (
                <div
                  key={key}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-[13.5px]">{u.name}</strong>
                      <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule-soft)] text-[var(--muted)]">
                        {u.status || 'active'}
                      </span>
                      {isSelfOrAdmin && (
                        <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--cobalt)] text-[var(--cobalt)] inline-flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          <span>Protected Admin</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[12px] text-[var(--muted)] truncate">
                      {u.email} · {u.ordersCount} orders ({u.paidOrdersCount || 0} paid)
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setInspectRecord({
                          title: `Customer · ${u.email}`,
                          payload: u,
                        })
                      }
                      className="box lbl inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Inspect</span>
                    </button>
                    <button
                      type="button"
                      disabled={isSelfOrAdmin || !u.userId || busyKey === `cust:${key}`}
                      onClick={() => {
                        if (!u.userId || isSelfOrAdmin) return;
                        setConfirmAction({
                          key: `cust:${key}`,
                          label: `Delete Customer (${u.email})`,
                          warning:
                            'This permanently removes the non-admin customer auth account and unlinked personal profile data. Paid order ledgers remain intact if protected by financial history.',
                          run: async () => {
                            const res = await adminDeleteCustomerAccount(u.userId!);
                            if (!res.ok) {
                              setError(res.error || 'Failed to delete customer account.');
                              return;
                            }
                            await onReloadCustomers();
                            flashNotice(`Deleted customer account ${u.email}.`);
                          },
                        });
                      }}
                      className="box lbl text-[var(--vermilion)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{isSelfOrAdmin ? 'Locked' : 'Delete'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* ORDERS */}
      {section === 'ORDERS' && (
        <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
          {filteredOrders.length === 0 ? (
            <p className="p-4 text-[12.5px] text-[var(--muted)] m-0">No matching orders found.</p>
          ) : (
            filteredOrders.map((o) => {
              const isPaid = o.status === 'Paid' || o.status === 'Fulfilled' || o.status === 'Refunded';
              return (
                <div
                  key={o.id}
                  className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11.5px] font-medium">{o.id}</span>
                      <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule)]">
                        {o.status}
                      </span>
                      {o.archivedAt && (
                        <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--muted)] text-[var(--muted)]">
                          Archived
                        </span>
                      )}
                      <strong className="text-[12.5px] tabular-nums">{o.totalFormatted}</strong>
                    </div>
                    <div className="text-[12px] text-[var(--muted)] truncate">
                      {o.customerName} ({o.customerEmail}) · {o.items.map((i) => i.title).join(', ')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setInspectRecord({
                          title: `Order · ${o.id}`,
                          payload: o,
                        })
                      }
                      className="box lbl inline-flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      <span>Inspect</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `arch:${o.id}`}
                      onClick={async () => {
                        setError('');
                        setBusyKey(`arch:${o.id}`);
                        const res = await adminArchiveOrder(
                          o.id,
                          !o.archivedAt,
                          o.archivedAt ? undefined : 'Archived via Admin Data Management',
                        );
                        setBusyKey(null);
                        if (!res.ok) {
                          setError(res.error || 'Failed to update order archive state.');
                          return;
                        }
                        await onReloadOrders();
                        await onAdminOrdersUpdated?.();
                        flashNotice(
                          o.archivedAt ? `Restored order ${o.id}.` : `Archived order ${o.id}.`,
                        );
                      }}
                      className="box lbl inline-flex items-center gap-1"
                    >
                      <Archive className="w-3 h-3" />
                      <span>{o.archivedAt ? 'Restore' : 'Archive'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isPaid || busyKey === `delord:${o.id}`}
                      title={
                        isPaid
                          ? 'Paid/fulfilled orders are protected from permanent deletion. Use Archive instead.'
                          : 'Permanently delete unpaid/test order'
                      }
                      onClick={() => {
                        if (isPaid) return;
                        setConfirmAction({
                          key: `delord:${o.id}`,
                          label: `Delete Unpaid Test Order (${o.id})`,
                          warning:
                            'Permanently deletes this unpaid/rejected/failed test order and its items. Paid orders cannot be deleted.',
                          run: async () => {
                            const res = await adminDeleteTestOrder(o.id);
                            if (!res.ok) {
                              setError(res.error || 'Failed to delete test order.');
                              return;
                            }
                            await onReloadOrders();
                            await onAdminOrdersUpdated?.();
                            flashNotice(`Deleted test order ${o.id}.`);
                          },
                        });
                      }}
                      className="box lbl text-[var(--vermilion)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{isPaid ? 'Paid Locked' : 'Delete Test'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* CUSTOMER MESSAGES */}
      {section === 'MESSAGES' && (
        <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
          {filteredMessages.length === 0 ? (
            <p className="p-4 text-[12.5px] text-[var(--muted)] m-0">No matching inbox messages.</p>
          ) : (
            filteredMessages.map((msg) => {
              const rec = customerById.get(msg.recipientUserId);
              return (
              <div
                key={msg.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[13px] font-medium truncate">{msg.subject}</div>
                  <div className="text-[11.5px] text-[var(--muted)] truncate">
                    To {rec?.name || rec?.email || msg.recipientUserId} ·{' '}
                    {new Date(msg.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setInspectRecord({
                        title: `Message · ${msg.subject}`,
                        payload: msg,
                      })
                    }
                    className="box lbl inline-flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Inspect</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmAction({
                        key: `msg:${msg.id}`,
                        label: `Delete Message (${msg.subject})`,
                        warning: 'Permanently delete this customer inbox message.',
                        run: async () => {
                          const res = await adminDeleteCustomerMessage(msg.id);
                          if (!res.ok) {
                            setError(res.error || 'Failed to delete message.');
                            return;
                          }
                          await onReloadMessages();
                          flashNotice('Deleted customer inbox message.');
                        },
                      })
                    }
                    className="box lbl text-[var(--vermilion)] inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
              );
            })
          )}
        </div>
      )}

      {/* SUPPORT REQUESTS */}
      {section === 'SUPPORT' && (
        <div className="divide-y divide-[var(--rule-soft)] border border-[var(--rule-soft)] bg-[var(--paper)]">
          {filteredSupport.length === 0 ? (
            <p className="p-4 text-[12.5px] text-[var(--muted)] m-0">No matching support requests.</p>
          ) : (
            filteredSupport.map((sr) => (
              <div
                key={sr.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] text-[var(--cobalt)]">{sr.ticketCode}</span>
                    <strong className="text-[13px]">{sr.topic}</strong>
                    <span className="lbl text-[8.5px] px-1.5 py-0.5 border border-[var(--rule-soft)]">
                      {sr.status}
                    </span>
                  </div>
                  <div className="text-[11.5px] text-[var(--muted)] truncate">
                    {sr.requesterName} ({sr.requesterEmail}) · {new Date(sr.createdAt).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setInspectRecord({
                        title: `Support Request · ${sr.ticketCode}`,
                        payload: sr,
                      })
                    }
                    className="box lbl inline-flex items-center gap-1"
                  >
                    <Eye className="w-3 h-3" />
                    <span>Inspect</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmAction({
                        key: `sr:${sr.id}`,
                        label: `Delete Support Request (${sr.ticketCode})`,
                        warning: 'Permanently delete this support ticket from Supabase.',
                        run: async () => {
                          const res = await adminDeleteSupportRequest(sr.id);
                          if (!res.ok) {
                            setError(res.error || 'Failed to delete support request.');
                            return;
                          }
                          await onReloadSupportRequests();
                          flashNotice(`Deleted support request ${sr.ticketCode}.`);
                        },
                      })
                    }
                    className="box lbl text-[var(--vermilion)] inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* DATA DELETION REQUESTS */}
      {section === 'DELETIONS' && (
        <div className="space-y-3">
          {filteredDeletions.length === 0 ? (
            <div className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] text-[12.5px] text-[var(--muted)]">
              No privacy data deletion requests submitted yet.
            </div>
          ) : (
            filteredDeletions.map((req) => (
              <div
                key={req.id}
                className="p-4 bg-[var(--paper)] border border-[var(--rule-soft)] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-[11px] text-[var(--cobalt)] mr-2">
                      {req.request_code}
                    </span>
                    <strong className="text-[13.5px]">{req.requester_name}</strong>{' '}
                    <span className="text-[12px] text-[var(--muted)]">({req.requester_email})</span>
                  </div>
                  <span className="lbl text-[9px] px-2 py-0.5 border border-[var(--rule)]">
                    {req.status}
                  </span>
                </div>
                {req.reason && (
                  <p className="text-[12px] text-[var(--ink)] m-0 bg-[var(--sheet)] p-2.5 border border-[var(--rule-soft)]">
                    {req.reason}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={deletionStatuses[req.id] || req.status}
                    onChange={(e) =>
                      setDeletionStatuses((prev) => ({
                        ...prev,
                        [req.id]: e.target.value as DataDeletionRequestRecord['status'],
                      }))
                    }
                    aria-label={`Deletion status for ${req.request_code}`}
                    className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] lbl text-[9.5px]"
                  >
                    <option value="pending">Pending</option>
                    <option value="in_review">In Review</option>
                    <option value="completed">Completed</option>
                    <option value="rejected">Rejected</option>
                  </select>
                  <input
                    type="text"
                    value={deletionNotes[req.id] ?? req.admin_note ?? ''}
                    onChange={(e) =>
                      setDeletionNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    placeholder="Admin resolution note"
                    className="h-8 px-2.5 bg-[var(--sheet)] border border-[var(--rule-soft)] text-[12px]"
                  />
                  <button
                    type="button"
                    disabled={busyKey === `delreq:${req.id}`}
                    onClick={async () => {
                      setError('');
                      setBusyKey(`delreq:${req.id}`);
                      const res = await adminUpdateDeletionRequest({
                        deletionRequestId: req.id,
                        deletionStatus: deletionStatuses[req.id] || req.status,
                        adminNote: (deletionNotes[req.id] ?? req.admin_note ?? '').trim() || null,
                      });
                      setBusyKey(null);
                      if (!res.ok) {
                        setError(res.error || 'Failed to update deletion request.');
                        return;
                      }
                      await loadDeletionRequests();
                      flashNotice(`Updated deletion request ${req.request_code}.`);
                    }}
                    className="h-8 px-3 bg-[var(--cobalt)] text-white border-0 lbl text-[9.5px] cursor-pointer hover:bg-[var(--ink)] disabled:opacity-60"
                  >
                    {busyKey === `delreq:${req.id}` ? 'Saving...' : 'Save Status'}
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
};
