import { useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import { CheckCircle2, Clock3, Copy, KeyRound, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { getProperties } from '../../properties/services/propertyService';
import {
    addAllowedEmail,
    getAllowedEmails,
    reissueInviteCode,
    removeAllowedEmail,
    updateAllowedEmailRole,
    type AllowedEmail,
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

    const propertyTitles = (ids?: string[]) =>
        (ids ?? []).map((id) => properties.find((p) => p._id === id)?.title ?? 'Unknown').join(', ');

    const handleAdd = async (e: FormEvent) => {
        e.preventDefault();
        const email = newEmail.trim().toLowerCase();
        if (!email) return;

        // Mirrors the server's own rule - an owner with no property would
        // sign in to an empty portal.
        if (newRole === 'owner' && newPropertyIds.length === 0) {
            setError('Choose at least one property for this owner.');
            return;
        }

        setAdding(true);
        setError(null);
        try {
            const created = await addAllowedEmail(email, newRole, newPropertyIds);
            setEntries((prev) => [...prev, created]);
            setNewEmail('');
            setNewRole('staff');
            setNewPropertyIds([]);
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
            setError('To make someone a property owner, remove this entry and add them again with properties selected.');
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

    if (loading) return <div className="p-4 text-muted-foreground">Loading...</div>;

    return (
        <div className="bg-card text-foreground p-4 h-full flex flex-col space-y-4">
            <div>
                <h1 className="text-xl font-semibold text-foreground">Admin</h1>
                <p className="text-sm text-muted-foreground">
                    Manage who can register and sign in, and who gets admin access.
                </p>
            </div>

            <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3 border border-border bg-muted p-4 rounded-lg">
                <div className="flex-1 min-w-[220px] space-y-1">
                    <label className="text-sm font-medium text-foreground">Email</label>
                    <input
                        type="email"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        required
                        placeholder="name@example.com"
                        className="w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-none focus:border-ring"
                    />
                </div>
                <div className="space-y-1">
                    <label className="text-sm font-medium text-foreground">Role</label>
                    <select
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value as Role)}
                        className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-ring"
                    >
                        <option value="staff">Staff</option>
                        <option value="admin">Admin</option>
                        <option value="owner">Property owner</option>
                    </select>
                </div>
                {newRole === 'owner' && (
                    <div className="w-full space-y-1">
                        <label className="text-sm font-medium text-foreground">Properties this owner can see</label>
                        <div className="flex flex-wrap gap-3 rounded-lg border border-input bg-card p-3">
                            {properties.map((property) => (
                                <label key={property._id} className="flex items-center gap-2 text-sm text-foreground">
                                    <input
                                        type="checkbox"
                                        checked={newPropertyIds.includes(property._id)}
                                        onChange={() => togglePropertyId(property._id)}
                                    />
                                    {property.title}
                                </label>
                            ))}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            They'll get a single-use invite code to register with. Send it to them yourself.
                        </p>
                    </div>
                )}
                <button
                    type="submit"
                    disabled={adding}
                    className="flex h-10 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 disabled:opacity-50"
                >
                    <Plus className="h-4 w-4" />
                    {adding ? 'Adding...' : 'Add Email'}
                </button>
            </form>

            {error && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {error}
                </p>
            )}

            <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border">
                <table className="w-full min-w-[640px] border-collapse">
                    <thead className="sticky top-0">
                        <tr className="bg-muted text-left text-sm text-muted-foreground">
                            <th className="p-3 font-medium">Email</th>
                            <th className="p-3 font-medium">Role</th>
                            <th className="p-3 font-medium">Access</th>
                            <th className="p-3 font-medium">Status</th>
                            <th className="p-3 font-medium"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {entries.map((entry) => {
                            const isSelf = entry.email === user?.email;
                            const rowBusy = busyId === entry._id;
                            return (
                                <tr key={entry._id} className="border-b border-border">
                                    <td className="p-3 text-sm font-medium text-foreground">
                                        {entry.email}
                                        {isSelf && <span className="ml-2 text-xs text-muted-foreground">(you)</span>}
                                    </td>
                                    <td className="p-3 text-sm">
                                        <select
                                            value={entry.role}
                                            disabled={isSelf || rowBusy}
                                            onChange={(e) => handleRoleChange(entry, e.target.value as Role)}
                                            className="rounded-lg border border-input bg-card px-2 py-1 text-sm text-foreground outline-none focus:border-ring disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            <option value="staff">Staff</option>
                                            <option value="admin">Admin</option>
                                            <option value="owner">Property owner</option>
                                        </select>
                                    </td>
                                    <td className="p-3 text-sm text-muted-foreground">
                                        {entry.role === 'owner' ? (
                                            <div className="space-y-1">
                                                <p className="text-foreground">{propertyTitles(entry.propertyIds) || 'No property'}</p>
                                                {!entry.registered && entry.inviteCode && (
                                                    <div className="space-y-1">
                                                        <p className="font-mono text-xs">
                                                            Code: <span className="font-semibold text-foreground">{entry.inviteCode}</span>
                                                        </p>
                                                        {/* The owner's own registration form only shows the
                                                            code field when they arrive through this link, so
                                                            send the link rather than the code on its own. */}
                                                        <button
                                                            type="button"
                                                            onClick={() => handleCopyInvite(entry)}
                                                            className="flex items-center gap-1 text-xs text-primary hover:underline"
                                                        >
                                                            <Copy className="h-3 w-3" />
                                                            {copiedId === entry._id ? 'Link copied' : 'Copy invite link'}
                                                        </button>
                                                    </div>
                                                )}
                                                {!entry.registered && (
                                                    <button
                                                        type="button"
                                                        onClick={() => handleReissue(entry)}
                                                        disabled={rowBusy}
                                                        className="flex items-center gap-1 text-xs text-primary hover:underline disabled:opacity-50"
                                                    >
                                                        <KeyRound className="h-3 w-3" />
                                                        New code
                                                    </button>
                                                )}
                                            </div>
                                        ) : (
                                            <span>All properties</span>
                                        )}
                                    </td>
                                    <td className="p-3 text-sm text-muted-foreground">
                                        {entry.registered ? (
                                            <span className="flex items-center gap-1.5 text-emerald-600">
                                                <CheckCircle2 className="h-4 w-4" />
                                                Registered{entry.name ? ` - ${entry.name}` : ''}
                                            </span>
                                        ) : (
                                            <span className="flex items-center gap-1.5">
                                                <Clock3 className="h-4 w-4" />
                                                Pending
                                            </span>
                                        )}
                                    </td>
                                    <td className="p-3">
                                        <button
                                            type="button"
                                            onClick={() => handleRemove(entry)}
                                            disabled={isSelf || rowBusy}
                                            className="text-destructive hover:text-destructive/80 disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            <Trash2 size={16} />
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                        {entries.length === 0 && (
                            <tr>
                                <td colSpan={5} className="p-3 text-center text-sm text-muted-foreground">
                                    No allowed emails yet.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

export default AdminUsersPage;
