const cards = [
  { value: '29,895', label: 'All bookings',      sub: 'Total recorded' },
  { value: '1,836',  label: 'All customers',     sub: 'Registered accounts' },
  { value: '1,243',  label: 'All vendors',       sub: 'Active listings' },
  { value: '1,535',  label: 'All professionals', sub: 'Verified profiles' },
];

function TopSection() {
  return (
    <div className="w-full py-6 px-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <div key={c.label} className="bg-white-100 rounded-xl border border-gray-100 p-3 flex flex-col gap-1.5">

            <span className="text-xs text-gray-400 tracking-wide">{c.label}</span>
            <span className="text-[22px] font-medium text-gray-900 leading-tight">{c.value}</span>
            <span className="text-[11px] text-gray-400 mt-0.5">{c.sub}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default TopSection;