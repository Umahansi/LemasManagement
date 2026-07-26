import { useEffect, useMemo, useState, type FormEvent } from 'react';
import axios from 'axios';
import { getProperties, updateProperty, deleteProperty, type Property } from '../services/propertyService';
import { Building2, Edit, Plus, Search, Trash } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import Pagination from '../../../shared/components/Pagination';
import PropertyTypeSelect from '../components/PropertyTypeSelect';
import { useAuth } from '../../auth/AuthContext';
import { formatAvailability, formatSyncStatus, isFullyBookedToday } from '../utils/propertyDisplay';

const editInputClass =
    'mt-1 w-full rounded-lg border border-input px-3 py-2 text-sm text-foreground outline-none focus:border-ring';

type EditForm = {
    title: string;
    location: string;
    type: string;
    description: string;
    icalUrl: string;
    mealPlanEnabled: boolean;
};

function PropertyPage() {
    const [properties, setProperties] = useState<Property[]>([]);
    const [editingProperty, setEditingProperty] = useState<Property | null>(null);
    const [editForm, setEditForm] = useState<EditForm>({
        title: '', location: '', type: '', description: '', icalUrl: '', mealPlanEnabled: false,
    });
    const [editSaving, setEditSaving] = useState(false);
    const [editError, setEditError] = useState<string | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deletingId, setDeletingId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [statusFilter, setStatusFilter] = useState('All');
    const [itemsPerPage, setItemsPerPage] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);
    const navigate = useNavigate();
    const { isAdmin } = useAuth();

    // DD/MM/YYYY, matching the actual calendar day the "Availability" column
    // reflects (see the Sri-Lanka-day-boundary fix in propertyRoute.ts).
    const todayLabel = useMemo(
        () => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date()),
        []
    );

    useEffect(() => {
        const fetchProperties = async () => {
            setLoading(true);
            const data = await getProperties();
            setProperties(data);
            setLoading(false);
        };

        fetchProperties();
    }, []);

    const filteredProperties = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();

        return properties.filter((property) => {
            const matchesSearch = term.length === 0 || property.title.toLowerCase().includes(term);
            const matchesStatus = statusFilter === 'All' || property.status === statusFilter;

            return matchesSearch && matchesStatus;
        });
    }, [properties, searchTerm, statusFilter]);

    const totalItems = filteredProperties.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

    const paginatedProperties = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage;
        return filteredProperties.slice(startIndex, startIndex + itemsPerPage);
    }, [currentPage, filteredProperties, itemsPerPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, statusFilter, itemsPerPage]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    const openEdit = (property: Property) => {
        setEditingProperty(property);
        setEditForm({
            title: property.title,
            location: property.location,
            type: property.type ?? '',
            description: property.description ?? '',
            icalUrl: property.icalUrl ?? '',
            mealPlanEnabled: property.mealPlanEnabled ?? false,
        });
        setEditError(null);
    };

    const closeEdit = () => setEditingProperty(null);

    const handleEditSave = async (e: FormEvent) => {
        e.preventDefault();
        if (!editingProperty) return;
        if (!editForm.title.trim() || !editForm.location.trim()) {
            setEditError('Name and location are required.');
            return;
        }

        setEditSaving(true);
        setEditError(null);
        try {
            const updated = await updateProperty(editingProperty._id, {
                title: editForm.title.trim(),
                location: editForm.location.trim(),
                type: editForm.type,
                description: editForm.description,
                icalUrl: editForm.icalUrl,
                mealPlanEnabled: editForm.mealPlanEnabled,
            });
            setProperties((prev) => prev.map((p) => (p._id === updated._id ? { ...p, ...updated } : p)));
            setEditingProperty(null);
        } catch (err) {
            setEditError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not save changes. Please try again.');
        } finally {
            setEditSaving(false);
        }
    };

    const handleDelete = async (property: Property) => {
        if (!window.confirm(`Delete "${property.title}"? This cannot be undone.`)) return;

        setDeletingId(property._id);
        setDeleteError(null);
        try {
            await deleteProperty(property._id);
            setProperties((prev) => prev.filter((p) => p._id !== property._id));
        } catch (err) {
            setDeleteError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not delete that property. Please try again.');
        } finally {
            setDeletingId(null);
        }
    };

    if (loading) return <div className="p-4">Loading properties...</div>;

    return (
        <div className="bg-card text-foreground p-4 h-full flex flex-col space-y-4">
            <div className="flex flex-wrap items-end gap-3">
                <div className="w-full space-y-1 sm:w-auto">
                    <div className="flex h-10 items-center gap-2 bg-card px-3 shadow-sm focus-within:border-ring">
                        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                        <input
                            type="text"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            placeholder="Search guest or property"
                            className="w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground sm:w-64"
                        />
                    </div>
                </div>

                <div className="space-y-1">
                    <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value)}
                        className="h-10 bg-card px-3 text-sm text-foreground shadow-sm outline-none focus:border-ring"
                    >
                        <option value="All">All</option>
                        <option value="Confirmed">Confirmed</option>
                        <option value="Pending">Pending</option>
                        <option value="Cancelled">Cancelled</option>
                    </select>
                </div>

                {isAdmin() && (
                    <button
                        type="button"
                        onClick={() => navigate('/properties/new')}
                        className="ml-auto flex h-10 items-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                    >
                        <Plus className="h-4 w-4" />
                        New Property
                    </button>
                )}
            </div>

            {deleteError && (
                <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                    {deleteError}
                </p>
            )}

            <div className="flex-1 min-h-0 overflow-auto rounded-lg border border-border">
                <table className="w-full min-w-[920px] border-collapse">
                    <thead className="sticky top-0">
                        <tr className="bg-muted text-left text-sm text-muted-foreground">
                            <th className="p-3 font-medium"></th>
                            <th className="p-3 font-medium">Name</th>
                            <th className="p-3 font-medium">Location</th>
                            <th className="p-3 font-medium">Type</th>
                            <th className="p-3 font-medium">Units</th>
                            <th className="p-3 font-medium">Availability ({todayLabel})</th>
                            <th className="p-3 font-medium">iCal Sync</th>
                            <th className="p-3 font-medium"></th>
                        </tr>
                    </thead>
                    <tbody>
                        {paginatedProperties.map((property) => (
                            <tr
                                key={property._id}
                                onClick={() => navigate(`/properties/${property._id}`)}
                                className="border-b border-border hover:bg-muted cursor-pointer"
                            >
                                <td className="p-3">
                                    {property.coverImage ? (
                                        <img
                                            src={property.coverImage}
                                            alt=""
                                            className="h-12 w-12 rounded-lg object-cover"
                                        />
                                    ) : (
                                        <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                            <Building2 className="h-5 w-5" />
                                        </div>
                                    )}
                                </td>
                                <td className="p-3 text-sm font-medium text-foreground">{property.title}</td>
                                <td className="p-3 text-sm text-foreground">{property.location}</td>
                                <td className="p-3 text-sm text-foreground">{property.type}</td>
                                <td className="p-3 text-sm text-foreground">
                                    {property.unitsSummary ? `${property.unitsSummary.count} units` : 'N/A'}
                                </td>
                                <td
                                    className={[
                                        'p-3 text-sm',
                                        isFullyBookedToday(property.unitsSummary) ? 'font-medium text-destructive' : 'text-foreground',
                                    ].join(' ')}
                                >
                                    {formatAvailability(property.unitsSummary)}
                                </td>
                                <td className="p-3 text-sm text-foreground">{formatSyncStatus(property.unitsSummary)}</td>
                                <td className="p-3">
                                    <div className="flex gap-2">
                                        {isAdmin() && (
                                            <button
                                                className="text-muted-foreground hover:text-foreground"
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    openEdit(property)
                                                }}
                                            >
                                                <Edit size={16} />
                                            </button>
                                        )}
                                        {isAdmin() && (
                                            <button
                                                className="text-destructive hover:text-destructive/80 disabled:cursor-not-allowed disabled:opacity-50"
                                                disabled={deletingId === property._id}
                                                onClick={(e) => {
                                                    e.stopPropagation()
                                                    handleDelete(property)
                                                }}
                                            >
                                                <Trash size={16} />
                                            </button>
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))}
                        {filteredProperties.length === 0 && (
                            <tr>
                                <td colSpan={8} className="p-3 text-center text-sm text-muted-foreground">
                                    No properties found.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                totalItems={totalItems}
                itemsPerPage={itemsPerPage}
                onPageChange={setCurrentPage}
                onItemsPerPageChange={setItemsPerPage}
            />

            {editingProperty && (
                <>
                    <div className="fixed inset-0 z-40 bg-black/40" onClick={closeEdit} />
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-lg">
                            <h2 className="text-lg font-semibold text-foreground">Edit Property</h2>

                            <form onSubmit={handleEditSave} className="mt-4 space-y-4">
                                <div>
                                    <label className="text-sm font-medium text-foreground">Name</label>
                                    <input
                                        value={editForm.title}
                                        onChange={(e) => setEditForm((prev) => ({ ...prev, title: e.target.value }))}
                                        className={editInputClass}
                                    />
                                </div>

                                <div>
                                    <label className="text-sm font-medium text-foreground">Location</label>
                                    <input
                                        value={editForm.location}
                                        onChange={(e) => setEditForm((prev) => ({ ...prev, location: e.target.value }))}
                                        className={editInputClass}
                                    />
                                </div>

                                <div>
                                    <label className="text-sm font-medium text-foreground">Property Type</label>
                                    <PropertyTypeSelect
                                        value={editForm.type}
                                        onChange={(value) => setEditForm((prev) => ({ ...prev, type: value }))}
                                    />
                                </div>

                                <div>
                                    <label className="text-sm font-medium text-foreground">Description</label>
                                    <textarea
                                        value={editForm.description}
                                        onChange={(e) => setEditForm((prev) => ({ ...prev, description: e.target.value }))}
                                        rows={3}
                                        className={editInputClass}
                                    />
                                </div>

                                <div>
                                    <label className="text-sm font-medium text-foreground">Legacy property-wide iCal URL</label>
                                    <input
                                        value={editForm.icalUrl}
                                        onChange={(e) => setEditForm((prev) => ({ ...prev, icalUrl: e.target.value }))}
                                        placeholder="Only needed if this property doesn't use per-unit iCal URLs"
                                        className={editInputClass}
                                    />
                                </div>

                                <label className="flex items-center gap-2 text-sm font-medium text-foreground">
                                    <input
                                        type="checkbox"
                                        checked={editForm.mealPlanEnabled}
                                        onChange={(e) => setEditForm((prev) => ({ ...prev, mealPlanEnabled: e.target.checked }))}
                                        className="h-4 w-4 rounded border-input"
                                    />
                                    Include meal plan options
                                </label>

                                {editError && <p className="text-sm text-destructive">{editError}</p>}

                                <div className="flex justify-end gap-3 pt-2">
                                    <button
                                        type="button"
                                        onClick={closeEdit}
                                        className="rounded-lg border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground hover:border-ring"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={editSaving}
                                        className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                                    >
                                        {editSaving ? 'Saving...' : 'Save Changes'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default PropertyPage;