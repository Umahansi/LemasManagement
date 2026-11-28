import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import DataGrid from '../../../shared/components/dataGrid/DataGrid';
import axios from 'axios';
import { getProperties, updateProperty, deleteProperty, type Property } from '../services/propertyService';
import { Building2, Edit, Plus, Search, Trash, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import PropertyTypeSelect from '../components/PropertyTypeSelect';
import { useAuth } from '../../auth/AuthContext';
import { useSelectedProperty } from '../../../shared/SelectedPropertyContext';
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
    const navigate = useNavigate();
    const { isAdmin } = useAuth();
    const { refreshProperties, selectProperty } = useSelectedProperty();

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
            refreshProperties();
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
            refreshProperties();
        } catch (err) {
            setDeleteError(axios.isAxiosError(err) && err.response?.data?.message
                ? err.response.data.message
                : 'Could not delete that property. Please try again.');
        } finally {
            setDeletingId(null);
        }
    };

    if (loading) return <div className="p-4">Loading properties...</div>;

    const admin = isAdmin();
    const columns: ColDef<Property>[] = [
        {
            colId: 'cover',
            headerName: '',
            sortable: false,
            filter: false,
            resizable: false,
            width: 84,
            minWidth: 84,
            cellRenderer: ({ data }: ICellRendererParams<Property>) =>
                data?.coverImage ? (
                    <img src={data.coverImage} alt="" className="h-11 w-11 rounded-lg object-cover" />
                ) : (
                    <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                        <Building2 className="h-5 w-5" />
                    </div>
                ),
        },
        {
            colId: 'title',
            headerName: 'Name',
            field: 'title',
            flex: 1.4,
            minWidth: 200,
            cellRenderer: ({ value }: ICellRendererParams<Property>) => <span className="font-medium text-foreground">{value}</span>,
        },
        { colId: 'location', headerName: 'Location', field: 'location', flex: 1, minWidth: 140 },
        { colId: 'type', headerName: 'Type', field: 'type', width: 140 },
        {
            colId: 'units',
            headerName: 'Units',
            valueGetter: (p) => p.data?.unitsSummary?.count ?? null,
            filter: 'agNumberColumnFilter',
            width: 110,
            cellRenderer: ({ value }: ICellRendererParams<Property>) => (value != null ? `${value} units` : 'N/A'),
        },
        {
            colId: 'availability',
            headerName: `Availability (${todayLabel})`,
            valueGetter: (p) => formatAvailability(p.data?.unitsSummary),
            flex: 1,
            minWidth: 190,
            cellRenderer: ({ data, value }: ICellRendererParams<Property>) => (
                <span className={isFullyBookedToday(data?.unitsSummary) ? 'font-semibold text-destructive' : 'text-foreground'}>{value}</span>
            ),
        },
        { colId: 'sync', headerName: 'iCal sync', valueGetter: (p) => formatSyncStatus(p.data?.unitsSummary), flex: 1, minWidth: 170 },
        ...(admin
            ? [
                  {
                      colId: 'actions',
                      headerName: '',
                      sortable: false,
                      filter: false,
                      resizable: false,
                      pinned: 'right' as const,
                      width: 104,
                      minWidth: 104,
                      cellRenderer: ({ data }: ICellRendererParams<Property>) =>
                          data ? (
                              <div className="flex items-center gap-1">
                                  <button
                                      type="button"
                                      title="Edit"
                                      aria-label={`Edit ${data.title}`}
                                      onClick={() => openEdit(data)}
                                      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                                  >
                                      <Edit className="h-4 w-4" />
                                  </button>
                                  <button
                                      type="button"
                                      title="Delete"
                                      aria-label={`Delete ${data.title}`}
                                      disabled={deletingId === data._id}
                                      onClick={() => handleDelete(data)}
                                      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"
                                  >
                                      <Trash className="h-4 w-4" />
                                  </button>
                              </div>
                          ) : null,
                  } satisfies ColDef<Property>,
              ]
            : []),
    ];

    return (
        <div className="flex h-full flex-col bg-card text-foreground">
            <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-border p-4 sm:p-5">
                <p className="text-sm font-medium">
                    {properties.length} {properties.length === 1 ? 'property' : 'properties'}
                </p>
                <div className="flex min-w-[220px] max-w-sm flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 focus-within:ring-2 focus-within:ring-ring/20">
                    <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <input
                        type="search"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        placeholder="Search properties"
                        aria-label="Search properties"
                        className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
                    />
                    {searchTerm && (
                        <button type="button" onClick={() => setSearchTerm('')} aria-label="Clear search" className="text-muted-foreground hover:text-foreground">
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
                {admin && (
                    <button
                        type="button"
                        onClick={() => navigate('/properties/new')}
                        className="ml-auto inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
                    >
                        <Plus className="h-4 w-4" />
                        New property
                    </button>
                )}
            </div>

            {deleteError && (
                <p className="mx-4 mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive sm:mx-5">
                    {deleteError}
                </p>
            )}

            <div className="min-h-0 flex-1">
                <DataGrid<Property>
                    rows={properties}
                    columns={columns}
                    getRowId={(p) => p._id}
                    rowHeight={64}
                    quickFilter={searchTerm}
                    onRowClick={(p) => {
                        selectProperty(p._id);
                        navigate('/');
                    }}
                />
            </div>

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