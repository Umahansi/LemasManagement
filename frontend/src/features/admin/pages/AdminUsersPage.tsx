import { useEffect, useState, type FormEvent } from 'react';
import axios from 'axios';
import { CheckCircle2, Clock3, Plus, Trash2 } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import {
    addAllowedEmail,
    getAllowedEmails,
    removeAllowedEmail,
    updateAllowedEmailRole,
    type AllowedEmail,
} from '../services/adminService';

function AdminUsersPage() {
    const { user } = useAuth();
    const [entries, setEntries] = useState<AllowedEmail[]>([]);
    const [loading, setLoading] = useState(true);
    const [newEmail, setNewEmail] = useState('');
    const [newRole, setNewRole] = useState<'admin' | 'staff'>('staff');
    const [adding, setAdding] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const load = async () => {
            setLoading(true);
            const data = await getAllowedEmails();
            setEntries(data);
            setLoading(false);
        };
        load();
    }, []);

    const handleAdd = async (e: FormEvent) => {
        e.preventDefault();
        const email = newEmail.trim().toLowerCase();
        if (!email) return;

        setAdding(true);
        setError(null);
        try {
            const created = await addAllowedEmail(email, newRole);
            setEntries((prev) => [...prev, created]);
            setNewEmail('');
            setNewRole('staff');
        } catch (err) {
            setError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not add that email. Please try again.');
        } finally {
            setAdding(false);
        }
    };

    const handleRoleChange = async (entry: AllowedEmail, role: 'admin' | 'staff') => {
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
                        onChange={(e) => setNewRole(e.target.value as 'admin' | 'staff')}
                        className="h-10 rounded-lg border border-input bg-card px-3 text-sm text-foreground outline-none focus:border-ring"
                    >
                        <option value="staff">Staff</option>
                        <option value="admin">Admin</option>
                    </select>
                </div>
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
                                            onChange={(e) => handleRoleChange(entry, e.target.value as 'admin' | 'staff')}
                                            className="rounded-lg border border-input bg-card px-2 py-1 text-sm text-foreground outline-none focus:border-ring disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            <option value="staff">Staff</option>
                                            <option value="admin">Admin</option>
                                        </select>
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
                                <td colSpan={4} className="p-3 text-center text-sm text-muted-foreground">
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
