export type Currency = {
    code: string;
    name: string;
    symbol: string;
};

export const DEFAULT_CURRENCY_CODE = 'LKR';

export const currencies: Currency[] = [
    { code: 'LKR', name: 'Sri Lankan Rupee', symbol: 'Rs' },
    { code: 'USD', name: 'US Dollar', symbol: '$' },
];
