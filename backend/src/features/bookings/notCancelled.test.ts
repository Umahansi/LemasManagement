import { isTypedPlatformBooking } from './notCancelled';

let failures = 0;
const check = (name: string, actual: unknown, expected: unknown) => {
    if (actual !== expected) { failures++; console.log(`FAIL ${name}: ${actual}`); } else console.log(`ok   ${name}`);
};
const staff = 'staff@example.com';
for (const source of ['Booking.com', 'booking.com', 'Agoda', 'Airbnb', 'Expedia'])
    check(`${source} typed by staff`, isTypedPlatformBooking({ source, createdBy: staff }), true);
for (const source of ['Manual', 'Travel Agent', 'Walk-in', 'direct', undefined])
    check(`${source} is a real Lemas booking`, isTypedPlatformBooking({ source: source ?? null, createdBy: staff }), false);
check('arrived through the channel manager', isTypedPlatformBooking({ source: 'booking.com' }), false);
check('synced from a calendar feed', isTypedPlatformBooking({ source: 'Booking.com', createdBy: staff, icalUid: 'x' }), false);
if (failures) process.exit(1);
