export const fieldClass =
    'h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground'
export const labelClass = 'mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground'

export const formatAmount = (currency: string, v: number) =>
    `${currency} ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
