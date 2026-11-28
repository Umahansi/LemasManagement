import { ChevronLeft, ChevronRight } from 'lucide-react';

type PaginationProps = {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    itemsPerPage: number;
    onPageChange: (page: number) => void;
    onItemsPerPageChange: (itemsPerPage: number) => void;
    itemsPerPageOptions?: number[];
};

function Pagination({
    currentPage,
    totalPages,
    totalItems,
    itemsPerPage,
    onPageChange,
    onItemsPerPageChange,
    itemsPerPageOptions = [10, 20, 50],
}: PaginationProps) {
    return (
        <div className="flex flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-5">
            {/* Page-size picker: tablets and up only - phones keep the default */}
            <div className="hidden items-center gap-3 sm:flex">
                <span className="text-sm text-muted-foreground">Items per page</span>
                <select
                    value={itemsPerPage}
                    onChange={(e) => onItemsPerPageChange(Number(e.target.value))}
                    className="h-10 bg-card px-3 text-sm text-foreground shadow-sm outline-none focus:border-ring"
                >
                    {itemsPerPageOptions.map((option) => (
                        <option key={option} value={option}>{option}</option>
                    ))}
                </select>
            </div>

            <div className="flex min-w-0 items-center gap-2">
                <button
                    type="button"
                    onClick={() => onPageChange(Math.max(1, currentPage - 1))}
                    disabled={currentPage === 1}
                    className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground shadow-sm hover:border-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <ChevronLeft className="h-4 w-4" />
                    <span className="hidden sm:inline">Previous</span>
                </button>

                <div className="flex max-w-[40vw] items-center gap-1 overflow-x-auto sm:max-w-none">
                    {Array.from({ length: totalPages }, (_, index) => index + 1).map((page) => (
                        <button
                            key={page}
                            type="button"
                            onClick={() => onPageChange(page)}
                            className={[
                                'h-10 min-w-10 shrink-0 rounded-lg px-3 text-sm font-medium shadow-sm',
                                page === currentPage
                                    ? 'bg-primary text-primary-foreground'
                                    : 'border border-border bg-card text-foreground hover:border-ring',
                            ].join(' ')}
                        >
                            {page}
                        </button>
                    ))}
                </div>

                <button
                    type="button"
                    onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
                    disabled={currentPage === totalPages}
                    className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground shadow-sm hover:border-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <span className="hidden sm:inline">Next</span>
                    <ChevronRight className="h-4 w-4" />
                </button>
            </div>

            <div className="text-sm text-muted-foreground">
                {totalItems === 0
                    ? '0-0 of 0 items'
                    : `${(currentPage - 1) * itemsPerPage + 1}-${Math.min(currentPage * itemsPerPage, totalItems)} of ${totalItems} items`}
            </div>
        </div>
    );
}

export default Pagination;
