import { useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '../../../shared/components/dataGrid/DataGrid';
import { Check, CheckCircle2, Clock3, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { getProperties } from '../../properties/services/propertyService';
import {
    addAllowedEmail,
    getAllowedEmails,
    reissueInviteCode,
    removeAllowedEmail,
    updateAllowedEmailRole,
    updateClientModules,
    CLIENT_MODULES,
    DEFAULT_CLIENT_MODULES,
    type AllowedEmail,
    type ClientModule,
    type Role,
} from '../services/adminService';

type PropertyOption = { _id: string; title: string };

function AdminUsersPage() {
    const { user } = useAuth();
    const [entries, setEntries] = useState<AllowedEmail[]>([]);
    const [properties, setProperties] = useState<PropertyOption[]>([]);
    const [loading, setLoading] = useState(true);
    const [newEmail, setNewEmail] = useState('');
    const [newRole, setNewRole] = useState<Role>('staff');
    const [newPropertyIds, setNewPropertyIds] = useState<string[]>([]);
    const [newModules, setNewModules] = useState<ClientModule[]>(DEFAULT_CLIENT_MODULES);
    const [adding, setAdding] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [copiedId, setCopiedId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const [data, props] = await Promise.all([getAllowedEmails(), getProperties()]);
            setEntries(data);
            setProperties(props);
            setLoading(false);
        };
        load();
    }, []);

    const togglePropertyId = (id: string) =>
        setNewPropertyIds((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));

    const toggleNewModule = (id: ClientModule) =>
        setNewModules((prev) => (prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]));

    // Clicking a section chip on a client's row turns it on/off right away.
    const handleToggleModule = async (entry: AllowedEmail, id: ClientModule) => {
        const current = entry.modules ?? DEFAULT_CLIENT_MODULES;
        const next = current.includes(id) ? current.filter((m) => m !== id) : [...current, id];
        if (next.length === 0) {
            setError('A client needs at least one section.');
            return;
        }
        setBusyId(entry._id);
        setError(null);
        try {
            const updated = await updateClientModules(entry._id, next);
            setEntries((prev) => prev.map((e) => (e._id === entry._id ? { ...e, modules: updated.modules ?? next } : e)));
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not update the sections. Please try again.');
        } finally {
            setBusyId(null);
        }
    };

    const propertyTitles = (ids?: string[]) =>
        (ids ?? []).map((id) => properties.find((p) => p._id === id)?.title ?? 'Unknown').join(', ');

    const handleAdd = async (e: FormEvent) => {
        e.preventDefault();
        const email = newEmail.trim().toLowerCase();
        if (!email) return;

        // Mirrors the server's own rule - an owner with no property would
        // sign in to an empty portal.
        if (newRole === 'owner' && newPropertyIds.length === 0) {
            setError('Choose at least one property for this client.');
            return;
        }
        if (newRole === 'owner' && newModules.length === 0) {
            setError('Choose at least one section this client can see.');
            return;
        }

        setAdding(true);
        setError(null);
        try {
            const created = await addAllowedEmail(email, newRole, newPropertyIds, newRole === 'owner' ? newModules : undefined);
            setEntries((prev) => [...prev, { ...created, registered: false }]);
            setNewEmail('');
            setNewRole('staff');
            setNewPropertyIds([]);
            setNewModules(DEFAULT_CLIENT_MODULES);
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not add that email. Please try again.');
        } finally {
            setAdding(false);
        }
    };

    const handleCopyInvite = async (entry: AllowedEmail) => {
        const link = `${window.location.origin}/login?invite=${entry.inviteCode}`
        try {
            await navigator.clipboard.writeText(link)
            setCopiedId(entry._id)
            setTimeout(() => setCopiedId(null), 2000)
        } catch {
            // Clipboard access is refused in some browsers/contexts - showing
            // the link beats silently doing nothing, since it can still be
            // selected and copied by hand.
            setError(`Copy failed. Invite link: ${link}`)
        }
    }

    const handleReissue = async (entry: AllowedEmail) => {
        setBusyId(entry._id);
        setError(null);
        try {
            const { inviteCode, inviteExpiresAt } = await reissueInviteCode(entry._id);
            setEntries((prev) =>
                prev.map((e) => (e._id === entry._id ? { ...e, inviteCode, inviteExpiresAt, inviteUsedAt: null } : e))
            );
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not issue a new code. Please try again.');
        } finally {
            setBusyId(null);
        }
    };

    const handleRoleChange = async (entry: AllowedEmail, role: Role) => {
        // Promoting someone to owner needs properties chosen, which the row's
        // dropdown has nowhere to collect - the server rejects it anyway, so
        // say why here rather than surfacing a bare 400.
        if (role === 'owner' && (entry.propertyIds ?? []).length === 0) {
            setError('To make someone a client, remove this entry and add them again with properties selected.');
            return;
        }

        setBusyId(entry._id);
        setError(null);
        try {
            const updated = await updateAllowedEmailRole(entry._id, role);
            setEntries((prev) => prev.map((e) => (e._id === entry._id ? { ...e, role: updated.role } : e)));
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not update that role. Please try again.');
        } finally {
            setBusyId(null);
        }
    };

    const handleRemove = async (entry: AllowedEmail) => {
        if (!window.confirm(`Revoke access for ${entry.email}?`)) return;

        setBusyId(entry._id);
        setError(null);
        try {
            await removeAllowedEmail(entry._id);
            setEntries((prev) => prev.filter((e) => e._id !== entry._id));
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not revoke access. Please try again.');
            setBusyId(null);
        }
    };

    if (loading) return <div className="p-5 text-sm text-muted-foreground">Loading...</div>;

    const roleLabel: Record<Role, string> = { staff: 'Staff', admin: 'Admin', owner: 'Client' };

    const columns: ColDef<AllowedEmail>[] = [
        {
            colId: 'email',
            headerName: 'Email',
            field: 'email',
            flex: 1.4,
            minWidth: 230,
            cellRenderer: ({ data }: ICellRendererParams<AllowedEmail>) =>
                data ? (
                    <span className="truncate font-medium text-foreground">
                        {data.email}
                        {data.email === user?.email && <span className="ml-2 text-xs font-normal text-muted-foreground">(you)</span>}
                    </span>
                ) : null,
        },
        {
            colId: 'role',
            headerName: 'Role',
            valueGetter: (p) => (p.data ? roleLabel[p.data.role] : ''),
            width: 190,
            cellRenderer: ({ data }: ICellRendererParams<AllowedEmail>) =>
                data ? (
                    <select
                        value={data.role}
                        disabled={data.email === user?.email || busyId === data._id}
                        onChange={(e) => handleRoleChange(data, e.target.value as Role)}
                        aria-label={`Role for ${data.email}`}
                        className="h-9 rounded-md border border-border bg-card px-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <option value="staff">Staff</option>
                        <option value="admin">Admin</option>
                        <option value="owner">Client</option>
                    </select>
                ) : null,
        },
        {
            colId: 'access',
            headerName: 'Access',
            valueGetter: (p) => (p.data?.role === 'owner' ? propertyTitles(p.data.propertyIds) || 'No property' : 'All properties'),
            flex: 1.4,
            minWidth: 240,
            autoHeight: true,
            cellRenderer: ({ data, value }: ICellRendererParams<AllowedEmail>) => {
                if (!data) return null;
                if (data.role !== 'owner') return <span className="text-muted-foreground">{value}</span>;
                return (
                    <div className="space-y-1.5 py-2 leading-tight">
                        <p className="text-foreground">{value}</p>
                        <div className="flex flex-wrap gap-1" role="group" aria-label={`Sections ${data.email} can see`}>
                            {CLIENT_MODULES.map((m) => {
                                const on = (data.modules ?? DEFAULT_CLIENT_MODULES).includes(m.id);
                                return (
                                    <button
                                        key={m.id}
                                        type="button"
                                        onClick={() => handleToggleModule(data, m.id)}
                                        disabled={busyId === data._id}
                                        aria-pressed={on}
                                        title={`${on ? 'Hide' : 'Show'} ${m.label} - ${m.hint}`}
                                        className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors disabled:opacity-50 ${
                                            on ? 'border-primary bg-primary text-primary-foreground' : 'border-border text-muted-foreground hover:bg-muted'
                                        }`}
                                    >
                                        {on && <Check className="h-3 w-3" strokeWidth={3} />}
                                        {m.label}
                                    </button>
                                );
                            })}
                        </div>
                        {!data.registered && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                                {data.inviteCode && (
                                    <>
                                        <span className="font-mono text-muted-foreground">
                                            Code: <span className="font-semibold text-foreground">{data.inviteCode}</span>
                                        </span>
                                        {/* The owner's registration form only shows the code field when
                                            they arrive through this link, so send the link, not the code. */}
                                        <button type="button" onClick={() => handleCopyInvite(data)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                                            <Copy className="h-3 w-3" />
                                            {copiedId === data._id ? 'Link copied' : 'Copy invite link'}
                                        </button>
                                    </>
                                )}
                                <button
                                    type="button"
                                    onClick={() => handleReissue(data)}
                                    disabled={busyId === data._id}
                                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline disabled:opacity-50"
                                >
                                    <KeyRound className="h-3 w-3" />
                                    New code
                                </button>
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            colId: 'status',
            headerName: 'Status',
            valueGetter: (p) => (p.data?.registered ? 'Registered' : 'Pending'),
            minWidth: 180,
            flex: 1,
            cellRenderer: ({ data }: ICellRendererParams<AllowedEmail>) =>
                data?.registered ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Registered{data.name ? ` · ${data.name}` : ''}
                    </span>
                ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-inset ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400">
                        <Clock3 className="h-3.5 w-3.5" />
                        Pending
                    </span>
                ),
        },
        {
            colId: 'actions',
            headerName: '',
            sortable: false,
            filter: false,
            resizable: false,
            pinned: 'right',
            width: 72,
            minWidth: 72,
            cellRenderer: ({ data }: ICellRendererParams<AllowedEmail>) =>
                data ? (
                    <button
                        type="button"
                        onClick={() => handleRemove(data)}
                        disabled={data.email === user?.email || busyId === data._id}
                        title="Revoke access"
                        aria-label={`Revoke access for ${data.email}`}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-40"
                    >
                        <Trash2 className="h-4 w-4" />
                    </button>
                ) : null,
        },
    ];

    return (
        <div className="flex h-full flex-col bg-card text-foreground">
            <div className="shrink-0 space-y-4 border-b border-border p-4 sm:p-5">
                <p className="text-sm text-muted-foreground">
                    Manage who can register and sign in. Clients only see their own properties, and only the sections you tick.
                </p>

                <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
                    <div className="min-w-[240px] flex-1 space-y-1 sm:max-w-sm">
                        <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Email</label>
                        <input
                            type="email"
                            value={newEmail}
                            onChange={(e) => setNewEmail(e.target.value)}
                            required
                            placeholder="name@example.com"
                            className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                        />
                    </div>
                    <div className="space-y-1">
                        <label className="block text-xs font-semibold uppercase tracking-wide text-muted-foreground">Role</label>
                        <select
                            value={newRole}
                            onChange={(e) => setNewRole(e.target.value as Role)}
                            className="h-10 rounded-md border border-border bg-card px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring/20"
                        >
                            <option value="staff">Staff</option>
                            <option value="admin">Admin</option>
                            <option value="owner">Client</option>
                        </select>
                    </div>
                    <button
                        type="submit"
                        disabled={adding}
                        className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50"
                    >
                        <Plus className="h-4 w-4" />
                        {adding ? 'Adding…' : 'Add user'}
                    </button>
                    {newRole === 'owner' && (
                        <div className="w-full space-y-1">
                            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Properties this client can see</label>
                            <div className="flex flex-wrap gap-2">
                                {properties.map((property) => {
                                    const on = newPropertyIds.includes(property._id);
                                    return (
                                        <label
                                            key={property._id}
                                            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                                on ? 'border-primary bg-accent text-accent-foreground' : 'border-border text-foreground hover:bg-muted'
                                            }`}
                                        >
                                            <input type="checkbox" checked={on} onChange={() => togglePropertyId(property._id)} className="accent-[var(--primary)]" />
                                            {property.title}
                                        </label>
                                    );
                                })}
                            </div>
                            <label className="block pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sections they can see</label>
                            <div className="flex flex-wrap gap-2">
                                {CLIENT_MODULES.map((m) => {
                                    const on = newModules.includes(m.id);
                                    return (
                                        <label
                                            key={m.id}
                                            title={m.hint}
                                            className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition-colors ${
                                                on ? 'border-primary bg-accent text-accent-foreground' : 'border-border text-foreground hover:bg-muted'
                                            }`}
                                        >
                                            <input type="checkbox" checked={on} onChange={() => toggleNewModule(m.id)} className="accent-[var(--primary)]" />
                                            {m.label}
                                        </label>
                                    );
                                })}
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Everything is view-only for clients. Guest phone numbers and emails are never shown, and prices only with Finance. They'll get a
                                single-use invite link to register with - send it to them yourself.
                            </p>
                        </div>
                    )}
                </form>

                {error && (
                    <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
                )}
            </div>

            <div className="min-h-0 flex-1">
                <DataGrid<AllowedEmail> rows={entries} columns={columns} getRowId={(e) => e._id} rowHeight={60} />
            </div>
        </div>
    );
}

export default AdminUsersPage;
