import { useEffect, useMemo, useState } from 'react';
import { getProperties, updateProperty } from '../services/propertyService';
import { ChevronLeft, ChevronRight, Edit, Search, Trash } from 'lucide-react';
import { useNavigate } from 'react-router-dom';

type Property = {
    _id: string;
    title: string;
    location: string;
    description: string;
    rating: number;
    type: string;
    price: number;
    units: number;
    status: string;
    images: string[];
};

function PropertyPage() {
    const [properties, setProperties] = useState<Property[]>([]);
    const [editingProperty, setEditingProperty] = useState<Property | null>(null);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [typeFilter, setTypeFilter] = useState('All');
    const [statusFilter, setStatusFilter] = useState('All');
    const [itemsPerPage, setItemsPerPage] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);
    const navigate = useNavigate();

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
            const matchesType = typeFilter === 'All' || property.type === typeFilter;
            const matchesStatus = statusFilter === 'All' || property.status === statusFilter;

            return matchesSearch && matchesType && matchesStatus;
        });
    }, [properties, searchTerm, typeFilter, statusFilter]);

    const propertyTypes = useMemo(
        () => Array.from(new Set(properties.map((property) => property.type).filter(Boolean) as string[])),
        [properties]
    );

    const totalItems = filteredProperties.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / itemsPerPage));

    const paginatedProperties = useMemo(() => {
        const startIndex = (currentPage - 1) * itemsPerPage;
        return filteredProperties.slice(startIndex, startIndex + itemsPerPage);
    }, [currentPage, filteredProperties, itemsPerPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchTerm, typeFilter, statusFilter, itemsPerPage]);

    useEffect(() => {
        if (currentPage > totalPages) {
            setCurrentPage(totalPages);
        }
    }, [currentPage, totalPages]);

    if (loading) return <div className="p-4">Loading properties...</div>;

    return (
        <div className="bg-white text-black p-4 space-y-4">
            <div className="space-y-2">

                <div className="overflow-x-auto">
                    <div className="flex min-w-max items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-2">
                        <button
                            type="button"
                            onClick={() => setTypeFilter('All')}
                            className={[
                                'rounded-full px-4 py-2 text-sm font-medium transition-colors',
                                typeFilter === 'All'
                                    ? 'bg-emerald-500 text-white shadow-sm'
                                    : 'bg-white text-slate-600 hover:bg-slate-100',
                            ].join(' ')}
                        >
                            All
                        </button>

                        {propertyTypes.map((type) => (
                            <button
                                key={type}
                                type="button"
                                onClick={() => setTypeFilter(type)}
                                className={[
                                    'rounded-full px-4 py-2 text-sm font-medium transition-colors',
                                    typeFilter === type
                                        ? 'bg-emerald-500 text-white shadow-sm'
                                        : 'bg-white text-slate-600 hover:bg-slate-100',
                                ].join(' ')}
                            >
                                {type}
                            </button>
                        ))}
                    </div>
                </div>
            </div>
            <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-3">
                    <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-wide text-slate-500">Search</label>
                        <div className="flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 shadow-sm focus-within:border-emerald-500">
                            <Search className="h-4 w-4 text-slate-400" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={(e) => setSearchTerm(e.target.value)}
                                placeholder="Search property name"
                                className="w-64 bg-transparent text-sm text-slate-700 outline-none placeholder:text-slate-400"
                            />
                        </div>
                    </div>

                    <div className="space-y-1">
                        <label className="text-xs font-medium uppercase tracking-wide text-slate-500">Status</label>
                        <select
                            value={statusFilter}
                            onChange={(e) => setStatusFilter(e.target.value)}
                            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 shadow-sm outline-none focus:border-emerald-500"
                        >
                            <option value="All">All</option>
                            {Array.from(new Set(properties.map((property) => property.status).filter(Boolean) as string[])).map((status) => (
                                <option key={status} value={status}>{status}</option>
                            ))}
                        </select>
                    </div>
                </div>
            </div>



            <table className="w-full border-collapse mt-4">
                <thead>
                    <tr className="bg-gray-100 text-left text-sm text-gray-500">
                        <th className="p-3 font-medium">Name</th>
                        <th className="p-3 font-medium">Location</th>
                        <th className="p-3 font-medium">Type</th>
                        <th className="p-3 font-medium">Price</th>
                        <th className="p-3 font-medium">Status</th>
                        <th className="p-3 font-medium"></th>
                    </tr>
                </thead>
                <tbody>
                    {paginatedProperties.map((property) => (
                        <tr
                            key={property._id}
                            onDoubleClick={() => navigate(`/properties/${property._id}`)}
                            className="border-b border-gray-200 hover:bg-gray-50 cursor-pointer"
                        >
                            <td className="p-3 text-sm text-gray-700">{property.title}</td>
                            <td className="p-3 text-sm text-gray-700">{property.location}</td>
                            <td className="p-3 text-sm text-gray-700">{property.type}</td>
                            <td className="p-3 text-sm text-gray-700">{property.price}</td>
                            <td className="p-3 text-sm text-gray-700">{property.status}</td>
                            <td className="p-3 flex gap-2">
                                <button
                                    className="text-blue-500 hover:text-blue-700"
                                    onClick={() => setEditingProperty(property)}
                                >
                                    <Edit size={16} />
                                </button>
                                <button className="text-red-500 hover:text-red-700">
                                    <Trash size={16} />
                                </button>
                            </td>
                        </tr>
                    ))}
                    {filteredProperties.length === 0 && (
                        <tr>
                            <td colSpan={6} className="p-3 text-center text-sm text-slate-400">
                                No properties found.
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>

            <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                    <span className="text-sm text-slate-600">Items per page</span>
                    <select
                        value={itemsPerPage}
                        onChange={(e) => setItemsPerPage(Number(e.target.value))}
                        className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-700 shadow-sm outline-none focus:border-emerald-500"
                    >
                        <option value={10}>10</option>
                        <option value={20}>20</option>
                        <option value={50}>50</option>
                    </select>
                </div>

                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                        disabled={currentPage === 1}
                        className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        <ChevronLeft className="h-4 w-4" />
                        Previous
                    </button>

                    <div className="flex items-center gap-1">
                        {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => (
                            <button
                                key={page}
                                type="button"
                                onClick={() => setCurrentPage(page)}
                                className={[
                                    'h-10 min-w-10 rounded-lg px-3 text-sm font-medium shadow-sm',
                                    page === currentPage
                                        ? 'bg-emerald-500 text-white'
                                        : 'border border-slate-300 bg-white text-slate-700 hover:border-slate-400',
                                ].join(' ')}
                            >
                                {page}
                            </button>
                        ))}
                    </div>

                    <button
                        type="button"
                        onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                        disabled={currentPage === totalPages}
                        className="inline-flex h-10 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-700 shadow-sm hover:border-slate-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        Next
                        <ChevronRight className="h-4 w-4" />
                    </button>
                </div>

                <div className="text-sm text-slate-600">
                    {totalItems === 0
                        ? '0-0 of 0 items'
                        : `${(currentPage - 1) * itemsPerPage + 1}-${Math.min(currentPage * itemsPerPage, totalItems)} of ${totalItems} items`}
                </div>
            </div>
        </div>
    );
}

export default PropertyPage;